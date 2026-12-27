import { hearthFaceOfImage } from '../hearth-font.js';
import { touchControlLayout } from '../touch-control-layout.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { drawPixelText, measurePixelText, setPixelTextDensity } from '../pixel-ui.js';
import { balancedToastWidth, GameFeedback, GAME_SIDE_TOAST_WIDTH, GAME_TOAST_MAX_LINES, type GameFeedbackModel } from './feedback.js';
import { uiTextLines } from '../kit/components/text.js';
import { UI_TEXT_METRICS } from '../kit/tokens.js';
import { uiTestArt, uiTestAsset } from '../kit/lab/testing/art.js';
import { GameUiRuntime } from './runtime.js';
import type { UiElement } from '../kit/runtime/element.js';

const hosts: GameFeedback[] = [];
let glyphs: string[] = [];
function trackingCanvas(width: number, height: number) {
  const image = createCanvas(width, height), context = image.getContext('2d'), draw = context.drawImage.bind(context);
  context.drawImage = ((...args: Parameters<typeof context.drawImage>) => {
    const face = hearthFaceOfImage(args[0] as object); if (face) glyphs.push(face);
    return draw(...args);
  }) as typeof context.drawImage;
  return image;
}
afterEach(() => { for (const host of hosts.splice(0)) host.dispose(); vi.unstubAllGlobals(); });
function model(): GameFeedbackModel {
  return { sessionKey: 'player:a/connection:1/space:orchard', world: {
    nameplates: [{ id: 'a', x: 100, y: 35, text: 'Cellar keeper', offline: true }],
    feedback: [{ id: 'damage', kind: 'damage', x: 120, y: 30, amount: 12, critical: true, progress: .3, presentation: 'combat' },
      { id: 'quest', kind: 'quest', x: 190, y: 38, artwork: uiTestAsset('icon_cf_quest_offer') }],
    speech: [{ id: 'public', x: 80, y: 90, kind: 'say', text: 'Meet at the orchard.' },
      { id: 'private', x: 200, y: 110, kind: 'tell', text: 'Only the recipient sees this.' },
      { id: 'thought', x: 150, y: 150, kind: 'thought', text: 'Remember my tools.' }],
    hint: { x: 160, y: 175, title: 'Apple Tree', lines: ['Paused', 'Needs water'], progress: .5, tone: 'warning' },
    fishing: { id: 'cast:7', x: 40, y: 40, progress: .25 },
  }, hud: {
    prompt: { text: 'E — water tree', anchor: { x: 160, y: 175 } },
    toast: { text: 'Not enough space', tone: 'danger', anchor: { x: 160, y: 130 } },
    tooltip: { text: 'Copper Pick\nDurability 12 / 20', anchor: { x: 160, y: 70 } },
    notice: { id: 'farming:3', track: 'farming', points: 2, y: 100 },
  } };
}
async function fixture() {
  const callbacks = { onOpenRewards: vi.fn(), onOpenSkillNotice: vi.fn(), onDismissSkillNotice: vi.fn() };
  const art = await uiTestArt();
  vi.stubGlobal('document', { createElement: () => trackingCanvas(1, 1) });
  const host = new GameFeedback(art, callbacks); hosts.push(host);
  host.setBounds({ worldWidth: 320, worldHeight: 180, hudWidth: 300, hudHeight: 160 }, 1.5); host.update(model());
  const node = (id: string) => host.roots.notice.entries().find(row => row.element.id === id)!.element;
  const point = (element: UiElement) => ({ x: element.rect.x + element.rect.width / 2, y: element.rect.y + element.rect.height / 2 });
  return { host, callbacks, art, node, point };
}
describe('production feedback compositions', () => {
  it('stands a message at the side: its corner is where it is told, narrow, with room for more lines', async () => {
    const f = await fixture(), m = model(), text = 'You have not got enough vigour left for that. Sit down for a while or eat something.';
    f.host.update({ ...m, hud: { prompt: m.hud.prompt, toast: { text, side: 'right', anchor: { x: 296, y: 150 } }, tooltip: null, notice: null } });
    for (const root of Object.values(f.host.roots)) root.arrange();
    const frame = Object.values(f.host.roots).flatMap(root => root.entries()).find(row => row.element.id === 'game.feedback.toast.text')!.element.parent!;
    let box: UiElement = frame; while (box.parent && box.parent.rect.width <= GAME_SIDE_TOAST_WIDTH) box = box.parent;
    expect(box.rect.x + box.rect.width).toBe(296); expect(box.rect.y + box.rect.height).toBe(150); expect(box.rect.width).toBeLessThanOrEqual(GAME_SIDE_TOAST_WIDTH);
  });
  it('paints quest indicators behind a hover hint but damage above it, with speech last', async () => {
    const f = await fixture(), m = model();
    f.host.update({ ...m, world: { ...m.world, nameplates: [], fishing: null,
      feedback: [{ ...m.world.feedback[0]!, x: 100, y: 88 }, { ...m.world.feedback[1]!, x: 100, y: 45 }],
      hint: { x: 100, y: 100, title: 'Apple Tree', lines: ['Needs water before it fruits'], tone: 'neutral' },
      speech: [{ id: 'speech', x: 270, y: 170, kind: 'say', text: 'Hello' }],
    } });
    const root = f.host.roots.world, paints: string[] = [];
    const target = (id: string) => root.entries().find(row => row.element.id === id)!.element;
    const hint = root.entries().find(row => row.element.kind === 'world-hint')!.element.children[0]!;
    for (const [name, node] of [['quest', target('world-feedback:quest')], ['hint', hint],
      ['damage', target('world-feedback:damage')], ['speech', target('world-speech:speech')]] as const) {
      const paint = node.hooks.paint!;
      vi.spyOn(node.hooks, 'paint').mockImplementation((...args) => { paints.push(name); paint(...args); });
    }
    const damage = target('world-feedback:damage');
    // The damage number's centre lies over the hover card, so paint order decides what shows.
    const centre = { x: damage.rect.x + damage.rect.width / 2, y: damage.rect.y + damage.rect.height / 2 };
    expect(centre.x).toBeGreaterThanOrEqual(hint.rect.x); expect(centre.x).toBeLessThanOrEqual(hint.rect.x + hint.rect.width);
    expect(centre.y).toBeGreaterThanOrEqual(hint.rect.y); expect(centre.y).toBeLessThanOrEqual(hint.rect.y + hint.rect.height);
    const canvas = createCanvas(320,180), context = canvas.getContext('2d');
    root.drawInContext(context as unknown as CanvasRenderingContext2D, 500);
    expect(paints).toEqual(['quest', 'hint', 'damage', 'speech']);
    const pixels = context.getImageData(damage.rect.x, damage.rect.y, damage.rect.width, damage.rect.height).data;
    let yellow = 0;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i] === 255 && pixels[i + 1] === 211 && pixels[i + 2] === 78) yellow++;
    expect(yellow).toBeGreaterThan(0);
  });
  it('respects projected equipment clearance for an oversized multiline tooltip', async () => {
    const f = await fixture(), m = model();
    f.host.setBounds({ worldWidth: 160, worldHeight: 90, hudWidth: 160, hudHeight: 90 });
    f.host.update({ ...m, hud: { ...m.hud, tooltip: { text: Array.from({ length: 20 }, (_, i) => `Equipment detail ${i}`).join('\n'),
      anchor: { x: 80, y: 54 }, maxHeight: 50 } } });
    const frame = f.host.roots.hud.entries().find(row => row.element.id === 'game.feedback.tooltip.frame')!.element;
    expect(frame.rect.height).toBeLessThanOrEqual(50);
    expect(frame.rect.y).toBeGreaterThanOrEqual(4);
    expect(frame.rect.y + frame.rect.height).toBeLessThanOrEqual(54);
    expect(frame.rect).toEqual(frame.clip);
  });
  it('lifts the toast over a prompt that takes more lines, and lets it down again', async () => {
    const f = await fixture(), m = model(), toast = { text: 'Not enough space', tone: 'danger' as const, anchor: { x: 150, y: 120 } };
    const frame = (kind: string) => f.host.roots.hud.entries().find(row => row.element.id === `game.feedback.${kind}.frame`)!.element.rect;
    const show = (text: string | null) => f.host.update({ ...m, hud: { ...m.hud, tooltip: null, notice: null, toast, prompt: text === null ? null : { text, anchor: { x: 150, y: 146 } } } });
    show('[E] Talk'); expect(frame('toast').y + frame('toast').height).toBe(120);
    show('[E] Talk to the farmer about the orchard and everything that grows in it this season');
    expect(frame('prompt').y).toBeLessThan(120); expect(frame('toast').y + frame('toast').height).toBe(frame('prompt').y - 4);
    show(null); expect(frame('toast').y + frame('toast').height).toBe(120);
  });
  it.each([[106,60,48], [320,180,55], [800,600,506]])('keeps simultaneous toast and notice separated at %ix%i', async (width, height, bottom) => {
    const f = await fixture(), m = model();
    f.host.setBounds({ worldWidth: width, worldHeight: height, hudWidth: width, hudHeight: height });
    f.host.update({ ...m, hud: { ...m.hud, prompt: null, tooltip: null, toast: { text: 'Not enough space', tone: 'danger', anchor: { x: width / 2, y: bottom } },
      notice: { ...m.hud.notice!, y: bottom - 36 } } });
    const toast = f.host.roots.hud.entries().find(row => row.element.id === 'game.feedback.toast.frame')!.element;
    const notice = f.node('game.feedback.notice');
    expect(f.host.noticeVisible).toBe(true); expect(f.host.noticeActive).toBe(true);
    expect(notice.rect.y + notice.rect.height).toBeLessThanOrEqual(toast.rect.y - 4);
    expect(notice.rect).toEqual(notice.clip);
    for (const id of ['game.feedback.notice:open', 'game.feedback.notice:dismiss']) {
      const control = f.node(id); expect(control.rect).toEqual(control.clip); expect(control.rect.height).toBeGreaterThanOrEqual(16);
    }
    const directory = process.env['ORCHARD_FEEDBACK_EVIDENCE'];
    if (directory) {
      const scale = width === 106 ? 3 : 1, canvas = createCanvas(Math.ceil(width * scale * 1.25), Math.ceil(height * scale * 1.25));
      const context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D; context.scale(scale * 1.25, scale * 1.25);
      f.host.roots.hud.drawInContext(context, 500); f.host.roots.notice.drawInContext(context, 500);
      mkdirSync(directory, { recursive: true }); writeFileSync(`${directory}/notice-toast-${width}x${height}.png`, canvas.toBuffer('image/png'));
    }
  });
  it('temporarily hides a notice for a large rejection toast, cancels its held tail and restores unchanged authority', async () => {
    const f = await fixture(), m = model(), root = f.host.roots.notice;
    f.host.setBounds({ worldWidth: 106, worldHeight: 60, hudWidth: 106, hudHeight: 60 });
    f.host.update({ ...m, hud: { ...m.hud, toast: null } });
    const point = f.point(f.node('game.feedback.notice:open'));
    root.pointer({ type: 'down', point, pointerId: 1, button: 0 });
    // Toasts stop at two lines (BUG-043), so this one is anchored high enough to leave the notice under 16px.
    const longToast = { text: 'Not enough space in this full inventory', tone: 'danger' as const, anchor: { x: 53, y: 40 } };
    f.host.update({ ...m, hud: { ...m.hud, toast: longToast } });
    expect(f.host.noticeVisible).toBe(false); expect(f.host.noticeActive).toBe(false);
    root.pointer({ type: 'up', point, pointerId: 1, button: 0 }); root.key({ key: 'Enter' });
    expect(f.callbacks.onOpenSkillNotice).not.toHaveBeenCalled(); expect(f.callbacks.onDismissSkillNotice).not.toHaveBeenCalled();
    f.host.update({ ...m, hud: { ...m.hud, toast: null } });
    expect(f.host.noticeVisible).toBe(true); expect(f.host.noticeActive).toBe(true);
    root.focus.set(f.node('game.feedback.notice:open')); root.key({ key: 'Enter' });
    expect(f.callbacks.onOpenSkillNotice).toHaveBeenCalledExactlyOnceWith({ sessionKey: m.sessionKey, noticeId: m.hud.notice!.id, track: 'farming', points: 2 });
  });
  // BUG-043: toasts wrap by words onto a second line instead of losing their ending.
  describe('toast wrapping (BUG-043)', () => {
    const toastIn = async (text: string, width = 400, height = 200) => {
      const f = await fixture(), m = model();
      f.host.setBounds({ worldWidth: width, worldHeight: height, hudWidth: width, hudHeight: height });
      f.host.update({ ...m, hud: { ...m.hud, prompt: null, tooltip: null, notice: null, toast: { text, tone: 'danger', anchor: { x: width / 2, y: height - 20 } } } });
      const find = (id: string) => f.host.roots.hud.entries().find(row => row.element.id === id)!.element;
      const node = find('game.feedback.toast.text'), frame = find('game.feedback.toast.frame');
      return { frame, node, lines: uiTextLines(String(node.props['text']), node.rect.width, 'body', true, GAME_TOAST_MAX_LINES, true) };
    };
    it('keeps a short toast on one line at its natural width', async () => {
      const { frame, lines } = await toastIn('Not enough inventory space');
      expect(lines).toEqual(['Not enough inventory space']);
      // The width of its letters, plus the glyph, gap and padding allowance.
      expect(frame.rect.width).toBe(measurePixelText('Not enough inventory space') + 36); expect(frame.rect.height).toBe(24);
    });
    it('wraps a long toast by words onto two balanced lines', async () => {
      const text = 'You need more ranks in this specialization before you can use this tool on hard stone';
      const { frame, lines } = await toastIn(text);
      expect(lines).toHaveLength(2); expect(lines.join(' ')).toBe(text);
      const [first, second] = lines.map(line => measurePixelText(line));
      expect(Math.abs(first! - second!)).toBeLessThan(60);
      expect(frame.rect.width).toBeLessThan(320); expect(frame.rect.height).toBe(28);
    });
    it('uses the full width before it wraps', async () => {
      // The longest row of words that fits beside the glyph: 320px less 36px.
      const words = 'This toast is as long as a toast can be and it still fits on one single line without any wrap at all'.split(' ');
      let text = words[0]!; for (const word of words.slice(1)) if (measurePixelText(`${text} ${word}`) <= 284) text += ` ${word}`; else break;
      const { frame, lines } = await toastIn(text);
      expect(lines).toEqual([text]); expect(frame.rect.width).toBe(measurePixelText(text) + 36); expect(frame.rect.width).toBeGreaterThan(280);
    });
    it('fits both lines of a toast that only just wraps on a narrow HUD', async () => {
      // A 240-wide HUD leaves the text 196px beside the glyph.
      const { frame, node, lines } = await toastIn('Empty the extra pack slots before you unequip the backpack', 240);
      expect(lines).toHaveLength(2); expect(lines.join(' ')).toBe('Empty the extra pack slots before you unequip the backpack');
      expect(node.rect.height).toBe(20); expect(frame.rect.height).toBe(28);
    });
    it('never balances a toast into a word break the full width kept whole', async () => {
      // Raw server errors reach the toast through the failure-wording fallback, so long single words happen.
      const text = 'UNCHARACTERISTICALLY UNAVAILABLE';
      const longest = measurePixelText('UNCHARACTERISTICALLY');
      let whole = 0;
      for (let width = 147; width <= 234; width += 1) {
        const { lines } = await toastIn(text, width);
        // Whatever the full width does (when too narrow it must split the long word), balancing never adds a split.
        const chrome = width >= 160 ? 32 : 16, full = Math.min(320, width - 12) - chrome;
        expect(lines, `${width}`).toEqual(uiTextLines(text, full, 'body', true, GAME_TOAST_MAX_LINES, true));
        if (full >= longest) { whole += 1; expect(lines.join(' '), `${width}`).toBe(text); }
      }
      expect(whole).toBeGreaterThan(60);
      // The balancer stops at the longest word instead of splitting it across the lines.
      expect(balancedToastWidth(text, 160, 32, 104)).toBe(longest + 32);
    });
    it('re-sizes a cached toast whenever its text or room changes', async () => {
      const long = 'You need more ranks in this specialization before you can use this tool on hard stone', short = 'Not enough space';
      const f = await fixture(), m = model();
      const show = (text: string, width: number) => {
        f.host.setBounds({ worldWidth: width, worldHeight: 200, hudWidth: width, hudHeight: 200 });
        f.host.update({ ...m, hud: { ...m.hud, prompt: null, tooltip: null, notice: null, toast: { text, tone: 'danger', anchor: { x: width / 2, y: 180 } } } });
        const frame = f.host.roots.hud.entries().find(row => row.element.id === 'game.feedback.toast.frame')!.element;
        return `${frame.rect.width}x${frame.rect.height}`;
      };
      const fresh = [show(long, 400), show(short, 400), show(long, 180)];
      expect(fresh[0]).toMatch(/x28$/u); expect(fresh[1]).toBe(`${measurePixelText('Not enough space') + 36}x24`); expect(fresh[2]).not.toBe(fresh[0]);
      expect([show(long, 400), show(long, 400), show(short, 400), show(long, 180)]).toEqual([fresh[0], fresh[0], fresh[1], fresh[2]]);
    });
    it('caps a toast at two lines and marks the cut with an ellipsis after a whole word', async () => {
      const text = 'This message is far too long for any toast to show in full because it keeps going well past two lines of text and then some more words after that, and yet more after those';
      const { frame, lines } = await toastIn(text);
      expect(lines).toHaveLength(2); expect(lines[1]!.endsWith('...')).toBe(true);
      expect(text.startsWith(`${lines.join(' ').slice(0, -3)} `)).toBe(true);
      expect(frame.rect.width).toBe(320); expect(frame.rect.height).toBe(28);
    });
  });
  // BUG-049: a label with a glyph beside its text used to be measured as if the text had the whole row,
  // so a wrapped prompt got too little height and its lower lines were clipped.
  it.each(['danger', 'success'] as const)('fits every wrapped line of a %s prompt with a glyph (BUG-049)', async (tone) => {
    const f = await fixture(), m = model(), text = '[E] Harvest the ancient Apple Tree and gather all of its ripe winter fruit';
    f.host.setBounds({ worldWidth: 160, worldHeight: 120, hudWidth: 160, hudHeight: 120 });
    f.host.update({ ...m, hud: { ...m.hud, toast: null, tooltip: null, notice: null, prompt: { text, tone, anchor: { x: 80, y: 110 } } } });
    const find = (id: string) => f.host.roots.hud.entries().find(row => row.element.id === id)!.element;
    const node = find('game.feedback.prompt.text'), frame = find('game.feedback.prompt.frame');
    const lines = uiTextLines(text, node.rect.width, 'body', true);
    expect(lines.length).toBeGreaterThanOrEqual(3);
    expect(node.rect.height).toBeGreaterThanOrEqual(lines.length * UI_TEXT_METRICS.body.lineHeight);
    expect(node.rect.y + node.rect.height).toBeLessThanOrEqual(frame.rect.y + frame.rect.height - 4);
    expect(node.clip).toEqual(node.rect);
  });
  it('uses stable roots, separate world/safe viewports and no passive input interception', async () => {
    const f = await fixture(), roots = f.host.roots;
    expect(roots.world.viewport.width).toBe(320); expect(roots.hud.viewport.width).toBe(300);
    for (const root of [roots.world, roots.hud]) {
      expect(root.entries().some(({ element }) => element.focusable || element.pointerMode === 'capture')).toBe(false);
      expect(root.pointer({ type: 'down', point: { x: 150, y: 100 }, pointerId: 1, button: 0 })).toBe(false);
      expect(root.wheel({ point: { x: 150, y: 100 }, deltaX: 0, deltaY: 50 })).toBe(false);
      root.key({ key: 'Tab' }); expect(root.focus.current).toBeNull();
    }
    f.host.update(model()); f.host.setBounds({ worldWidth: 640, worldHeight: 360, hudWidth: 600, hudHeight: 340 });
    expect(f.host.roots).toBe(roots); expect(Object.values(roots).every(root => root.scale === 1)).toBe(true);
    expect(f.callbacks.onOpenSkillNotice).not.toHaveBeenCalled();
  });
  it('preserves already filtered public/private/thought messages and projected timers until caller removes them', async () => {
    const f = await fixture(), m = model(), hint = f.host.roots.world.entries().find(row => row.element.kind === 'world-hint')!.element;
    const speech = f.host.roots.world.entries().find(row => row.element.kind === 'world-speech')!.element;
    const canvas = createCanvas(320, 180), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
    f.host.roots.world.drawInContext(context, 1_000_000);
    expect(speech.props['messages']).toEqual(m.world.speech);
    expect(hint.props['hint']).toEqual(m.world.hint);
    expect(f.host.roots.world.entries().find(row => row.element.id === 'game.feedback.fishing')!.element.props['value']).toBe(.25);
    f.host.update({ ...m, world: { ...m.world, speech: [], hint: null, feedback: [], fishing: null } });
    expect(speech.children).toHaveLength(0); expect(hint.children[0]!.visible).toBe(false);
    expect(f.host.roots.world.entries().some(row => row.element.id === 'world-feedback:damage')).toBe(false);
  });
  it('submits one release or keyboard gesture with expected scope and keeps harmless snapshots/focus stable', async () => {
    const f = await fixture(), root = f.host.roots.notice, open = f.node('game.feedback.notice:open'), p = f.point(open);
    root.pointer({ type: 'down', point: p, pointerId: 1, button: 0 }); expect(f.callbacks.onOpenSkillNotice).not.toHaveBeenCalled();
    f.host.update(model()); expect(f.node(open.id)).toBe(open);
    root.pointer({ type: 'up', point: p, pointerId: 1, button: 0 });
    expect(f.callbacks.onOpenSkillNotice).toHaveBeenCalledExactlyOnceWith({ sessionKey: model().sessionKey, noticeId: 'farming:3', track: 'farming', points: 2 });
    root.key({ key: 'Enter', repeat: true }); root.key({ key: 'Enter' }); expect(f.callbacks.onOpenSkillNotice).toHaveBeenCalledOnce();
    const m = model(); f.host.update({ ...m, hud: { ...m.hud, notice: { ...m.hud.notice!, id: 'new-notice' } } });
    const dismiss = f.node('game.feedback.notice:dismiss'); root.focus.set(dismiss);
    f.host.setBounds({ worldWidth: 800, worldHeight: 600, hudWidth: 780, hudHeight: 580 });
    expect(root.focus.current).toBe(dismiss); root.key({ key: ' ', repeat: true }); expect(f.callbacks.onDismissSkillNotice).not.toHaveBeenCalled();
    root.key({ key: ' ' }); expect(f.callbacks.onDismissSkillNotice).toHaveBeenCalledOnce();
  });
  it.each(['session', 'notice', 'track', 'points', 'hidden'] as const)('cancels a held notice after %s changes and accepts a fresh gesture', async change => {
    const f = await fixture(), root = f.host.roots.notice, m = model(), p = f.point(f.node('game.feedback.notice:open'));
    root.pointer({ type: 'down', point: p, pointerId: 1, button: 0, pointerType: 'touch' });
    const next = { ...m, sessionKey: change === 'session' ? 'reconnected' : m.sessionKey, hud: { ...m.hud, notice: change === 'hidden' ? null : {
      ...m.hud.notice!, id: change === 'notice' ? 'new' : m.hud.notice!.id, track: change === 'track' ? 'mining' : m.hud.notice!.track,
      points: change === 'points' ? 3 : m.hud.notice!.points,
    } } };
    f.host.update(next); if (change === 'hidden') f.host.update(m);
    root.pointer({ type: 'up', point: p, pointerId: 1, button: 0, pointerType: 'touch' }); expect(f.callbacks.onOpenSkillNotice).not.toHaveBeenCalled();
    const fresh = f.point(f.node('game.feedback.notice:open'));
    root.pointer({ type: 'down', point: fresh, pointerId: 2, button: 0, pointerType: 'touch' });
    root.pointer({ type: 'up', point: fresh, pointerId: 2, button: 0, pointerType: 'touch' }); expect(f.callbacks.onOpenSkillNotice).toHaveBeenCalledOnce();
  });
  it('keeps notice hit testing bounded and retires captured tails when parent masks input', async () => {
    const f = await fixture(), runtime = new GameUiRuntime(); let available = true;
    runtime.register({ id: 'feedback-notice', priority: 175, root: f.host.roots.notice, active: () => available && f.host.noticeActive, blocking: () => false });
    expect(runtime.pointer({ type: 'down', point: { x: 0, y: 0 }, pointerId: 1, button: 0 })).toBe(false);
    const p = f.point(f.node('game.feedback.notice:open'));
    runtime.pointer({ type: 'down', point: p, pointerId: 2, button: 0 }); available = false; runtime.reconcile();
    runtime.pointer({ type: 'up', point: p, pointerId: 2, button: 0 }); expect(f.callbacks.onOpenSkillNotice).not.toHaveBeenCalled(); runtime.dispose();
  });
  it('isolates a second touch without stealing the first notice gesture', async () => {
    const f = await fixture(), root = f.host.roots.notice, open = f.point(f.node('game.feedback.notice:open')),
      dismiss = f.point(f.node('game.feedback.notice:dismiss'));
    root.pointer({ type: 'down', point: open, pointerId: 1, button: 0, pointerType: 'touch', isPrimary: true });
    const focus = root.focus.current;
    root.pointer({ type: 'down', point: dismiss, pointerId: 2, button: 0, pointerType: 'touch', isPrimary: false });
    expect(root.focus.current).toBe(focus);
    root.pointer({ type: 'up', point: dismiss, pointerId: 2, button: 0, pointerType: 'touch', isPrimary: false });
    expect(f.callbacks.onDismissSkillNotice).not.toHaveBeenCalled(); expect(root.focus.current).toBe(focus);
    root.pointer({ type: 'up', point: open, pointerId: 1, button: 0, pointerType: 'touch', isPrimary: true });
    expect(f.callbacks.onOpenSkillNotice).toHaveBeenCalledOnce();
    expect(f.host.noticeActive).toBe(false); expect(f.host.noticeVisible).toBe(true);
    const m = model(); f.host.update({ ...m, hud: { ...m.hud, notice: null } }); expect(f.host.noticeVisible).toBe(false);
  });
  it.each([1, 2, 3])('draws real art at UI scale %i and fractional DPR with constrained controls/labels', async scale => {
    const f = await fixture();
    for (const width of [320, 800]) {
      const logicalWidth = Math.floor(width / scale), height = Math.floor((width === 320 ? 180 : 600) / scale);
      f.host.setBounds({ worldWidth: logicalWidth, worldHeight: height, hudWidth: logicalWidth, hudHeight: height }, 1.25);
      const m = model(); f.host.update({ ...m, world: { ...m.world, hint: null }, hud: { ...m.hud,
        tooltip: { text: 'A very long Copper Pickaxe name with durability 12 / 20', anchor: { x: logicalWidth / 2, y: height } } } });
      for (const [name, root] of Object.entries(f.host.roots)) {
        const canvas = trackingCanvas(Math.ceil(width * 1.25), Math.ceil(height * scale * 1.25));
        const context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
        setPixelTextDensity(2, 1); glyphs = []; drawPixelText(context, f.art.pixel, 'Calibrate', 0, 0, { font: 'header' });
        expect(glyphs).toContain('title'); context.clearRect(0, 0, canvas.width, canvas.height); glyphs = [];
        root.draw(context, 500, false, { scale, x: 0, y: 0 });
        expect(glyphs).toContain(scale === 1 ? 'tiny' : 'text');
        const directory = process.env['ORCHARD_FEEDBACK_EVIDENCE'];
        if (directory) { mkdirSync(directory, { recursive: true }); writeFileSync(`${directory}/${name}-${width}-scale${scale}-dpr1.25.png`, canvas.toBuffer('image/png')); writeFileSync(`${directory}/${name}-${width}-scale${scale}.json`, JSON.stringify(root.entries().map(({element}) => ({id:element.id,kind:element.kind,rect:element.rect,clip:element.clip,style:element.style})), null, 2)); }
      }
      f.host.update({ ...m, world: { nameplates: [], feedback: [], speech: [], fishing: null,
        hint: { ...m.world.hint!, x: logicalWidth / 2, y: height } } });
      const hintCanvas = trackingCanvas(Math.ceil(width * 1.25), Math.ceil(height * scale * 1.25));
      glyphs = []; f.host.roots.world.draw(hintCanvas.getContext('2d') as unknown as CanvasRenderingContext2D, 500, false, { scale, x: 0, y: 0 });
      expect(glyphs).toContain(scale === 1 ? 'tiny' : 'text');
      for (const { element } of f.host.roots.world.entries().filter(row => ['text','meter'].includes(row.element.kind))) expect(element.rect).toEqual(element.clip);
      const directory = process.env['ORCHARD_FEEDBACK_EVIDENCE'];
      if (directory) writeFileSync(`${directory}/hint-${width}-scale${scale}-dpr1.25.png`, hintCanvas.toBuffer('image/png'));
      for (const id of ['game.feedback.notice:open', 'game.feedback.notice:dismiss']) {
        const node = f.node(id); expect(node.rect).toEqual(node.clip); expect(node.rect.width).toBeGreaterThan(0);
      }
      for (const { element } of f.host.roots.hud.entries().filter(row => row.element.kind === 'frame')) expect(element.rect).toEqual(element.clip);
    }
  });
});

it('cancels stale touch reward taps and restores pending receipts after a skill notice', async () => {
  const f = await fixture(), m = model(), root = f.host.roots.notice;
  const update = (touchRewards?: number, notice: GameFeedbackModel['hud']['notice'] = null) =>
    f.host.update({ ...m, hud: { ...m.hud, notice, touchRewards } });
  update();
  expect(f.host.noticeVisible).toBe(false);
  update(2);
  const button = () => f.node('game.feedback.rewards');
  expect(button().props['label']).toBe('Rewards 2');
  const touch = { pointerId: 1, button: 0, pointerType: 'touch', point: f.point(button()) };
  root.pointer({ ...touch, type: 'down' });
  update(1);
  root.pointer({ ...touch, type: 'up' });
  expect(f.callbacks.onOpenRewards).not.toHaveBeenCalled();
  expect(button().props['label']).toBe('Rewards 1');
  update(1, m.hud.notice);
  expect(f.node('game.feedback.notice:open')).toBeDefined();
  expect(root.entries().some(row => row.element.id === 'game.feedback.rewards')).toBe(false);
  update(1);
  root.pointer({ ...touch, type: 'down' });
  root.pointer({ ...touch, type: 'up' });
  expect(f.callbacks.onOpenRewards).toHaveBeenCalledExactlyOnceWith(m.sessionKey, 1);
  update(0);
  expect(f.host.noticeVisible).toBe(false);
});

it('keeps Rewards reachable across phone rotation and raised thumb controls', async () => {
  const f = await fixture(), m = model();
  for (const [width, height] of [[390, 844], [568, 320], [390, 350], [320, 568]] as const) {
    const touchPreferences = { swapped: false, bottomOffset: 120 };
    f.host.setBounds({ worldWidth: width, worldHeight: height, hudWidth: width, hudHeight: height });
    f.host.update({ ...m, hud: { ...m.hud, notice: null, touchRewards: 2, touchPreferences } });
    const button = f.node('game.feedback.rewards');
    expect(button.clip).toEqual(button.rect);
    expect(button.clip.height).toBe(32);
    const block = touchControlLayout(width, height, touchPreferences).blockButton;
    expect(button.rect.y + button.rect.height <= block.y || button.rect.x + button.rect.width <= block.x).toBe(true);
    f.host.roots.notice.drawInContext(createCanvas(width, height).getContext('2d') as unknown as CanvasRenderingContext2D);
  }
});
