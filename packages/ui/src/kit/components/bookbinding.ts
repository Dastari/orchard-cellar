import type { ItemStack } from '@orchard/sim';
import type { LoadedAsset } from '../../assets.js';
import { drawPixelText, fitPixelText, measurePixelText } from '../../pixel-ui.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import { UI_GROUNDS, UI_STATUS_TONES, type UiStatusState } from '../skin/grounds.js';
import { uiElementGround } from './art.js';
import { uiButton } from './button.js';
import { uiList } from './collections.js';
import { paintUiItemPicture, uiSlot } from './inventory.js';
import { uiFlex, uiScrollArea } from './layout.js';
import { paintUiKitIcon, paintUiRowWash, paintUiStrip, uiCard, uiFact, uiHeading, uiSunkFace } from './parts.js';
import { uiCountOf } from './machine/stations.js';
import { uiScrollFade } from './scroll-fade.js';
import { uiSlotArt } from './slot-art.js';
import { uiText } from './text.js';
import { uiWindow, type UiWindowElement } from './window.js';

/** Plain data for one page slot inside the Bookbinder's Bench binding window. */
export interface UiBookbindingPage {
  readonly number: number;
  readonly itemKind: string;
  readonly status: 'missing' | 'half_only' | 'torn_ready' | 'faded' | 'sealed' | 'ready';
  /** Margin hint shown when readable (or shadow hint for a missing page); seal clue when sealed. */
  readonly hint: string;
  readonly canMend: boolean;
  readonly mendLabel?: string;
}

/** Plain data for one spell trail shown in the Bookbinder's Bench binding window. */
export interface UiBookbindingTrail {
  readonly slug: string;
  readonly spellName: string;
  readonly road: string;
  readonly chapter: ItemStack;
  readonly chapterName: string;
  readonly pageCount: number;
  readonly foundCount: number;
  readonly readyCount: number;
  readonly bound: boolean;
  readonly needsMoreSelfFound: number;
  readonly bindSeconds: number;
  readonly pages: readonly UiBookbindingPage[];
  readonly materials: readonly { readonly itemKind: string; readonly name: string; readonly needed: number; readonly carried: number }[];
  readonly canBind: boolean;
}

/** Active mending or binding job currently running on this bench. */
export interface UiBookbindingJob {
  readonly kind: 'mend' | 'bind';
  readonly label: string;
  readonly outputItemKind: string;
  /** 0..1 progress. */
  readonly progress: number;
  readonly remainingSeconds: number;
  readonly ready: boolean;
}

export interface UiBookbindingModel {
  readonly id: string;
  readonly title: string;
  readonly trails: readonly UiBookbindingTrail[];
  readonly selected: string | null;
  readonly job: UiBookbindingJob | null;
  readonly pending?: boolean;
}

export interface UiBookbindingOptions {
  readonly model: UiBookbindingModel;
  readonly artwork?: Readonly<Record<string, LoadedAsset>>;
  readonly iconAnimation?: (item: ItemStack) => string;
  readonly onSelect: (trailSlug: string) => void;
  readonly onMend: (trailSlug: string, pageNumber: number) => void;
  readonly onBind: (trailSlug: string) => void;
  readonly onCollect: () => void;
  readonly onCancel: () => void;
  readonly onShowGoods?: () => void;
  readonly onClose?: () => void;
}

export interface UiBookbindingElement extends UiWindowElement {
  updateBookbinding(model: UiBookbindingModel): void;
  arrangeBookbinding(width: number, height: number, touch: boolean): void;
}

const LIST = 136, DETAIL = 184, GAP = 6, FRAME_WIDTH = 34, FRAME_HEIGHT = 48, BODY = 236;
const ROW = 17, TOUCH_ROW = 21;

const STATUS_WORDS: Readonly<Record<UiBookbindingPage['status'], string>> = {
  missing: 'Missing',
  half_only: 'One half',
  torn_ready: 'Torn (ready to mend)',
  faded: 'Faded (needs ink)',
  sealed: 'Sealed',
  ready: 'Ready',
};

function formatSpan(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.ceil(s / 60);
  return m === 1 ? '1 min' : `${m} min`;
}

function trailStatus(model: UiBookbindingModel, trail: UiBookbindingTrail | null): { readonly state: UiStatusState; readonly text: string } {
  if (model.job !== null) {
    return model.job.ready
      ? { state: 'ready', text: `${model.job.label} is ready` }
      : { state: 'working', text: `${model.job.label} (${formatSpan(model.job.remainingSeconds)} left)` };
  }
  if (trail === null) return { state: 'needs', text: 'Find spell pages to bind a chapter' };
  if (trail.needsMoreSelfFound > 0) {
    return { state: 'locked', text: `Find ${trail.needsMoreSelfFound} more page${trail.needsMoreSelfFound === 1 ? '' : 's'} yourself` };
  }
  if (trail.readyCount < trail.pageCount) {
    return { state: 'needs', text: `${trail.readyCount} of ${trail.pageCount} pages ready` };
  }
  const short = trail.materials.find((m) => m.carried < m.needed);
  if (short !== undefined) return { state: 'needs', text: `Missing ${uiCountOf(short.needed - short.carried, short.name)}` };
  return { state: 'ready', text: `Ready to bind (${formatSpan(trail.bindSeconds)})` };
}

/** Plain UI-kit mending and binding view for the Bookbinder's Bench (reuses existing kit frames, slots, and controls
 * until the custom binding-press artwork from 07/08/09-binding-*.png is drawn). */
export function uiBookbinding(options: UiBookbindingOptions): UiBookbindingElement {
  let model = options.model, listKey = '', detailKey = '';
  let room = { width: LIST + DETAIL + GAP + FRAME_WIDTH, height: BODY + FRAME_HEIGHT, touch: false }, wide = true;
  const items = uiSlotArt({ artwork: options.artwork, iconAnimation: options.iconAnimation });
  const chosen = () => model.trails.find((trail) => trail.slug === model.selected) ?? model.trails[0] ?? null;

  const trailRow = (trail: UiBookbindingTrail): UiElement => new UiElement({
    kind: 'bookbinding-trail-row',
    label: `${trail.spellName}, ${trail.readyCount} of ${trail.pageCount} pages`,
    style: { width: 'grow', height: 'grow' },
    paint(element, { context, art, hovered }) {
      if (!art || art.missingArt) return;
      const r = element.rect, ground = uiElementGround(element) ?? UI_GROUNDS.smoked, selected = trail.slug === chosen()?.slug;
      paintUiRowWash(context, r, { selected, hovered }, ground);
      const middle = r.y + Math.floor(r.height / 2), end = r.x + r.width - 3;
      paintUiItemPicture(context, items, trail.chapter.itemKind, r.x + 3, middle - 8, 16, trail.canBind || selected ? {} : { dim: 0.6 });
      const tally = `${trail.readyCount}/${trail.pageCount}`, tallyWidth = measurePixelText(tally);
      drawPixelText(context, art.pixel, tally, end - tallyWidth, middle - 3, { color: trail.canBind ? ground.good : ground.muted });
      drawPixelText(context, art.pixel, fitPixelText(trail.spellName, Math.max(0, end - tallyWidth - 6 - (r.x + 22)), 1, selected ? 'bold' : 'body'),
        r.x + 22, middle - 3, { font: selected ? 'bold' : 'body', color: selected || trail.canBind ? ground.text : ground.muted });
    },
  });

  let list: UiElement;
  const rowsHeight = () => uiFixed(room.touch ? TOUCH_ROW : ROW);
  const makeList = (scroll: number) => uiList<UiBookbindingTrail>({
    id: `${model.id}.trails`,
    label: 'Spell trails',
    items: model.trails,
    key: (trail) => trail.slug,
    rowHeight: rowsHeight(),
    rowPadding: 0,
    selectionChrome: false,
    selected: chosen() ? [chosen()!.slug] : [],
    initialActive: Math.max(0, model.trails.findIndex((trail) => trail.slug === chosen()?.slug)),
    initialScrollY: scroll,
    render: trailRow,
    onSelect: (_ids, trail) => choose(trail.slug),
  });

  const listHost = uiScrollFade({ area: () => list, face: uiSunkFace(UI_GROUNDS.smoked) }, []);
  const emptyList = uiText('No spell pages found yet.', { wrap: true, align: 'center', layout: { alignSelf: 'stretch' } });
  const listSide = uiCard({ kind: 'sunk', layout: { padding: { left: 2, right: 2, top: 2, bottom: 2 }, gap: 0, shrink: 0 }, children: [listHost] });

  const needRow = (part: UiBookbindingTrail['materials'][number]): UiElement => new UiElement({
    kind: 'bookbinding-need',
    label: `${uiCountOf(part.needed, part.name)}, you have ${part.carried}`,
    style: { height: uiFixed(17), alignSelf: 'stretch', shrink: 0 },
    paint(element, { context, art }) {
      if (!art || art.missingArt) return;
      const r = element.rect, ground = uiElementGround(element) ?? UI_GROUNDS.smoked, enough = part.carried >= part.needed;
      paintUiItemPicture(context, items, part.itemKind, r.x, r.y, 16, enough ? {} : { dim: 0.6 });
      const have = `have ${part.carried}`, width = measurePixelText(have), end = r.x + r.width;
      paintUiKitIcon(context, art, enough ? 'check' : 'warn', end - 10, r.y + 3, enough ? ground.good : ground.warn);
      drawPixelText(context, art.pixel, have, end - 13 - width, r.y + 5, { color: enough ? ground.muted : ground.warn });
      drawPixelText(context, art.pixel, fitPixelText(uiCountOf(part.needed, part.name), Math.max(0, end - 17 - width - r.x - 19), 1, 'body'),
        r.x + 19, r.y + 5, { color: ground.text });
    },
  });

  const about = uiScrollArea({ id: `${model.id}.detail`, label: 'Selected trail', gap: 4, padding: { right: 8 }, width: 'grow', grow: 1 });
  const status = new UiElement({
    kind: 'bookbinding-status',
    style: { height: uiFixed(18), alignSelf: 'stretch', shrink: 0 },
    paint(element, { context, art }) {
      if (!art || art.missingArt) return;
      const r = element.rect, { state, text } = trailStatus(model, chosen());
      paintUiStrip(context, art, r, state, true);
      drawPixelText(context, art.pixel, fitPixelText(text, r.width - 26, 1, 'bold'), r.x + 21, r.y + 6, {
        font: 'bold', color: UI_STATUS_TONES[state].bright,
      });
    },
  });

  const compact: UiStyle = { padding: 0, minWidth: uiFixed(0), shrink: 0 };
  const goodsButton = uiButton({
    id: `${model.id}.goods`, label: 'Goods', size: 'sm', tone: 'neutral', layout: compact,
    onPress: () => options.onShowGoods?.(),
  });
  const bindButton = uiButton({
    id: `${model.id}.bind`, label: 'Bind chapter', icon: 'tools', size: 'sm', tone: 'success', layout: compact,
    onPress: () => { const trail = chosen(); if (trail && trail.canBind && !model.job && !model.pending) options.onBind(trail.slug); },
  });
  const collectButton = uiButton({
    id: `${model.id}.collect`, label: 'Collect', icon: 'collect', size: 'sm', tone: 'success', layout: compact,
    onPress: () => { if (model.job?.ready && !model.pending) options.onCollect(); },
  });
  const cancelButton = uiButton({
    id: `${model.id}.cancel`, label: 'Stop, lose nothing', size: 'sm', tone: 'primary', layout: compact,
    onPress: () => { if (model.job && !model.pending) options.onCancel(); },
  });
  const controls = uiFlex({ direction: 'row', gap: 4, justify: 'end', align: 'center', alignSelf: 'stretch', shrink: 0 }, [
    goodsButton, cancelButton, collectButton, bindButton,
  ]);
  const aboutHost = uiScrollFade({ area: () => about, face: UI_GROUNDS.smoked.face }, [about]);
  const right = uiFlex({ direction: 'column', gap: 4, shrink: 0 }, [aboutHost, status, controls]);
  const columns = uiFlex({ direction: 'row', gap: GAP, shrink: 0 }, [listSide, right]);

  const quiet = (value: string, tone: 'muted' | 'good' | 'accent' = 'muted'): UiElement => {
    const text = uiText(value, { wrap: true, layout: { alignSelf: 'stretch' } });
    text.setProps({ ink: UI_GROUNDS.smoked[tone] });
    return text;
  };

  const pageCard = (trail: UiBookbindingTrail, page: UiBookbindingPage): UiElement => {
    const mend = page.canMend && model.job === null
      ? [uiButton({
        id: `${model.id}.mend.${trail.slug}.${page.number}`,
        label: page.mendLabel ?? 'Mend',
        size: 'sm',
        tone: 'primary',
        layout: compact,
        onPress: () => { if (!model.pending) options.onMend(trail.slug, page.number); },
      })]
      : [];
    return uiFlex({ direction: 'column', gap: 2, alignSelf: 'stretch', shrink: 0 }, [
      uiFlex({ direction: 'row', gap: 4, align: 'center', alignSelf: 'stretch', shrink: 0 }, [
        uiText(`Page ${page.number} · ${STATUS_WORDS[page.status]}`, {
          role: 'label',
          layout: { grow: 1, shrink: 1 },
        }),
        ...mend,
      ]),
      quiet(page.hint, page.status === 'ready' ? 'good' : 'muted'),
    ]);
  };

  const detailChildren = (): UiElement[] => {
    if (model.job !== null) {
      const pic = uiSlot({ label: model.job.label, stack: { itemKind: model.job.outputItemKind, quantity: 1 }, artwork: options.artwork, iconAnimation: options.iconAnimation });
      pic.focusable = false; pic.pointerMode = 'passthrough';
      return [
        uiFlex({ direction: 'row', gap: 6, align: 'center', alignSelf: 'stretch', shrink: 0 }, [
          pic,
          uiFlex({ direction: 'column', gap: 2, grow: 1, shrink: 1 }, [
            uiText(model.job.label, { role: 'header', wrap: true, layout: { alignSelf: 'stretch' } }),
            quiet(model.job.ready ? 'Ready to collect.' : `${Math.round(model.job.progress * 100)}% complete · ${formatSpan(model.job.remainingSeconds)} remaining`),
          ]),
        ]),
        uiFact({ name: 'Progress', value: `${Math.round(model.job.progress * 100)}%`, tone: model.job.ready ? 'good' : 'text' }),
        quiet('The bench works while you are away. Stopping returns every page and material.'),
      ];
    }
    const trail = chosen();
    if (trail === null) {
      return [quiet('Find spell pages in the world, then bring them here to mend and bind into a chapter.')];
    }
    const pic = uiSlot({ label: trail.chapterName, stack: trail.chapter, artwork: options.artwork, iconAnimation: options.iconAnimation });
    pic.focusable = false; pic.pointerMode = 'passthrough';
    return [
      uiFlex({ direction: 'row', gap: 6, align: 'center', alignSelf: 'stretch', shrink: 0 }, [
        pic,
        uiFlex({ direction: 'column', gap: 2, grow: 1, shrink: 1 }, [
          uiText(trail.spellName, { role: 'header', wrap: true, layout: { alignSelf: 'stretch' } }),
          quiet(`${trail.road} road · ${trail.foundCount} of ${trail.pageCount} found${trail.bound ? ' · bound' : ''}`),
        ]),
      ]),
      uiHeading('Pages', { icon: 'list' }),
      ...trail.pages.map((page) => pageCard(trail, page)),
      uiHeading('Binding materials', { icon: 'tools' }),
      ...trail.materials.map(needRow),
      uiFact({ name: 'Time', value: formatSpan(trail.bindSeconds) }),
    ];
  };

  const refresh = (force = false) => {
    const nextListKey = JSON.stringify([model.trails.map((t) => [t.slug, t.readyCount, t.canBind]), chosen()?.slug, room.touch]);
    if (force || nextListKey !== listKey) {
      listKey = nextListKey;
      const scroll = list?.scroll.y ?? 0;
      for (const child of [...listHost.children]) if (child !== emptyList) child.dispose();
      list = makeList(scroll);
      listHost.replaceChildren(model.trails.length ? [list] : [emptyList]);
    }
    const nextDetailKey = JSON.stringify([chosen(), model.job, model.pending]);
    if (force || nextDetailKey !== detailKey) {
      detailKey = nextDetailKey;
      const old = [...about.children];
      about.replaceChildren(detailChildren());
      for (const child of old) child.dispose();
    }
    const showGoods = options.onShowGoods !== undefined;
    goodsButton.setStyle({ visible: showGoods, display: showGoods ? 'stack' : 'none' });
    const hasJob = model.job !== null;
    bindButton.setStyle({ visible: !hasJob, display: !hasJob ? 'stack' : 'none' }).setDisabled(hasJob || !chosen()?.canBind || model.pending === true);
    collectButton.setStyle({ visible: hasJob, display: hasJob ? 'stack' : 'none' }).setDisabled(!model.job?.ready || model.pending === true);
    cancelButton.setStyle({ visible: hasJob, display: hasJob ? 'stack' : 'none' }).setDisabled(!hasJob || model.pending === true);
  };

  const choose = (slug: string) => {
    if (model.selected === slug) return;
    model = { ...model, selected: slug };
    options.onSelect(slug);
    refresh();
  };

  const arrange = () => {
    const innerWidth = Math.max(180, Math.min(LIST + DETAIL + GAP, room.width - FRAME_WIDTH));
    const innerHeight = Math.max(130, Math.min(BODY, room.height - FRAME_HEIGHT));
    const btnHeight = uiFixed(room.touch ? 22 : 16);
    goodsButton.setStyle({ height: btnHeight });
    bindButton.setStyle({ height: btnHeight });
    collectButton.setStyle({ height: btnHeight });
    cancelButton.setStyle({ height: btnHeight });
    wide = innerWidth >= LIST + DETAIL + GAP;
    columns.setStyle({ direction: wide ? 'row' : 'column', width: uiFixed(innerWidth), height: uiFixed(innerHeight) });
    if (wide) {
      listSide.setStyle({ width: uiFixed(LIST), height: uiFixed(innerHeight) });
      right.setStyle({ width: uiFixed(innerWidth - LIST - GAP), height: uiFixed(innerHeight) });
    } else {
      const top = Math.min(82, Math.floor(innerHeight * 0.36));
      listSide.setStyle({ width: uiFixed(innerWidth), height: uiFixed(top) });
      right.setStyle({ width: uiFixed(innerWidth), height: uiFixed(innerHeight - top - GAP) });
    }
  };

  list = makeList(0);
  const window = uiWindow({
    id: model.id,
    title: model.title,
    frame: 'workshop',
    ...(options.onClose === undefined ? {} : { onClose: options.onClose }),
    children: [columns],
  });

  arrange();
  refresh(true);

  return Object.assign(window, {
    updateBookbinding(next: UiBookbindingModel) {
      model = next;
      window.setWindowTitle(next.title);
      refresh();
    },
    arrangeBookbinding(width: number, height: number, touch: boolean) {
      if (room.width === width && room.height === height && room.touch === touch) return;
      room = { width, height, touch };
      arrange();
      refresh(true);
    },
  });
}
