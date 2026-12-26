import type { Direction } from '@orchard/sim';
import type { PlayerAppearanceSelection } from '@orchard/sim/appearance';
import type { CharacterScreenModel } from '../../character-screen.js';
import type { UiRect } from '../../geometry.js';
import { drawPixelText } from '../../pixel-ui.js';
import { anyLooks, catalogueChoices, chosenLooksWord, isLooksColour, LOOKS_PART_WORDS, openLooksTabs, type LooksChoices, type LooksPart, type LooksTabId } from './looks/choices.js';
import type { LooksDraft } from './looks/draft.js';
import { LOOKS_HAIR, LooksFigures, looksPeople, paintLooksColour, paintLooksTile, prefetchLooks } from './looks/figure.js';
import { looksHeading, showLooksPart, type LooksBoard, type LooksFigurePart, type LooksPicked, type LooksRoom, type LooksRules } from './looks/picker.js';
import type { UiElement } from '../runtime/element.js';
import { UI_GROUNDS } from '../skin/grounds.js';
import { uiBookHost, type BookLeaves, type UiBookHostElement } from './book/host.js';
import { bookMirror } from './book/mirror.js';
import { bookPlace as box, bookTabs } from './book/parts.js';
import type { UiGameBookNavigation, UiGameBookPage } from './character-book.js';
import { paintUiCheck, paintUiHeading } from './parts.js';
import type { SkillPart } from './skills/stage.js';

export interface UiLooksOptions extends UiGameBookNavigation {
  readonly model: Pick<CharacterScreenModel, 'playerId' | 'displayName' | 'appearanceCatalog' | 'equipment'>;
  readonly draft: LooksDraft; readonly page: UiGameBookPage;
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
const PAPER = UI_GROUNDS.paper;
/** Where the parts of this page are, in logical pixels: the approved drawing. On a spread the tabs and the choices are on the right leaf,
 * on a phone everything is on the one page. */
interface Plan {
  readonly mirror: UiRect; readonly turn: { readonly y: number; readonly w: number; readonly h: number };
  readonly tabs: UiRect; readonly choices: UiRect; readonly foot: { readonly y: number; readonly h: number; readonly x: readonly [number, number]; readonly w: number };
}
function planOf({ width: W, height: H, single }: UiGameBookPage): Plan {
  if (single) {
    // The person gets what the choices do not need: 250 of the 660 of a usual phone.
    const figure = Math.max(110, Math.min(250, H - 410)), half = Math.floor((W - 6) / 2);
    return { mirror: { x: 48, y: 0, width: W - 96, height: figure }, turn: { y: Math.floor(figure / 2) - 21, w: 44, h: 42 },
      tabs: { x: 0, y: figure + 8, width: W, height: 30 }, choices: { x: 0, y: figure + 48, width: W, height: H - figure - 98 }, foot: { y: H - 42, h: 42, x: [0, half + 6], w: half } };
  }
  const foot = H - 20, side = Math.min(32, Math.floor(W * .16)), half = Math.floor((W - 2 * side - 6) / 2);
  return { mirror: { x: side, y: 0, width: W - 2 * side, height: foot - 6 }, turn: { y: Math.floor(foot / 2) - 16, w: Math.max(18, side - 4), h: 30 },
    tabs: { x: 0, y: 0, width: W, height: 19 }, choices: { x: 0, y: 26, width: W, height: H - 26 }, foot: { y: foot, h: 20, x: [side, side + half + 6], w: half } };
}

/** Looks chapter of the player's book: the player in a mirror on the left leaf, and on the right one everything that can be chosen, in the
 * four tabs the camp has too. A choice is worn and sent at once. Nothing scrolls. */
export function uiLooks(options: UiLooksOptions): UiLooksElement {
  let { model, page } = options, plan = planOf(page), choices: LooksChoices = catalogueChoices(model.appearanceCatalog), catalogue = model.appearanceCatalog;
  let facing = 0, gear = false, tab: LooksTabId = 'hair', prefetched = '', first = true;
  const { draft } = options, figures = new LooksFigures();
  const part = (key: string): UiElement | undefined => host.part(key);
  const tabs = () => openLooksTabs(choices);
  const open = () => { const all = tabs(); return all.find(({ id }) => id === tab) ?? all[0]; };
  /** Figures first, colours below them. */
  const partsOf = (): readonly LooksPart[] => [...open()?.parts ?? []].sort((a, b) => Number(isLooksColour(a)) - Number(isLooksColour(b)));

  const spot = (key: string, label: string, place: { readonly x: number; readonly y: number; readonly w: number; readonly h: number }, paint: Extract<SkillPart, { kind: 'spot' }>['paint'], press?: () => void, props?: Readonly<Record<string, unknown>>): SkillPart =>
    ({ kind: 'spot', key, label, ...place, ...(paint ? { paint } : {}), ...(press ? { press } : {}), ...(props ? { props } : {}) });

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

  const shownParts = () => partsOf().filter((part): part is LooksFigurePart => !isLooksColour(part));
  const show = (): void => host.show();
  const leaves = (): BookLeaves => {
    for (const part of shownParts()) figures.dress(part, looksPeople(draft.shown, part, choices[part].map(({ kind }) => kind)));
    const parts: SkillPart[] = [], chosen: SkillPart[] = page.single ? parts : [], { mirror, foot, turn: arrow } = plan, all = tabs(), size = foot.h > 30 ? 'lg' : 'sm', { shown } = draft;
    parts.push(bookMirror('look.mirror', `${model.displayName} in the mirror: ${LOOKS_PART_WORDS.hairKind} ${chosenLooksWord(choices, shown, 'hairKind')}`, mirror, {
      figures, name: model.displayName, keep: 54, looks: shown, wears: gear ? model.equipment : [], turned: facing, renderPortrait: options.renderPortrait, props: { gear },
      // The other tabs' art comes after that of this one.
      painted: () => { const key = JSON.stringify(shown); if (key !== prefetched && figures.settled(['mirror', ...shownParts()])) { prefetched = key; prefetchLooks(shown, choices); } },
    }));
    parts.push(spot('look.gear', gear ? 'Gear shown' : 'Gear hidden', box({ x: mirror.x + mirror.width - 52, y: mirror.y + (page.single ? 0 : 3), width: 50, height: page.single ? 30 : 24 }), ({ context, art }, state) => {
      if (!art) return; const y = page.single ? 9 : 6; paintUiCheck(context, art, 6, y, gear); drawPixelText(context, art.pixel, 'Gear', 21, y + 3, { color: state.hovered || state.focused ? PAPER.accent : PAPER.text });
      if (state.focused) { context.fillStyle = PAPER.accent; context.fillRect(6, y + 14, 34, .5); }
    }, () => { gear = !gear; show(); }, { checked: gear }));
    const button = (key: string, text: string, label: string, r: UiRect, icon: 'left' | 'right' | 'swap' | 'turn', press: () => void, disabled = false): void => { parts.push({ kind: 'button', key, text, label, ...box(r), icon, size: r.height > 30 ? 'lg' : size, tone: 'neutral', press, disabled }); };
    button('look.turn.left', '', 'Turn left', { x: 0, y: arrow.y, width: arrow.w, height: arrow.h }, 'left', () => turn(-1));
    button('look.turn.right', '', 'Turn right', { x: mirror.x + mirror.width + mirror.x - arrow.w, y: arrow.y, width: arrow.w, height: arrow.h }, 'right', () => turn(1));
    chosen.push(...bookTabs('look.tab', plan.tabs, all, open()?.id, pickTab));
    right(chosen);
    button('look.random', 'Random', 'Random looks', { x: foot.x[0], y: foot.y, width: foot.w, height: foot.h }, 'swap', () => draft.choose(anyLooks(catalogue, draft.shown, options.random)));
    button('look.undo', 'Undo all', 'Undo all', { x: foot.x[1], y: foot.y, width: foot.w, height: foot.h }, 'turn', () => { draft.undoAll(); if (!draft.undoable) part('look.random')?.requestFocus(); }, !draft.undoable);
    return { left: parts, right: page.single ? [] : chosen };
  };
  const chosenTile = (): UiElement | undefined => { const [first] = partsOf(); return (first && part(`look.${first}.${draft.shown[first]}`)) ?? part('look.random'); };
  const host: UiBookHostElement = uiBookHost({ id: 'game.looks', kind: 'looks-screen', active: 'look', page, leaves, first: chosenTile, face: options.face, points: options.points, onKey: options.onKey, onNavigate: options.onNavigate, onClose: options.onClose,
    turn: by => { const all = tabs(), now = all.findIndex(({ id }) => id === open()?.id); if (all.length > 1) { pickTab(all[(now + by + all.length) % all.length]!.id); chosenTile()?.requestFocus(); } } });
  show();
  return Object.assign(host, {
    updateLooks(next: UiLooksOptions['model']): void {
      const another = next.playerId !== model.playerId, before = JSON.stringify([model.displayName, model.equipment.map(item => [item.itemKind, item.dyes])]);
      if (next.appearanceCatalog !== catalogue) { catalogue = next.appearanceCatalog; choices = catalogueChoices(catalogue); first = true; }
      model = next;
      if (another) { facing = 0; gear = false; prefetched = ''; }
      if (another || first || before !== JSON.stringify([next.displayName, next.equipment.map(item => [item.itemKind, item.dyes])])) { first = false; show(); }
    },
    refreshLooks: show, focusLooks: () => { host.focusPage(); },
    setPage(next: UiGameBookPage): void { page = next; plan = planOf(page); host.setBookPage(page); },
  });
}
