import { measurePixelText } from '../pixel-ui.js';
import { skillTrackName } from '../wording.js';
import { touchControlLayout, touchControlsUseCompactLayout, type TouchControlPreferences } from '../touch-control-layout.js';
import { uiButton } from '../kit/components/button.js';
import type { UiPoint } from '../geometry.js';
import { uiActionNotice } from '../kit/components/action-notice.js';
import type { UiKitArt } from '../kit/components/art.js';
import { paintUiDarkFrame } from '../kit/components/feedback-game.js';
import { paintUiSkin } from '../kit/components/art.js';
import { UI_ITEM_INKS, UI_TEXT_METRICS } from '../kit/tokens.js';
import { uiMeter } from '../kit/components/meter.js';
import { uiPrivateNote, type UiPrivateNoteModel } from '../kit/components/private-sign.js';
import { uiNameplates, type UiNameplateLabel } from '../kit/components/nameplates.js';
import { uiText, uiTextLines } from '../kit/components/text.js';
import { uiFlex } from '../kit/components/layout.js';
import { uiWorldFeedback, type UiWorldFeedbackEntry } from '../kit/components/world-feedback.js';
import { uiWorldHint, type UiWorldHint } from '../kit/components/world-hint.js';
import { uiWorldSpeech, type UiWorldSpeechMessage } from '../kit/components/world-speech.js';
import { uiFixed } from '../kit/layout/box.js';
import { measureUiElement } from '../kit/layout/measure.js';
import { UiElement } from '../kit/runtime/element.js';
import { UiRoot } from '../kit/runtime/root.js';
import type { UiTone } from '../kit/tokens.js';

export interface GameFeedbackLabel {
  /** Plain text only. Equipment details may contain newlines. */
  readonly text: string;
  /** Only for the prompt: a line about the place and not about a key, with its mark. It may stand alone. */
  readonly note?: UiPrivateNoteModel;
  /** Bottom-center in the safe-area logical viewport. */
  readonly anchor: UiPoint;
  /** Only for the toast: it stands at the side of the screen, out of the way of the game. The anchor is then its
   * bottom right corner, and it is narrower and takes more lines. */
  readonly side?: 'right';
  readonly tone?: UiTone;
  /** Optional projected clearance above equipment slots. */
  readonly maxHeight?: number;
  /** Optional top edge below the anchored thing (a hovered slot): when the label doesn't fit above the anchor and
   * there is more room below, it hangs from this edge instead, so it is never squeezed onto what it names. */
  readonly below?: number;
}
export interface GameSkillNotice {
  readonly id: string; readonly track: string; readonly points: number;
  /** Top edge in the safe-area viewport; host clamps the composed frame. */
  readonly y: number;
  /** Its bottom right corner where it stands at the side of the screen; without one it stands in the middle. */
  readonly corner?: UiPoint;
}
export interface GameFeedbackModel {
  /** Player identity, connection generation/status and current space/run. */
  readonly sessionKey: string;
  readonly world: {
    /** Coordinates are already projected into the full-canvas logical viewport. */
    readonly nameplates: readonly UiNameplateLabel[];
    readonly feedback: readonly UiWorldFeedbackEntry[];
    /** Caller filters public/private visibility and authoritative expiry. */
    readonly speech: readonly UiWorldSpeechMessage[];
    /** Caller supplies permission-filtered timing labels and frozen progress. */
    readonly hint: UiWorldHint | null;
    readonly fishing: ({ readonly id: string; readonly progress: number } & UiPoint) | null;
  };
  readonly hud: {
    readonly prompt: GameFeedbackLabel | null;
    readonly toast: GameFeedbackLabel | null;
    /** Caller owns dwell, equipment details and touch-safe placement. */
    readonly tooltip: GameFeedbackLabel | null;
    readonly notice: GameSkillNotice | null;
    /** Pending receipts on touch devices. Skill announcements take precedence. */
    readonly touchRewards?: number;
    readonly touchPreferences?: TouchControlPreferences;
  };
  readonly reducedMotion?: boolean;
}
export interface GameFeedbackBounds {
  readonly worldWidth: number; readonly worldHeight: number;
  readonly hudWidth: number; readonly hudHeight: number;
}
export interface GameSkillNoticeScope {
  readonly sessionKey: string; readonly noticeId: string; readonly track: string; readonly points: number;
}
export interface GameFeedbackCallbacks {
  readonly onOpenRewards?: (sessionKey: string, count: number) => void;
  /** Recheck the expected skill notice. Opening it also dismisses it. */
  readonly onOpenSkillNotice: (expected: GameSkillNoticeScope) => void;
  readonly onDismissSkillNotice: (expected: GameSkillNoticeScope) => void;
}

/** Three unbound roots sharing the coordinator's projection, clock and lifecycle.
 * World/HUD are paint-only. Register only notice with the input runtime. */
export class GameFeedback {
  readonly roots: Readonly<Record<'world' | 'hud' | 'notice', UiRoot>>;
  private model: GameFeedbackModel | null = null;
  private readonly names = uiNameplates();
  private readonly quests = uiWorldFeedback();
  private readonly damage = uiWorldFeedback();
  private readonly speech = uiWorldSpeech();
  private readonly hint = uiWorldHint();
  private readonly fishing = uiMeter({ id: 'game.feedback.fishing', label: 'Fishing cast', value: 0, variant: 'resource', tone: 'success',
    layout: { position: 'absolute', width: uiFixed(24), height: uiFixed(4), visible: false } });
  private readonly labels: Record<'prompt' | 'toast' | 'tooltip', ReturnType<typeof feedbackLabel>>;
  private notice: UiElement | null = null;
  private noticeKey = '';
  private noticeUsed = false;
  private noticeFits = true;
  constructor(art: UiKitArt, private readonly callbacks: GameFeedbackCallbacks) {
    this.roots = {
      world: new UiRoot({ art, scale: 1, label: 'World feedback' }),
      hud: new UiRoot({ art, scale: 1, label: 'Contextual feedback' }),
      notice: new UiRoot({ art, scale: 1, label: 'HUD notice' }),
    };
    this.roots.world.mount(new UiElement({ kind: 'feedback-world', style: { display: 'stack', width: 'grow', height: 'grow' },
      children: [this.names, this.fishing, this.quests, this.hint, this.damage, this.speech] }));
    this.labels = { prompt: feedbackLabel('prompt'), toast: feedbackLabel('toast'), tooltip: feedbackLabel('tooltip') };
    for (const label of Object.values(this.labels)) this.roots.hud.mount(label);
  }
  get noticeVisible(): boolean { return this.notice !== null && this.noticeFits; }
  get noticeActive(): boolean { return this.noticeVisible && !this.noticeUsed; }
  setBounds(bounds: GameFeedbackBounds, dpr = 1): void {
    this.roots.world.resize(bounds.worldWidth, bounds.worldHeight, dpr);
    this.roots.hud.resize(bounds.hudWidth, bounds.hudHeight, dpr);
    this.roots.notice.resize(bounds.hudWidth, bounds.hudHeight, dpr);
    this.arrange();
  }
  update(model: GameFeedbackModel): void {
    this.model = model;
    for (const root of Object.values(this.roots)) root.reducedMotion = model.reducedMotion ?? false;
    this.names.setProps({ labels: model.world.nameplates });
    this.quests.setProps({ entries: model.world.feedback.filter(entry => entry.kind === 'quest') });
    this.damage.setProps({ entries: model.world.feedback.filter(entry => entry.kind === 'damage') });
    this.speech.setProps({ messages: model.world.speech });
    this.hint.setProps({ hint: model.world.hint });
    const fishing = model.world.fishing;
    this.fishing.setStyle({ visible: fishing !== null && Number.isFinite(fishing.x + fishing.y + fishing.progress),
      inset: fishing ? { left: uiFixed(fishing.x - 12), top: uiFixed(fishing.y) } : undefined });
    this.fishing.setProps({ value: fishing?.progress ?? 0 }, false);
    for (const kind of ['prompt', 'toast', 'tooltip'] as const) this.labels[kind].update(model.hud[kind]);
    // A prompt of two lines reaches up to the toast, which then stands on the prompt.
    this.labels.toast.standOn(model.hud.prompt && model.hud.toast && model.hud.toast.side === undefined ? this.labels.prompt : null);
    const notice = model.hud.notice;
    const rewards = !notice && this.callbacks.onOpenRewards ? model.hud.touchRewards ?? 0 : 0;
    const { width, height } = this.roots.notice.viewport;
    const key = rewards > 0
      ? JSON.stringify([model.sessionKey, 'rewards', rewards, width, height, model.hud.touchPreferences])
      : JSON.stringify([model.sessionKey, notice?.id, notice?.track, notice?.points]);
    if (key !== this.noticeKey) {
      this.noticeKey = key; this.noticeUsed = false; this.noticeFits = true;
      this.roots.notice.input.cancelPointers(); this.roots.notice.focus.set(null);
      this.notice?.dispose(); this.notice = null;
      if (notice) {
        const scope: GameSkillNoticeScope = { sessionKey: model.sessionKey, noticeId: notice.id, track: notice.track, points: notice.points };
        const track = skillTrackName(notice.track);
        const message = notice.points === 1 ? `New ${track} skill point` : `${notice.points} new ${track} skill points`;
        const detail = `Spend ${notice.points === 1 ? 'it' : 'them'} in the Skills chapter.`;
        let dense = false, normalHeight = 0;
        const makePanel = () => uiActionNotice({ id: 'game.feedback.notice', message, detail, tone: 'success', activateOn: 'up', compact: true, dense,
          onOpen: () => this.activate(key, scope, true), onDismiss: () => this.activate(key, scope, false),
          layout: { position: 'absolute', width: 'grow', height: 'fit' } });
        let panel = makePanel();
        this.notice = this.roots.notice.mount(new UiElement({ id: 'game.feedback.notice-host',
          style: { display: 'stack', width: 'grow', height: 'grow' }, props: { singlePointer: true }, children: [panel],
          onKeyCapture: event => !!event.repeat && ['Enter', ' ', 'ContextMenu'].includes(event.key),
          measure: (element, available) => {
            const corner = this.model?.hud.notice?.corner, width = Math.max(0, Math.min(corner ? GAME_SIDE_TOAST_WIDTH : 260, available.width - 12));
            panel.setStyle({ visible: true, width: uiFixed(width), height: 'fit' });
            if (!dense) normalHeight = measureUiElement(panel, { width, height: Math.max(100, available.height) }).preferred.height;
            // HUD is arranged first. Rejection text has priority over the optional notice.
            const toast = this.model?.hud.toast ? this.labels.toast.bounds() : null;
            const budget = Math.max(0, Math.min(available.height, toast ? toast.y - 4 : available.height));
            const nextDense = budget < normalHeight;
            if (nextDense !== dense) {
              const focusId = this.roots.notice.focus.current?.id;
              this.roots.notice.input.cancelPointers(); panel.dispose();
              dense = nextDense; panel = makePanel(); element.append(panel);
              if (focusId) this.roots.notice.entries().find(row => row.element.id === focusId)?.element.requestFocus();
            }
            const fits = budget >= 16;
            if (this.noticeFits && !fits) { this.roots.notice.input.cancelPointers(); this.roots.notice.focus.set(null); }
            this.noticeFits = fits;
            const open = this.roots.notice.entries().find(({ element }) => element.id === 'game.feedback.notice:open')?.element;
            open?.setProps({ label: dense || width < 120 ? 'Open skills' : width < 200 ? `Skills +${notice.points}` : message });
            panel.setStyle({ visible: fits, width: uiFixed(width), height: 'fit' });
            const height = Math.min(budget, measureUiElement(panel, { width, height: available.height }).preferred.height);
            const y = corner ? corner.y - height : this.model?.hud.notice?.y ?? 0;
            panel.setStyle({ height: uiFixed(height), inset: { left: uiFixed(corner ? Math.max(0, corner.x - width) : (available.width - width) / 2),
              top: uiFixed(Math.max(0, Math.min(available.height - height, toast ? toast.y - height - 4 : Infinity, Number.isFinite(y) ? y : 0))) } });
            return { min: { width: 0, height: 0 }, preferred: available };
          },
        }));
      } else if (rewards > 0) {
        const { sessionKey } = model;
        // Keep the shortcut beside Zone in the compact strip, otherwise below the
        // minimap. A raised Block disc leaves room for just the action label.
        const compact = touchControlsUseCompactLayout(width, height);
        const block = touchControlLayout(width, height, model.hud.touchPreferences).blockButton;
        const narrow = !compact && block.x > width / 2 && block.y < 136;
        const buttonWidth = narrow ? 54 : 82;
        const left = compact ? 56 : (narrow ? block.x : width - 4) - buttonWidth;
        const button = uiButton({ id: 'game.feedback.rewards', tone: 'success', activateOn: 'up',
          label: narrow ? 'Rewards' : `Rewards ${rewards > 99 ? '99+' : rewards}`, ariaLabel: `Open expedition rewards (${rewards})`,
          layout: { position: 'absolute', width: uiFixed(buttonWidth), height: uiFixed(32),
            inset: { left: uiFixed(left), top: uiFixed(compact ? 4 : 100) } },
          onPress: () => {
            if (key === this.noticeKey && this.noticeActive) this.callbacks.onOpenRewards?.(sessionKey, rewards);
          } });
        button.setProps({ singlePointer: true });
        this.notice = this.roots.notice.mount(button);
      }
    }
    // Skill notice placement depends on the HUD's newly arranged toast.
    if (notice) this.notice?.invalidate();
    this.arrange();
  }
  private activate(key: string, scope: GameSkillNoticeScope, open: boolean): void {
    if (key !== this.noticeKey || !this.noticeActive) return;
    this.noticeUsed = true; this.roots.notice.input.cancelPointers();
    // Authority owns dismissal; prevent duplicate submission while awaiting its snapshot.
    (open ? this.callbacks.onOpenSkillNotice : this.callbacks.onDismissSkillNotice)(scope);
  }
  private arrange(): void { for (const root of Object.values(this.roots)) root.arrange(); }
  dispose(): void { for (const root of Object.values(this.roots)) root.dispose(); this.model = null; this.notice = null; }
}

/** The approved dark notice: rejections in red with a cross, successes in green with a tick,
 * prompts, info toasts and tooltips in cream on the neutral dark frame. */
const NOTICE_STYLE: Partial<Record<UiTone, { readonly frame: string; readonly ink: string; readonly glyph?: string }>> = {
  danger: { frame: 'tooltip_dark.poor', ink: UI_ITEM_INKS.unmet, glyph: 'glyph.cross.red' },
  success: { frame: 'tooltip_dark.uncommon', ink: UI_ITEM_INKS.equip, glyph: 'glyph.check' },
};
/** BUG-043: a toast shows its whole message, wrapping by words onto a second line. Only text too long even for
 * two lines ends in '...'; the client no longer cuts it to a fixed character count. */
export const GAME_TOAST_MAX_LINES = 2;
/** At the side of the screen a toast is narrower, so it may take more lines. */
export const GAME_SIDE_TOAST_MAX_LINES = 4, GAME_SIDE_TOAST_WIDTH = 200;
/** A wrapped toast narrows to the least width that keeps its line count, so the words share the lines evenly
 * instead of leaving one word alone underneath. One-line toasts and toasts past the line cap keep their width.
 * It never narrows below its longest word, so balancing can't split a word the full width kept whole. */
export function balancedToastWidth(text: string, width: number, chrome: number, minimum: number, maxLines = GAME_TOAST_MAX_LINES): number {
  const count = (textWidth: number) => uiTextLines(text, textWidth, 'body').length;
  const lines = count(width - chrome);
  if (lines < 2 || lines > maxLines) return width;
  const longestWord = Math.max(1, ...text.split(/\s+/u).map(word => measurePixelText(word)));
  // The least room between the longest word and the full width that keeps the line count.
  let least = Math.max(longestWord, minimum - chrome), most = width - chrome;
  while (least < most) { const middle = Math.floor((least + most) / 2); if (count(middle) <= lines) most = middle; else least = middle + 1; }
  return Math.min(width, most + chrome);
}
/** Shared frame/text composition; no legacy pixel painter or pointer handlers. */
function feedbackLabel(kind: string) {
  let model: GameFeedbackLabel | null = null, side: GameFeedbackLabel['side'], top: number | null = null, support: { top(): number | null } | null = null;
  const style = () => NOTICE_STYLE[tone] ?? { frame: 'tooltip_dark.neutral', ink: UI_ITEM_INKS.body, glyph: kind === 'toast' ? 'notice.info' : undefined };
  const toastLines = () => side === undefined ? GAME_TOAST_MAX_LINES : GAME_SIDE_TOAST_MAX_LINES;
  const textNode = () => uiText('', { id: `game.feedback.${kind}.text`, wrap: true, align: kind === 'tooltip' || side !== undefined ? 'left' : 'center', layout: { width: 'grow' },
    ...(kind === 'toast' ? { maxLines: toastLines(), lastLineEllipsis: true } : {}) }).setProps({ ink: style().ink });
  let text: UiElement, tone: UiTone = 'primary';
  text = textNode();
  // Tooltips title their first line in gold like the item tooltip; the rest reads in the body ink.
  const detailNode = () => uiText('', { id: `game.feedback.${kind}.detail`, wrap: true, align: 'left', layout: { width: 'grow', visible: false } }).setProps({ ink: UI_ITEM_INKS.body });
  let detail = detailNode(), note = kind === 'prompt' ? uiPrivateNote(() => model?.note, 'game.feedback.prompt.note') : null;
  let glyph: UiElement | null = null;
  const makeFrame = () => {
    const look = style();
    glyph = look.glyph ? new UiElement({ kind: 'glyph', style: { width: uiFixed(16), height: uiFixed(16), shrink: 0 }, paint(element, { context, art }) { if (art) paintUiSkin(context, art.skin.icon, look.glyph!, element.rect); } }) : null;
    return new UiElement({ id: `game.feedback.${kind}.frame`, kind: 'notice', props: { itemInks: true },
      style: { display: 'flex', direction: 'row', gap: 4, align: 'center', padding: { left: glyph ? 4 : 8, right: 8, top: 4, bottom: 4 }, position: 'absolute', height: 'fit' },
      children: [...(glyph ? [glyph] : []), kind === 'tooltip' ? uiFlex({ direction: 'column', gap: 2, grow: 1 }, [text, detail]) : note !== null ? uiFlex({ direction: 'column', gap: 2, grow: 1, align: 'center' }, [text, note]) : text],
      paint(element, { context, art }) { paintUiDarkFrame(element, context, art, look.frame); } });
  };
  // Very narrow screens drop the glyph so the words keep their room.
  const glyphShown = (width: number) => { const shown = glyph !== null && width >= 160; glyph?.setStyle({ visible: shown }); frame.setStyle({ padding: { left: shown ? 4 : 8, right: 8, top: 4, bottom: 4 } }); return shown;
  };
  let frame = makeFrame();
  // The HUD updates every frame; size a toast once per (text, width bounds, chrome) rather than re-wrapping it.
  let toastSize: { readonly key: string; readonly width: number; readonly height: number } | null = null;
  const sizeToast = (title: string, widest: number, chrome: number, minimum: number) => {
    const key = `${side}|${widest}|${chrome}|${minimum}|${title}`;
    if (toastSize?.key !== key) {
      const width = balancedToastWidth(title, widest, chrome, minimum, toastLines());
      toastSize = { key, width, height: UI_TEXT_METRICS.body.lineHeight * uiTextLines(title, width - chrome, 'body', true, toastLines(), true).length };
    }
    return toastSize;
  };
  const element = new UiElement({ id: `game.feedback.${kind}`, style: { display: 'stack', width: 'grow', height: 'grow' }, children: [frame],
    measure(_element, available) {
      const value = model;
      const visible = value !== null && (value.text.length > 0 || value.note !== undefined) && Number.isFinite(value.anchor.x + value.anchor.y);
      frame.setStyle({ visible }); top = null;
      if (visible) {
        const [title = '', ...rest] = kind === 'tooltip' ? value.text.split('\n') : [value.text];
        text.setProps({ text: title }); note?.setStyle({ visible: value.note !== undefined }); if (note !== null) text.setStyle({ visible: title.length > 0 });
        if (kind === 'tooltip') { text.setProps({ ink: rest.length ? UI_ITEM_INKS.flavour : UI_ITEM_INKS.body }); detail.setProps({ text: rest.join('\n') }).setStyle({ visible: rest.length > 0 }); }
        const maximum = Math.max(0, Math.min(kind === 'tooltip' ? 390 : side === undefined ? 320 : GAME_SIDE_TOAST_WIDTH, available.width - 12));
        text.setStyle({ width: 'fit' }); detail.setStyle({ width: 'fit' });
        const shown = glyphShown(available.width), inset = shown ? 36 : 16, room = { width: Math.max(0, maximum - inset), height: available.height };
        const natural = { width: Math.max(measureUiElement(text, room).preferred.width, rest.length ? measureUiElement(detail, room).preferred.width : 0, note !== null && value.note !== undefined ? measureUiElement(note, room).preferred.width : 0) };
        const minimum = kind === 'tooltip' ? 48 : 104, widest = Math.min(maximum, Math.max(minimum, natural.width + inset));
        // The text's real room: the frame's padding, plus the glyph and its gap when shown.
        const chrome = shown ? 4 + 16 + 4 + 8 : 16;
        const toast = kind === 'toast' ? sizeToast(title, widest, chrome, minimum) : null;
        const width = toast?.width ?? widest;
        text.setStyle({ width: 'grow' }); detail.setStyle({ width: 'grow' });
        frame.setStyle({ width: uiFixed(width), height: 'fit' });
        const maximumHeight = value.maxHeight !== undefined && Number.isFinite(value.maxHeight) ? Math.max(0, value.maxHeight) : available.height;
        const wanted = Math.min(available.height, maximumHeight, measureUiElement(frame, { width, height: available.height }).preferred.height);
        // Above the anchor when it fits (or when above is still the roomier side); otherwise below `below`.
        // Either way the frame stays clear of the anchored slot: it is capped to its side's room, never shifted onto it.
        const roomAbove = Math.max(0, Math.floor(value.anchor.y)), roomBelow = value.below === undefined ? -1 : Math.max(0, available.height - value.below);
        const hang = value.below !== undefined && wanted > roomAbove && roomBelow > roomAbove;
        const height = value.below === undefined ? wanted : Math.min(wanted, hang ? roomBelow : roomAbove);
        const under = support?.top() ?? null, above = under === null ? value.anchor.y : Math.min(value.anchor.y, under - 4);
        top = hang ? value.below! : Math.max(0, Math.min(available.height - height, above - height));
        frame.setStyle({ height: uiFixed(height), inset: {
          left: uiFixed(Math.max(0, Math.min(available.width - width, value.side === undefined ? value.anchor.x - width / 2 : value.anchor.x - width))),
          top: uiFixed(top),
        } });
      }
      return { min: { width: 0, height: 0 }, preferred: available };
    },
  });
  return Object.assign(element, { bounds: () => frame.visible ? frame.rect : null, top: () => top,
    standOn(next: { top(): number | null } | null) { support = next; }, update(next: GameFeedbackLabel | null) {
    const nextTone = next?.tone ?? 'primary';
    if (nextTone !== tone || next !== null && next.side !== side) { frame.dispose(); tone = nextTone; side = next?.side; text = textNode(); detail = detailNode(); if (note !== null) note = uiPrivateNote(() => model?.note, 'game.feedback.prompt.note'); frame = makeFrame(); element.append(frame); }
    model = next; element.invalidate();
  } });
}
