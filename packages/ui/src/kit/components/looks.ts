import type { Direction } from '@orchard/sim';
import type { PlayerAppearanceSelection } from '@orchard/sim/appearance';
import type { CharacterScreenModel } from '../../character-screen.js';
import type { UiRect } from '../../geometry.js';
import { drawPixelText, fitPixelText } from '../../pixel-ui.js';
import { personLook, wornItemLook } from '../../wardrobe/index.js';
import { anyLooks, catalogueChoices, chosenLooksWord, isLooksColour, LOOKS_PART_WORDS, openLooksTabs, type LooksChoices, type LooksPart, type LooksTabId } from './looks/choices.js';
import type { LooksDraft } from './looks/draft.js';
import { LOOKS_HAIR, LooksFigures, looksPeople, paintLooksColour, paintLooksMirror, paintLooksTile, prefetchLooks } from './looks/figure.js';
import { looksHeading, showLooksPart, type LooksBoard, type LooksFigurePart, type LooksPicked, type LooksRoom, type LooksRules } from './looks/picker.js';
import { UiElement } from '../runtime/element.js';
import { UI_GROUNDS } from '../skin/grounds.js';
import { uiGameBook, type UiGameBookChapter, type UiGameBookPage } from './character-book.js';
import type { UiBookMark } from './book-window.js';
import { paintUiCheck, paintUiHeading, paintUiTab, paintUiTabLine } from './parts.js';
import { SkillStage, type SkillPart } from './skills/stage.js';

export interface UiLooksOptions {
  readonly model: Pick<CharacterScreenModel, 'playerId' | 'displayName' | 'appearanceCatalog' | 'equipment'>;
  readonly draft: LooksDraft; readonly page: UiGameBookPage;
  readonly onKey?: (key: string, repeat: boolean) => boolean;
  readonly onNavigate?: (chapter: UiGameBookChapter) => void; readonly onClose?: () => void;
  /** The player's own face on the tab of this page. */
  readonly face?: UiBookMark;
  /** Draws the person while the wardrobe's own art is not here yet. */
  readonly renderPortrait?: (context: CanvasRenderingContext2D, appearance: PlayerAppearanceSelection, facing: Direction, bounds: UiRect) => void;
  readonly random?: () => number;
}
export interface UiLooksElement extends UiElement {
  updateLooks(model: UiLooksOptions['model']): void; focusLooks(): void; setPage(page: UiGameBookPage): void;
  /** The draft has another look. */
  refreshLooks(): void;
}
/** Room around a tile, in design pixels. */
const ROOM = 4;
const PAPER = UI_GROUNDS.paper, TURNS: readonly Direction[] = ['down', 'right', 'up', 'left'];
/** Where the parts of this page are, in logical pixels: the approved drawing. On a spread the tabs and the choices are on the right leaf,
 * on a phone everything is on the one page. */
interface Plan {
  readonly mirror: UiRect; readonly scale: number; readonly turn: { readonly y: number; readonly w: number; readonly h: number };
  readonly tabs: UiRect; readonly choices: UiRect; readonly foot: { readonly y: number; readonly h: number; readonly x: readonly [number, number]; readonly w: number };
}
function planOf({ width: W, height: H, single }: UiGameBookPage): Plan {
  if (single) {
    // The person gets what the choices do not need: 250 of the 660 of a usual phone.
    const figure = Math.max(110, Math.min(250, H - 410)), half = Math.floor((W - 6) / 2);
    return { mirror: { x: 48, y: 0, width: W - 96, height: figure }, scale: scaleIn(W - 96, figure), turn: { y: Math.floor(figure / 2) - 21, w: 44, h: 42 },
      tabs: { x: 0, y: figure + 8, width: W, height: 30 }, choices: { x: 0, y: figure + 48, width: W, height: H - figure - 98 }, foot: { y: H - 42, h: 42, x: [0, half + 6], w: half } };
  }
  const foot = H - 20, side = Math.min(32, Math.floor(W * .16)), half = Math.floor((W - 2 * side - 6) / 2);
  return { mirror: { x: side, y: 0, width: W - 2 * side, height: foot - 6 }, scale: scaleIn(W - 2 * side, foot - 6), turn: { y: Math.floor(foot / 2) - 16, w: Math.max(18, side - 4), h: 30 },
    tabs: { x: 0, y: 0, width: W, height: 19 }, choices: { x: 0, y: 26, width: W, height: H - 26 }, foot: { y: foot, h: 20, x: [side, side + half + 6], w: half } };
}
/** As large as the mirror allows, hats and high hair included. */
const scaleIn = (width: number, height: number): number => Math.max(1, Math.min(7, Math.floor(height / 31), Math.floor(width / 26)));

/** Looks chapter of the player's book: the player in a mirror on the left leaf, and on the right one everything that can be chosen, in the
 * four tabs the camp has too. A choice is worn and sent at once. Nothing scrolls. */
export function uiLooks(options: UiLooksOptions): UiLooksElement {
  let { model, page } = options, plan = planOf(page), choices: LooksChoices = catalogueChoices(model.appearanceCatalog), catalogue = model.appearanceCatalog;
  let facing = 0, gear = false, tab: LooksTabId = 'hair', prefetched = '', first = true;
  const { draft } = options, figures = new LooksFigures();
  const leaf = () => new UiElement({ kind: 'looks-page', style: { display: 'stack', shrink: 0, width: 'grow', height: 'grow' } });
  const stages = [new SkillStage(leaf()), new SkillStage(leaf())] as const;
  const part = (key: string): UiElement | undefined => stages[0].element(key) ?? stages[1].element(key);
  const tabs = () => openLooksTabs(choices);
  const open = () => { const all = tabs(); return all.find(({ id }) => id === tab) ?? all[0]; };
  /** Figures first, colours below them. */
  const partsOf = (): readonly LooksPart[] => [...open()?.parts ?? []].sort((a, b) => Number(isLooksColour(a)) - Number(isLooksColour(b)));

  const spot = (key: string, label: string, place: { readonly x: number; readonly y: number; readonly w: number; readonly h: number }, paint: Extract<SkillPart, { kind: 'spot' }>['paint'], press?: () => void, props?: Readonly<Record<string, unknown>>): SkillPart =>
    ({ kind: 'spot', key, label, ...place, ...(paint ? { paint } : {}), ...(press ? { press } : {}), ...(props ? { props } : {}) });
  const box = (r: UiRect) => ({ x: r.x * 2, y: r.y * 2, w: r.width * 2, h: r.height * 2 });

  /** The board of the shared picker, on paper. */
  const boardFor = (parts: SkillPart[]): LooksBoard => {
    const { shown } = draft;
    // The frame of the chosen one reaches past its edge, and a finger may also touch the room around it.
    const around = ({ x, y, w, h }: LooksRoom) => ({ x: x - ROOM, y: y - ROOM, w: w + 2 * ROOM, h: h + 2 * ROOM }), face = ({ w, h }: LooksRoom): UiRect => ({ x: ROOM / 2, y: ROOM / 2, width: w / 2, height: h / 2 });
    return {
      heading: (x, y, w, title, chosen) => { parts.push(spot(`look.heading.${title}`, `${title}: ${chosen}`, { x, y, w, h: 22 }, ({ context, art }) => { if (art) paintUiHeading(context, art, PAPER, 0, 0, w / 2, title, { right: chosen }); })); },
      tile: (place, part, { kind, word }, chosen, pick) => { parts.push(spot(`look.${part}.${kind}`, `${LOOKS_PART_WORDS[part]}: ${word}`, around(place), ({ context, art }, state) => { if (art) paintLooksTile(context, art, figures, face(place), part, kind, { ...state, chosen }); }, pick, { selected: chosen })); },
      colour: (place, part, { kind, word }, chosen, pick) => { parts.push(spot(`look.${part}.${kind}`, `${LOOKS_PART_WORDS[part]}: ${word}`, around(place), ({ context }, state) => { paintLooksColour(context, face(place), shown, part, kind, { ...state, chosen }); }, pick, { selected: chosen })); },
    };
  };
  const right = (parts: SkillPart[]): void => {
    const picked: LooksPicked = { looks: draft.shown, choices }, board = boardFor(parts), { single } = page, r = box(plan.choices), all = partsOf(), HEAD = 26;
    const show = (part: LooksPart, y: number, h: number, rules: LooksRules): number => { looksHeading(board, r.x, y, r.w, part, picked); return HEAD + showLooksPart(board, { x: r.x + ROOM, y: y + HEAD, w: r.w - 2 * ROOM, h }, part, picked, rules, choose); };
    const rules = (most: number, colour: number, hair = false): LooksRules => ({ gap: 6, most, tall: hair ? 1.4 : 1.2, ...(hair ? { holds: { w: LOOKS_HAIR.wide, h: LOOKS_HAIR.bottom - LOOKS_HAIR.top } } : {}), loose: 24, from: 'left', colour, ...(tiles.length > 1 ? { columns: Math.max(...tiles.map(part => choices[part].length)) } : {}) });
    // How high the colours below the figures are, and what stays between two parts.
    const colourHigh = (part: LooksPart): number => part === 'eyes' ? single ? 144 : 120 : single ? 144 : 48, GAP = 12;
    const colours = all.filter(isLooksColour), tiles = all.filter(part => !isLooksColour(part));
    const free = r.h - all.length * HEAD - (all.length - 1) * GAP - colours.reduce((sum, part) => sum + colourHigh(part), 0), each = Math.floor(free / Math.max(1, tiles.length));
    let y = r.y;
    for (const part of tiles) {
      const most = part === 'skin' ? Math.min(216, Math.floor((r.w - 2 * ROOM - 12) / 3)) : part === 'beard' ? single ? 148 : 88 : part === 'hairKind' ? 120 : 92;
      const high = part === 'skin' ? 2 * most + 6 : part === 'beard' ? single ? 262 : 88 : part === 'hairKind' ? 312 : 92;
      y += show(part, y, Math.min(each, high), rules(most, 0, part === 'hairKind')) + GAP;
    }
    for (const part of colours) y += show(part, y, colourHigh(part), rules(0, single || part === 'eyes' ? 88 : 40)) + GAP;
  };
  const choose = (part: LooksPart, kind: string): void => { draft.choose({ ...draft.shown, [part]: kind }); };
  const turn = (steps: number): void => { facing = (facing + steps + 4) % 4; show(); };
  const pickTab = (id: LooksTabId): void => { if (id === tab) return; tab = id; show(); };
  const worn = () => gear ? Object.fromEntries(model.equipment.flatMap(item => { const look = wornItemLook(item.dyes ? `${item.itemKind}@${item.dyes}` : item.itemKind); return look ? [look] : []; })) : {};

  const shownParts = () => partsOf().filter((part): part is LooksFigurePart => !isLooksColour(part));
  const show = (): void => {
    figures.dress('mirror', new Map([['self', { look: { ...personLook(draft.shown), worn: worn() }, facing: TURNS[facing]! }]]));
    for (const part of shownParts()) figures.dress(part, looksPeople(draft.shown, part, choices[part].map(({ kind }) => kind)));
    const parts: SkillPart[] = [], chosen: SkillPart[] = page.single ? parts : [], { mirror, scale, foot, turn: arrow } = plan, all = tabs(), size = foot.h > 30 ? 'lg' : 'sm', { shown } = draft, direction = TURNS[facing]!;
    parts.push(spot('look.mirror', `${model.displayName} in the mirror: ${LOOKS_PART_WORDS.hairKind} ${chosenLooksWord(choices, shown, 'hairKind')}`, box(mirror), ({ context, art }) => {
      if (!art) return;
      paintLooksMirror(context, art, { x: 0, y: 0, width: mirror.width, height: mirror.height }, scale, (middle, soles) => {
        if (!figures.draw(context, 'mirror', 'self', () => ({ scale, middle, foot: soles })))
          options.renderPortrait?.(context, shown, direction, { x: middle - 16 * scale, y: soles - 40 * scale, width: 32 * scale, height: 40 * scale });
      });
      // The other tabs' art comes after that of this one.
      const key = JSON.stringify(shown); if (key !== prefetched && figures.settled(['mirror', ...shownParts()])) { prefetched = key; prefetchLooks(shown, choices); }
      drawPixelText(context, art.pixel, fitPixelText(model.displayName, mirror.width - 74, 1, art.pixel.headerFont), 10, 9, { font: 'header', color: PAPER.text });
    }, undefined, { appearance: shown, facing: direction, gear, scale }));
    parts.push(spot('look.gear', gear ? 'Gear shown' : 'Gear hidden', box({ x: mirror.x + mirror.width - 52, y: mirror.y + (page.single ? 0 : 3), width: 50, height: page.single ? 30 : 24 }), ({ context, art }, state) => {
      if (!art) return; const y = page.single ? 9 : 6; paintUiCheck(context, art, 6, y, gear); drawPixelText(context, art.pixel, 'Gear', 21, y + 3, { color: state.hovered || state.focused ? PAPER.accent : PAPER.text });
      if (state.focused) { context.fillStyle = PAPER.accent; context.fillRect(6, y + 14, 34, .5); }
    }, () => { gear = !gear; show(); }, { checked: gear }));
    const button = (key: string, text: string, label: string, r: UiRect, icon: 'left' | 'right' | 'swap' | 'turn', press: () => void, disabled = false): void => { parts.push({ kind: 'button', key, text, label, ...box(r), icon, size: r.height > 30 ? 'lg' : size, tone: 'neutral', press, disabled }); };
    button('look.turn.left', '', 'Turn left', { x: 0, y: arrow.y, width: arrow.w, height: arrow.h }, 'left', () => turn(-1));
    button('look.turn.right', '', 'Turn right', { x: mirror.x + mirror.width + mirror.x - arrow.w, y: arrow.y, width: arrow.w, height: arrow.h }, 'right', () => turn(1));
    const tabWide = plan.tabs.width / Math.max(1, all.length), current = open()?.id;
    chosen.push(spot('look.tabs', '', box(plan.tabs), ({ context }) => { paintUiTabLine(context, { x: 0, y: 0, width: plan.tabs.width, height: plan.tabs.height }, PAPER); }));
    all.forEach(({ id, label }, n) => {
      const x = Math.round(plan.tabs.x + n * tabWide), width = Math.round(tabWide) - 2;
      chosen.push(spot(`look.tab.${id}`, label, box({ x, y: plan.tabs.y, width, height: plan.tabs.height }), ({ context, art }, state) => { if (art) paintUiTab(context, art, { x: 0, y: 0, width, height: plan.tabs.height }, { label }, id === current, PAPER, state); }, () => pickTab(id), { selected: id === current }));
    });
    right(chosen);
    button('look.random', 'Random', 'Random looks', { x: foot.x[0], y: foot.y, width: foot.w, height: foot.h }, 'swap', () => draft.choose(anyLooks(catalogue, draft.shown, options.random)));
    button('look.undo', 'Undo all', 'Undo all', { x: foot.x[1], y: foot.y, width: foot.w, height: foot.h }, 'turn', () => { draft.undoAll(); if (!draft.undoable) part('look.random')?.requestFocus(); }, !draft.undoable);
    stages[0].show(parts); stages[1].show(page.single ? [] : chosen);
    for (const { host } of stages) host.invalidateRoot?.(false);
  };
  const book = uiGameBook({ id: 'game.looks', active: 'look', left: stages[0].host, right: stages[1].host, page, first: height => height, face: options.face, onNavigate: options.onNavigate, onClose: options.onClose });

  const walk = (node: UiElement): UiElement[] => [...(node.focusable && !node.disabled && node.visible ? [node] : []), ...node.children.flatMap(walk)];
  /** The control that has the focus: a part of the stage knows it, the tabs of the book tell it. */
  let outside: UiElement | null = null;
  for (const node of walk(book)) if (!stages.some(({ host }) => node.isDescendantOf(host))) Object.assign(node.hooks, { onFocus: (focused: boolean) => { if (focused) outside = node; else if (outside === node) outside = null; } });
  const focusedNow = (): UiElement | null => outside ?? stages.flatMap(stage => stage.host.children.filter(node => stage.state(node.id)?.current === true))[0] ?? null;
  /** To the nearest control in that direction, as at the camp. */
  const step = (dx: number, dy: number): boolean => {
    const all = walk(book), current = focusedNow(), from = current?.rect;
    if (!from) { chosenTile()?.requestFocus(); return true; }
    const cx = from.x + from.width / 2, cy = from.y + from.height / 2;
    let best: UiElement | null = null, least = Infinity;
    for (const node of all) {
      if (node === current) continue;
      const { rect: r } = node, px = r.x + r.width / 2, py = r.y + r.height / 2, along = dx !== 0 ? (px - cx) * dx : (py - cy) * dy;
      if (along <= 1) continue;
      const beside = dx !== 0 ? Math.max(0, Math.max(r.y - from.y - from.height, from.y - r.y - r.height) + 1) : Math.max(0, Math.max(r.x - from.x - from.width, from.x - r.x - r.width) + 1);
      const cost = along + beside * 3 + (dx !== 0 ? Math.abs(py - cy) : Math.abs(px - cx)) * .4;
      if (cost < least) { least = cost; best = node; }
    }
    best?.requestFocus(); return true;
  };
  const chosenTile = (): UiElement | undefined => { const [first] = partsOf(); return (first && part(`look.${first}.${draft.shown[first]}`)) ?? part('look.random'); };
  const ARROWS: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const frame = new UiElement({ id: 'game.looks.host', kind: 'looks-screen', children: [book],
    style: { display: 'flex', justify: 'center', align: 'center', width: 'grow', height: 'grow', zLayer: 'modal' }, props: { singlePointer: true },
    onKeyCapture(event) {
      if (options.onKey?.(event.key, event.repeat === true)) return true;
      if (event.key === 'Escape') { if (!event.repeat) options.onClose?.(); return true; }
      if (event.ctrlKey || event.altKey || event.metaKey) return false;
      const arrow = ARROWS[event.key];
      if (arrow) return step(...arrow);
      // The shoulder buttons of a gamepad are sent as these keys.
      if (event.key === 'PageUp' || event.key === 'PageDown') {
        const all = tabs(), now = all.findIndex(({ id }) => id === open()?.id);
        if (all.length > 1) { pickTab(all[(now + (event.key === 'PageDown' ? 1 : -1) + all.length) % all.length]!.id); chosenTile()?.requestFocus(); }
        return true;
      }
      return false;
    } });
  show();
  return Object.assign(frame, {
    updateLooks(next: UiLooksOptions['model']): void {
      const another = next.playerId !== model.playerId, before = JSON.stringify([model.displayName, model.equipment.map(item => [item.itemKind, item.dyes])]);
      if (next.appearanceCatalog !== catalogue) { catalogue = next.appearanceCatalog; choices = catalogueChoices(catalogue); first = true; }
      model = next;
      if (another) { facing = 0; gear = false; prefetched = ''; }
      if (another || first || before !== JSON.stringify([next.displayName, next.equipment.map(item => [item.itemKind, item.dyes])])) { first = false; show(); }
    },
    refreshLooks: show, focusLooks: () => { frame.setStyle({ visible: true }); chosenTile()?.requestFocus(); },
    setPage(next: UiGameBookPage): void {
      const turned = next.single !== page.single, focused = turned ? focusedNow()?.id : undefined;
      if (turned) for (const stage of stages) stage.show([]);
      page = next; plan = planOf(page); book.setBookPage(page); show();
      if (focused) part(focused)?.requestFocus();
    },
  });
}
