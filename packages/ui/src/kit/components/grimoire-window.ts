import type { ItemStack } from '@orchard/sim';
import type { LoadedAsset } from '../../assets.js';
import { drawPixelText, fitPixelText, measurePixelText } from '../../pixel-ui.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed } from '../layout/box.js';
import { UI_GROUNDS, UI_STATUS_TONES } from '../skin/grounds.js';
import { paintUiSkin, uiElementGround } from './art.js';
import { uiButton } from './button.js';
import { uiFrame } from './frame.js';
import { uiSlot } from './inventory.js';
import { uiFlex, uiScrollArea, uiSeparator } from './layout.js';
import { paintUiRowWash, uiCard, uiFact, uiHeading } from './parts.js';
import { uiBookTabClose } from './recipe-book.js';
import { uiSlotArt } from './slot-art.js';
import { uiText } from './text.js';

/**
 * Open Grimoire window (wiki: Roadmap/Grimoire and Spell Pages; approved mock-ups 03, 04, 05).
 *
 * Desktop: two-leaf open book (`uiFrame({ style: 'book' })`) — left leaf shows either the selected
 * bound chapter (03) or the selected loose-page trail with earned margin hints (04); right leaf
 * shows Chapters (`N of capacity`), Pages in the pocket grouped by spell (one entry per spell with
 * count + page pips), and the resting notice.
 *
 * Phone: single-leaf parchment (`uiFrame({ style: 'parchment' })`) switching cleanly between the
 * index screen and the chapter or trail detail screen with a Back button (05).
 */

export interface UiGrimoireChapter {
  readonly slotIndex: number;
  readonly trailSlug: string;
  readonly spellSlug: string;
  readonly spellName: string;
  readonly road: string;
  readonly rank: 'plain' | 'illuminated' | 'gilded';
  readonly chapterItem: ItemStack;
  readonly boundByYou: boolean;
  readonly description: string;
  readonly mana: number;
  readonly cooldownSeconds: number;
  readonly rangeTiles: number;
  readonly minLevel: number;
  readonly onSpellBar: boolean;
}

export type UiGrimoirePageStatus = 'read' | 'half' | 'faded' | 'sealed' | 'missing';

export interface UiGrimoirePageEntry {
  readonly number: number;
  readonly status: UiGrimoirePageStatus;
  readonly item: ItemStack | null;
  /** Earned margin hint (only present after the hero finds/mends/unseals this page). */
  readonly hint: string | null;
  /** Seal or mending guidance when the page is sealed, faded, or a single half. */
  readonly clue: string | null;
}

/** All loose pages of one spell grouped into a single pocket entry with a count. */
export interface UiGrimoirePocketTrail {
  readonly trailSlug: string;
  readonly spellName: string;
  readonly road: string;
  /** Stack icon (`icon_spell_pages_loose_<road>`). */
  readonly iconItem: ItemStack;
  readonly foundCount: number;
  readonly totalPages: number;
  readonly carriedCount: number;
  readonly following: boolean;
  readonly pages: readonly UiGrimoirePageEntry[];
}

export type UiGrimoireSelection =
  | { readonly kind: 'chapter'; readonly index: number }
  | { readonly kind: 'trail'; readonly trailSlug: string; readonly pageNumber: number };

export interface UiGrimoireWindowModel {
  readonly id: string;
  readonly bookName: string;
  readonly chapterCapacity: number;
  readonly pocketCapacity: number;
  readonly pocketUsed: number;
  readonly resting: boolean;
  readonly chapters: readonly UiGrimoireChapter[];
  readonly pocketTrails: readonly UiGrimoirePocketTrail[];
  readonly selection: UiGrimoireSelection | null;
  readonly phoneView?: 'index' | 'detail';
  /** Name of the first chapter in the player's bag that can be placed into an empty slot while resting. */
  readonly puttableChapterName?: string | null;
  /** Number of loose spell pages in the player's bag that can be tucked into the pocket. */
  readonly puttablePagesCount?: number;
}

export interface UiGrimoireWindowOptions {
  readonly model: UiGrimoireWindowModel;
  readonly artwork?: Readonly<Record<string, LoadedAsset>>;
  readonly iconAnimation?: (item: ItemStack) => string;
  readonly onSelectChapter?: (index: number) => void;
  readonly onSelectTrail?: (trailSlug: string, pageNumber: number) => void;
  readonly onTakeChapter?: (slotIndex: number) => void;
  readonly onPutChapter?: (slotIndex: number) => void;
  readonly onShowChapterPages?: (trailSlug: string) => void;
  readonly onSendToSpellBar?: (spellSlug: string) => void;
  readonly onTakeTrailPages?: (trailSlug: string) => void;
  readonly onPutLoosePages?: () => void;
  readonly onFollowTrail?: (trailSlug: string) => void;
  readonly onPhoneBack?: () => void;
  readonly onClose?: () => void;
}

export interface UiGrimoireWindowElement extends UiElement {
  updateGrimoire(model: UiGrimoireWindowModel): void;
  arrangeGrimoire(width: number, height: number, touch: boolean): void;
}

const RANK_LABELS: Readonly<Record<UiGrimoireChapter['rank'], string>> = {
  plain: 'Rank 1',
  illuminated: 'Rank 2',
  gilded: 'Rank 3',
};

const PAGE_STATE_LABEL: Readonly<Record<UiGrimoirePageStatus, string>> = {
  read: 'read',
  half: 'half',
  faded: 'faded',
  sealed: 'sealed',
  missing: 'missing',
};

function missingSummary(trail: UiGrimoirePocketTrail): string {
  const missing = trail.pages.filter((p) => p.status === 'missing').map((p) => `page ${p.number}`);
  const halves = trail.pages.filter((p) => p.status === 'half').map((p) => `half of page ${p.number}`);
  const faded = trail.pages.filter((p) => p.status === 'faded').map((p) => `faded page ${p.number}`);
  const sealed = trail.pages.filter((p) => p.status === 'sealed').map((p) => `sealed page ${p.number}`);
  const parts = [...halves, ...missing, ...faded, ...sealed];
  if (parts.length === 0) return 'All pages ready — bring them to a Bookbinder\u2019s Bench.';
  return `Still needed: ${parts.join(', ')}.`;
}

/** Mini page-pip row rendered inside each grouped pocket trail row (`03`/`04`/`05`). */
function pagePipStrip(pages: readonly UiGrimoirePageEntry[]): UiElement {
  return new UiElement({
    kind: 'grimoire-pips',
    style: { width: 'grow', height: uiFixed(9), shrink: 0 },
    paint(element, { context }) {
      const r = element.rect;
      const ground = uiElementGround(element) ?? UI_GROUNDS.paper;
      const pipW = 6, pipH = 8, gap = 2;
      let x = r.x;
      for (const page of pages) {
        if (x + pipW > r.x + r.width) break;
        const fill = page.status === 'read'
          ? UI_STATUS_TONES.ready.light
          : page.status === 'half' || page.status === 'faded' || page.status === 'sealed'
            ? UI_STATUS_TONES.needs.light
            : ground.face;
        const edge = page.status === 'read'
          ? UI_STATUS_TONES.ready.deep
          : page.status === 'half' || page.status === 'faded' || page.status === 'sealed'
            ? UI_STATUS_TONES.needs.deep
            : ground.line;
        context.fillStyle = fill;
        context.fillRect(x, r.y, pipW, pipH);
        context.strokeStyle = edge;
        context.lineWidth = 1;
        context.strokeRect(x + 0.5, r.y + 0.5, pipW - 1, pipH - 1);
        if (page.status === 'read') {
          context.fillStyle = edge;
          context.fillRect(x + 1, r.y + 2, pipW - 2, 1);
          context.fillRect(x + 1, r.y + 4, pipW - 3, 1);
        } else if (page.status === 'sealed') {
          context.fillStyle = edge;
          context.fillRect(x + 2, r.y + 3, 2, 2);
        } else if (page.status === 'half') {
          context.fillStyle = edge;
          context.fillRect(x + 1, r.y + 1, 2, 3);
        }
        x += pipW + gap;
      }
    },
  });
}

function emptyChapterSlot(
  slotIndex: number,
  putLabel: string | null,
  onPut?: (slotIndex: number) => void,
): UiElement {
  const clickable = putLabel !== null && onPut !== undefined;
  return new UiElement({
    id: `grimoire.chapter.empty.${slotIndex}`,
    kind: 'grimoire-empty-slot',
    focusable: clickable,
    pointerMode: clickable ? 'capture' : 'passthrough',
    style: { width: 'grow', height: uiFixed(26), shrink: 0 },
    onPointer(event) {
      if (clickable && event.type === 'down' && event.button === 0) {
        onPut(slotIndex);
        return true;
      }
      return false;
    },
    paint(element, { context, art, hovered, focused }) {
      if (!art) return;
      const r = element.rect;
      const ground = uiElementGround(element) ?? UI_GROUNDS.paper;
      if (clickable && (hovered || focused)) paintUiRowWash(context, r, { selected: false, hovered, focused }, ground);
      context.save();
      context.strokeStyle = clickable ? ground.accent : ground.line;
      context.setLineDash([3, 2]);
      context.strokeRect(r.x + 0.5, r.y + 0.5, r.width - 1, r.height - 1);
      context.restore();
      const label = fitPixelText(putLabel ?? 'Empty place', Math.max(24, r.width - 16), 1, 'body');
      drawPixelText(context, art.pixel, label, r.x + 8, r.y + Math.floor((r.height - 7) / 2), { color: clickable ? ground.text : ground.muted });
    },
  });
}

export function uiGrimoireWindow(options: UiGrimoireWindowOptions): UiGrimoireWindowElement {
  let model = options.model;
  let touch = false;
  let viewport = { width: 480, height: 270 };
  let phoneView: 'index' | 'detail' = model.phoneView ?? 'index';
  const artwork = options.artwork;
  const iconAnimation = options.iconAnimation;

  const slotArt = uiSlotArt({ artwork, iconAnimation });
  const icon = (item: ItemStack | null, size = 24, badge?: string, selected = false): UiElement => uiSlot({
    stack: item,
    art: slotArt,
    layout: { width: uiFixed(size), height: uiFixed(size) },
    ...(selected ? { state: { selected: true } } : {}),
    ...(badge === undefined ? {} : { hotkey: badge }),
  });

  const buildChapterDetail = (chapter: UiGrimoireChapter, compact: boolean): UiElement => {
    const header = uiFlex({ direction: 'row', gap: 6, align: 'center', width: 'grow' }, [
      icon(chapter.chapterItem, 26),
      uiFlex({ direction: 'column', gap: 2, width: 'grow', minWidth: uiFixed(0) }, [
        uiText(chapter.spellName, { role: 'header', overflow: 'ellipsis', layout: { width: 'grow' } }),
        uiText(`${chapter.road}, ${chapter.rank}${chapter.boundByYou ? ' · Bound by you' : ''}`, { role: 'caption', overflow: 'ellipsis', layout: { width: 'grow' } }),
      ]),
      uiText(RANK_LABELS[chapter.rank], { role: 'caption' }),
    ]);

    // Framed spell overview card (per-spell painted action scenes in mock-up 03 are illustration-only).
    const previewCard = uiCard({
      kind: 'sunk',
      layout: { width: 'grow' },
      children: [
        uiText(chapter.description, { role: 'body', wrap: true, layout: { width: 'grow' } }),
      ],
    });

    const statsCard = uiCard({
      kind: 'sunk',
      layout: { width: 'grow', gap: 2 },
      children: [
        uiFact({ name: 'Mana', value: String(chapter.mana) }),
        uiFact({ name: 'Ready again', value: `${Math.round(chapter.cooldownSeconds)}s` }),
        uiFact({ name: 'How far', value: chapter.rangeTiles > 0 ? `${chapter.rangeTiles} tiles` : 'Self' }),
        uiFact({ name: 'Magic level', value: String(chapter.minLevel) }),
      ],
    });

    const actions = uiFlex({ direction: 'row', gap: 4, width: 'grow', justify: 'space_between', wrap: compact }, [
      uiButton({
        id: 'grimoire.chapter.take',
        label: 'Take out',
        size: 'sm',
        tone: 'neutral',
        disabled: !model.resting,
        onPress: () => options.onTakeChapter?.(chapter.slotIndex),
      }),
      ...(!compact ? [uiButton({
        id: 'grimoire.chapter.pages',
        label: 'Show pages',
        size: 'sm',
        tone: 'neutral',
        onPress: () => options.onShowChapterPages?.(chapter.trailSlug),
      })] : []),
      uiButton({
        id: 'grimoire.chapter.bar',
        label: chapter.onSpellBar ? 'On bar' : 'To spell bar',
        size: 'sm',
        tone: 'success',
        disabled: chapter.onSpellBar || !chapter.boundByYou,
        onPress: () => options.onSendToSpellBar?.(chapter.spellSlug),
      }),
    ]);

    return uiFlex({ direction: 'column', gap: 6, width: 'grow', height: 'grow' }, [
      header,
      previewCard,
      statsCard,
      uiFlex({ width: 'grow', height: 'grow' }, []),
      actions,
    ]);
  };

  const buildTrailDetail = (trail: UiGrimoirePocketTrail, selectedPageNumber: number, compact: boolean): UiElement => {
    const page = trail.pages.find((p) => p.number === selectedPageNumber) ?? trail.pages[0]!;
    const header = uiFlex({ direction: 'row', gap: 6, align: 'center', width: 'grow' }, [
      icon(trail.iconItem, 26),
      uiFlex({ direction: 'column', gap: 2, width: 'grow', minWidth: uiFixed(0) }, [
        uiText(trail.spellName, { role: 'header', overflow: 'ellipsis', layout: { width: 'grow' } }),
        uiText(`${trail.road} · Loose pages, not bound yet`, { role: 'caption', overflow: 'ellipsis', layout: { width: 'grow' } }),
      ]),
      uiText(`${trail.foundCount} of ${trail.totalPages}`, { role: 'caption' }),
    ]);

    const readingText = page.status === 'read' && page.hint !== null
      ? `“${page.hint}”`
      : page.clue ?? (page.status === 'missing'
        ? `Page ${page.number} has not been found yet.`
        : `Page ${page.number} is ${PAGE_STATE_LABEL[page.status]}.`);

    const readingCard = uiCard({
      kind: 'sunk',
      title: `Page ${page.number}`,
      right: `${page.number} of ${trail.totalPages}`,
      layout: { width: 'grow', minHeight: uiFixed(56) },
      children: [
        uiText(readingText, { role: 'body', wrap: true, layout: { width: 'grow' } }),
      ],
    });

    const pageStrip = uiFlex({ direction: 'row', gap: 4, wrap: true, width: 'grow' }, trail.pages.map((entry) => {
      const active = entry.number === page.number;
      return new UiElement({
        id: `grimoire.trail.page.${entry.number}`,
        kind: 'grimoire-page-tile',
        focusable: true,
        pointerMode: 'capture',
        style: { direction: 'column', align: 'center', gap: 2, width: uiFixed(28), shrink: 0 },
        onPointer(event) {
          if (event.type === 'down' && event.button === 0) {
            options.onSelectTrail?.(trail.trailSlug, entry.number);
            return true;
          }
          return false;
        },
        children: [
          icon(entry.item, 24, String(entry.number), active),
          uiText(PAGE_STATE_LABEL[entry.status], { role: 'caption' }),
        ],
      });
    }));

    const summaryCard = uiCard({
      kind: 'sunk',
      layout: { width: 'grow' },
      children: [
        uiText(missingSummary(trail), { role: 'caption', wrap: true, layout: { width: 'grow' } }),
      ],
    });

    const actions = uiFlex({ direction: 'row', gap: 4, width: 'grow', justify: 'space_between', wrap: compact }, [
      uiButton({
        id: 'grimoire.trail.take',
        label: compact ? 'Take them' : 'Take pages',
        size: 'sm',
        tone: 'neutral',
        disabled: trail.carriedCount === 0,
        onPress: () => options.onTakeTrailPages?.(trail.trailSlug),
      }),
      uiButton({
        id: 'grimoire.trail.follow',
        label: trail.following ? 'Following' : 'Follow trail',
        size: 'sm',
        tone: trail.following ? 'info' : 'success',
        onPress: () => options.onFollowTrail?.(trail.trailSlug),
      }),
    ]);

    return uiFlex({ direction: 'column', gap: 4, width: 'grow', height: 'grow' }, [
      header,
      readingCard,
      pageStrip,
      summaryCard,
      uiFlex({ width: 'grow', height: 'grow' }, []),
      actions,
    ]);
  };

  const buildIndexLeaf = (compact: boolean): UiElement => {
    const chapterCards: UiElement[] = [];
    const putLabel = model.resting && model.puttableChapterName ? `Put in: ${model.puttableChapterName}` : null;
    for (let i = 0; i < model.chapterCapacity; i += 1) {
      const ch = model.chapters.find((entry) => entry.slotIndex === i);
      if (ch === undefined) {
        chapterCards.push(emptyChapterSlot(i, putLabel, options.onPutChapter));
        continue;
      }
      const selected = model.selection?.kind === 'chapter' && model.selection.index === i;
      const card = new UiElement({
        id: `grimoire.chapter.${i}`,
        kind: 'grimoire-chapter-row',
        focusable: true,
        pointerMode: 'capture',
        style: { direction: 'row', gap: 4, align: 'center', padding: 4, width: 'grow', shrink: 0 },
        onPointer(event) {
          if (event.type === 'down' && event.button === 0) {
            if (compact) phoneView = 'detail';
            options.onSelectChapter?.(i);
            return true;
          }
          return false;
        },
        paint(element, { context, hovered, focused }) {
          const r = element.rect;
          const ground = uiElementGround(element) ?? UI_GROUNDS.paper;
          paintUiRowWash(context, r, { selected, hovered, focused }, ground);
          context.strokeStyle = selected ? ground.accent : ground.line;
          context.lineWidth = 1;
          context.strokeRect(r.x + 0.5, r.y + 0.5, r.width - 1, r.height - 1);
        },
        children: [
          icon(ch.chapterItem, 22),
          uiFlex({ direction: 'column', gap: 2, width: 'grow', minWidth: uiFixed(0) }, [
            uiText(ch.spellName, { role: 'body', overflow: 'ellipsis', layout: { width: 'grow' } }),
            uiText(`${ch.road}, ${ch.rank}`, { role: 'caption', overflow: 'ellipsis', layout: { width: 'grow' } }),
          ]),
        ],
      });
      chapterCards.push(card);
    }

    // Grouped pocket rows: all loose pages of one spell appear as ONE place with a count.
    const pocketRows: UiElement[] = model.pocketTrails.length === 0
      ? [uiText('No loose pages in the pocket.', { role: 'caption' })]
      : model.pocketTrails.map((trail) => {
        const selected = model.selection?.kind === 'trail' && model.selection.trailSlug === trail.trailSlug;
        return new UiElement({
          id: `grimoire.pocket.${trail.trailSlug}`,
          kind: 'grimoire-pocket-row',
          focusable: true,
          pointerMode: 'capture',
          style: { direction: 'row', gap: 4, align: 'center', padding: 4, width: 'grow', shrink: 0 },
          onPointer(event) {
            if (event.type === 'down' && event.button === 0) {
              if (compact) phoneView = 'detail';
              const firstRead = trail.pages.find((p) => p.status === 'read')?.number ?? 1;
              options.onSelectTrail?.(trail.trailSlug, firstRead);
              return true;
            }
            return false;
          },
          paint(element, { context, hovered, focused }) {
            const r = element.rect;
            const ground = uiElementGround(element) ?? UI_GROUNDS.paper;
            paintUiRowWash(context, r, { selected, hovered, focused }, ground);
            context.strokeStyle = selected ? ground.accent : ground.line;
            context.lineWidth = 1;
            context.strokeRect(r.x + 0.5, r.y + 0.5, r.width - 1, r.height - 1);
          },
          children: [
            icon(trail.iconItem, 24),
            uiFlex({ direction: 'column', gap: 2, width: 'grow', minWidth: uiFixed(0) }, [
              uiFlex({ direction: 'row', justify: 'space_between', width: 'grow' }, [
                uiText(trail.spellName, { role: 'body', overflow: 'ellipsis', layout: { width: 'grow' } }),
                uiText(`${trail.foundCount} of ${trail.totalPages}`, { role: 'caption' }),
              ]),
              pagePipStrip(trail.pages),
            ]),
          ],
        });
      });

    const restNotice = uiCard({
      kind: 'sunk',
      layout: { width: 'grow' },
      children: [
        uiText(model.resting ? 'Resting: chapters can change' : 'On the road: chapters stay as they are', {
          role: 'caption',
          wrap: true,
          layout: { width: 'grow' },
        }),
      ],
    });

    const putPagesCount = model.puttablePagesCount ?? 0;
    const putPagesRow = putPagesCount > 0 && options.onPutLoosePages !== undefined
      ? [uiButton({
        id: 'grimoire.pocket.put',
        label: `Put pages in (+${putPagesCount})`,
        size: 'sm',
        tone: 'neutral',
        onPress: () => options.onPutLoosePages?.(),
      })]
      : [];

    return uiScrollArea({ width: 'grow', height: 'grow', gap: 4 }, [
      uiHeading('Chapters', { right: `${model.chapters.length} of ${model.chapterCapacity}` }),
      uiFlex({ direction: 'column', gap: 4, width: 'grow' }, chapterCards),
      uiSeparator(),
      uiHeading('Pages in pocket', { right: `${model.pocketUsed} of ${model.pocketCapacity}` }),
      uiFlex({ direction: 'column', gap: 4, width: 'grow' }, pocketRows),
      ...putPagesRow,
      restNotice,
    ]);
  };

  const resolveLeftLeaf = (compact: boolean): UiElement => {
    const sel = model.selection;
    if (sel?.kind === 'chapter') {
      const ch = model.chapters.find((entry) => entry.slotIndex === sel.index);
      if (ch !== undefined) return buildChapterDetail(ch, compact);
    }
    if (sel?.kind === 'trail') {
      const trail = model.pocketTrails.find((t) => t.trailSlug === sel.trailSlug);
      if (trail !== undefined) return buildTrailDetail(trail, sel.pageNumber, compact);
    }
    if (model.chapters[0] !== undefined) return buildChapterDetail(model.chapters[0]!, compact);
    if (model.pocketTrails[0] !== undefined) {
      const first = model.pocketTrails[0]!;
      return buildTrailDetail(first, first.pages.find((p) => p.status === 'read')?.number ?? 1, compact);
    }
    return uiFlex({ direction: 'column', gap: 6, width: 'grow', height: 'grow', justify: 'center', align: 'center' }, [
      uiText('This grimoire is empty.', { role: 'header' }),
      uiText('Find spell pages in the world and bind them into chapters at a Bookbinder\u2019s Bench.', {
        role: 'body',
        wrap: true,
        align: 'center',
        layout: { width: 'grow' },
      }),
    ]);
  };

  const root = new UiElement({
    id: model.id,
    kind: 'grimoire-window',
    label: model.bookName,
    style: { display: 'stack' },
  });

  const rebuild = () => {
    for (const child of [...root.children]) child.dispose();
    const compact = touch || viewport.width < 430;
    if (compact) {
      const w = Math.min(260, Math.max(200, viewport.width - 16));
      const h = Math.min(340, Math.max(220, viewport.height - 16));
      const sel = model.selection;
      const inDetail = phoneView === 'detail' && sel !== null;
      const titleText = inDetail && sel.kind === 'chapter'
        ? model.chapters.find((entry) => entry.slotIndex === sel.index)?.spellName ?? model.bookName
        : inDetail && sel.kind === 'trail'
          ? model.pocketTrails.find((t) => t.trailSlug === sel.trailSlug)?.spellName ?? model.bookName
          : model.bookName;
      const topBar = uiFlex({ direction: 'row', gap: 4, align: 'center', justify: 'space_between', width: 'grow' }, [
        ...(inDetail ? [uiButton({
          id: 'grimoire.phone.back',
          label: 'Back',
          size: 'sm',
          onPress: () => { phoneView = 'index'; options.onPhoneBack?.(); rebuild(); },
        })] : []),
        uiText(titleText, { role: 'header', overflow: 'ellipsis', layout: { width: 'grow' } }),
        ...(options.onClose ? [uiButton({ id: 'grimoire.close', label: 'X', size: 'sm', onPress: options.onClose })] : []),
      ]);
      const frame = uiFrame({
        id: `${model.id}.phone`,
        style: 'parchment',
        padding: 8,
        layout: { direction: 'column', gap: 6, width: uiFixed(w), height: uiFixed(h) },
        children: [
          topBar,
          uiSeparator(),
          inDetail ? resolveLeftLeaf(true) : buildIndexLeaf(true),
        ],
      });
      root.append(frame);
      root.setStyle({ width: uiFixed(w), height: uiFixed(h) });
      return;
    }

    const leafW = Math.min(210, Math.max(168, Math.floor((viewport.width - 96) / 2)));
    const leafH = Math.min(238, Math.max(180, viewport.height - 64));
    const bookW = leafW * 2 + 24 + 32;
    const bookH = leafH + 32;

    const titleBadge = new UiElement({
      kind: 'grimoire-title-ribbon',
      style: {
        position: 'absolute',
        inset: { left: uiFixed(Math.floor((bookW - 128) / 2)), top: uiFixed(2) },
        width: uiFixed(128),
        height: uiFixed(18),
      },
      paint(element, { context, art }) {
        if (!art) return;
        const r = element.rect;
        paintUiSkin(context, art.skin.kit, 'card.plank.oak', r);
        const text = fitPixelText(model.bookName, r.width - 12, 1, 'bold');
        const tw = measurePixelText(text, 1, 'bold');
        drawPixelText(context, art.pixel, text, r.x + Math.max(4, Math.floor((r.width - tw) / 2)), r.y + 5, { font: 'bold', color: UI_GROUNDS.oak.text });
      },
    });

    const close = options.onClose ? uiBookTabClose({ label: 'Close grimoire', onPress: options.onClose }) : null;
    close?.setStyle({ position: 'absolute', inset: { right: uiFixed(20), top: uiFixed(0) } });

    const leftLeaf = uiFlex({ direction: 'column', gap: 4, width: uiFixed(leafW), height: uiFixed(leafH), shrink: 0 }, [resolveLeftLeaf(false)]);
    const rightLeaf = uiFlex({ direction: 'column', gap: 4, width: uiFixed(leafW), height: uiFixed(leafH), shrink: 0 }, [buildIndexLeaf(false)]);
    const book = uiFrame({
      id: `${model.id}.book`,
      style: 'book',
      padding: 16,
      layout: { direction: 'row', gap: 24, width: uiFixed(bookW), height: uiFixed(bookH) },
      children: [leftLeaf, rightLeaf],
    });
    const shell = uiFlex({ direction: 'column', padding: { top: 16 }, width: uiFixed(bookW), height: uiFixed(bookH + 16) }, [book]);
    root.append(shell);
    if (close !== null) root.append(close);
    root.append(titleBadge);
    root.setStyle({ display: 'flex', direction: 'column', width: uiFixed(bookW), height: uiFixed(bookH + 16) });
  };

  rebuild();

  return Object.assign(root, {
    updateGrimoire(next: UiGrimoireWindowModel) {
      model = next;
      if (next.phoneView !== undefined) phoneView = next.phoneView;
      rebuild();
    },
    arrangeGrimoire(width: number, height: number, isTouch: boolean) {
      const changed = touch !== isTouch || viewport.width !== width || viewport.height !== height;
      touch = isTouch;
      viewport = { width, height };
      if (changed) rebuild();
    },
  });
}
