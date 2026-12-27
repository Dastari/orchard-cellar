import { wayWithDyes } from './dyes.js';
import { UNLIT } from './colours.js';
import { BLOW_GROUP, PRY_GROUP, QUIET_GROUP, type CarryClass, type HairMode, type Wardrobe, type WornPiece, type WornSlot } from './catalogue.js';
import type { WardrobeLook } from './look.js';

export type FigurePart = 'quiver' | 'quiver front' | 'cloak' | 'cloak front' | 'base' | 'pants' | 'legs' | 'shoes' | 'feet' | 'shirt'
  | 'hands' | 'body' | 'gloves' | 'strap' | 'beard' | 'hair' | 'head' | 'shield' | 'held';
export interface FigureLayer { readonly part: FigurePart; readonly sheet: string; readonly tint: string; /** Item kind: the picture of a thing, set into the hand or the arms. */ readonly thing?: string }
export type FigureFace = 'down' | 'right' | 'up';

/** Which way the actor looks in a frame. Riding frames are one group: 0-1, 6-11 down; 2-3, 12-17 to the side; 4-5, 18-23 up. */
export function figureFace(group: string, index: number): FigureFace {
  if (group === 'mount') return index < 2 || (index >= 6 && index < 12) ? 'down' : index < 4 || (index >= 12 && index < 18) ? 'right' : 'up';
  return group.endsWith('_up') ? 'up' : group.endsWith('_down') ? 'down' : 'right';
}
/** The shield is on the arm in these poses. Where both hands are at work or full it is on the back. */
const SHIELD_ON_ARM = /^((idle|low|walk|jump|sneak|crouch|swing_sword)_(?!(two|bow|bow_high|bow_low|carry)_)|blow_(slash|slashback|chop|stab|guard|bash)_)/;
/** In these poses nobody uses what they have: it is on the back or at the belt. `idle_reach` is the hand on its way there. */
const AT_REST = /^((idle|walk|jump|sneak|crouch|climb|sitting|idle_reach|low_reach)_(down|right|up)|mount)$/;
/** The movements of the people of the village: they work, eat and wash. The bare body has a sheet of its own for them. */
const AT_TASK = /^(work|eat|wash)_/;
export function carryClass(look: WardrobeLook, wardrobe: Wardrobe | undefined): CarryClass | undefined {
  const design = look.held?.design === undefined ? undefined : wardrobe?.held[look.held.design]; return design && wardrobe!.carries[design.carry];
}

/**
 * The layers of one frame, from back to front. This is the only place that knows the order.
 *
 * Facing down or to the side: thing on the back (down) | quiver (down) | cloak | skin | trousers | shoes | skirt | shirt | hands |
 * body armour | gloves | cloak front | quiver strap | strap | beard | hair | hat | thing at the belt | shield | quiver (side) |
 * thing on the back (side) or in the hand.
 * Facing up: thing in the hand and the shield on the arm come first, the cloak comes after the gloves, the shield on the back,
 * the quiver and what else is on the back or at the belt come last. So of three that want the back the long thing wins, and the
 * shield hides the quiver.
 *
 * What is missing (`has` says no, or the index does not know the name) falls back in one way:
 * - skin, hands, starting clothes or hair: the whole figure is null, and the caller draws the figure of the old atlas;
 * - a worn piece: the starting clothes of that place, and all of the hair when it is a hat. Without a piece of a villager, whose
 *   face and clothes everybody knows, the whole figure is null;
 * - a held thing, shield or quiver, also when it has no drawing for this pose: it is left out.
 */
export function figureLayers(look: WardrobeLook, group: string, index: number, wardrobe: Wardrobe, has: (sheet: string) => boolean): readonly FigureLayer[] | null {
  const face = figureFace(group, index), up = face === 'up', lying = group.startsWith('lying'), task = AT_TASK.test(group);
  const starter = (slot: 'shirt' | 'pants' | 'shoes', wanted: string): string => wardrobe.starters[slot].includes(wanted) ? wanted : wardrobe.starters[slot][0]!;
  /** Hearth armour was drawn over the starting clothes, the pieces with free colours and those of the villagers instead of them. */
  const covers = (item: WornPiece | null | undefined): boolean => item?.way !== undefined || item?.people === true;
  let whole = true;
  const piece = (slot: WornSlot): (WornPiece & { readonly tint: string }) | null => {
    const choice = look.worn?.[slot], found = choice && wardrobe.pieces[choice.piece];
    if (!choice || !found || found.slot !== slot) return null;
    if (!has(found.sheet) || (found.front !== undefined && !has(found.front))) { if (found.people) whole = false; return null; }
    const made = choice.way ?? found.way, way = made && wayWithDyes(made, choice.dyes); return { ...found, tint: way === undefined ? '' : `way:${way}` };
  };
  const [hat, body, cloak, legs, feet, gloves, shield] = (['head', 'body', 'cloak', 'legs', 'feet', 'hands', 'shield'] as const).map(piece) as [ReturnType<typeof piece>, ...ReturnType<typeof piece>[]];
  const style = look.hair && (wardrobe.hair.includes(look.hair.style) ? look.hair.style : wardrobe.hair[0]!);
  const cut = (mode: HairMode): string => `hair_${style}${mode === 'show' ? '' : `_${mode}`}`;
  // A hat waits for the hair that belongs under it, or the hair would stick through it or vanish.
  const head = hat && style && hat.hair !== undefined && hat.hair !== 'hide' && !has(cut(hat.hair)) ? null : hat;
  const layers: FigureLayer[] = [], blow = BLOW_GROUP.test(group), quiet = QUIET_GROUP.test(group);
  const design = look.held?.design === undefined ? undefined : wardrobe.held[look.held.design], carry = design && wardrobe.carries[design.carry];
  /** Until the picture of the weapon in its blow is here the whole figure stands still, with the weapon where it rests: nobody strikes with an empty hand.
   * The same while the last weapon is still shown, which has no picture of this blow. */
  const drawn = (sheet: string): boolean => wardrobe.sheets.get(sheet)?.groups.has(group) === true && has(sheet);
  const own = quiet ? '_quiet' : PRY_GROUP.test(group) ? '_pry' : '_blow', waits = blow && design !== undefined && !drawn(`${design.sheet}${own}`) && !drawn(design.sheet);
  /** Until the pictures of the blow are here the sleeve hangs still. */
  const posed = (sheet: string): string => { const moved = `${sheet}${own}`; return (blow || quiet) && !waits && wardrobe.sheets.get(moved)?.groups.has(group) && has(moved) ? moved : sheet; };
  const add = (part: FigurePart, sheet: string, tint = '', needed = false): void => {
    if (has(sheet)) layers.push({ part, sheet: posed(sheet), tint }); else if (needed) whole = false;
  };
  const put = (part: FigurePart, item: ReturnType<typeof piece> | undefined): void => { if (item) add(part, item.sheet, item.tint); };
  const skin = `skin:${look.skin}${look.eyes ? `/${look.eyes}` : ''}`;
  const quiver = look.quiver && wardrobe.quivers[look.quiver.piece], quiverTint = quiver ? `way:${look.quiver!.way ?? quiver.way ?? ''}` : '';
  const heldWay = design && (look.held!.way ?? design.way), rest = carry && (waits || quiet || AT_REST.test(group)) ? carry.rest : 'hand';
  // A climber needs both hands, so the lantern hangs at the belt.
  const place = rest === 'hand' && group.startsWith('climb_') ? 'belt' : rest;
  const held = (): void => {
    // Both hands are at work, so a lantern is put away, and what hangs at the back or the belt stays there.
    if (quiet && place === 'hand') return;
    if (task) { const tool = look.task === undefined ? undefined : wardrobe.tasks[look.task]; if (tool) add('held', tool.sheet, '', true); return; }
    if (design && !lying && (wardrobe.sheets.get(design.sheet)?.groups.has(group) || waits || quiet || posed(design.sheet) !== design.sheet)) add('held', design.sheet, (heldWay === undefined ? '' : `way:${heldWay}`) + (look.held!.lit === false ? UNLIT : ''));
    const thing = look.held?.thing, size = thing === undefined ? undefined : wardrobe.things[thing];
    if (size !== undefined && (size === 'big' ? /^(idle|low)_carry_/ : /^(idle|low)_small_/).test(group) && has(`thing_${size}`)) layers.push({ part: 'held', sheet: `thing_${size}`, tint: '', thing: thing! });
  };
  const shieldOnArm = SHIELD_ON_ARM.test(group), showShield = shield && !lying;
  const showQuiver = quiver && !(shield && !shieldOnArm);
  const quiverBack = (): void => { if (showQuiver) add('quiver', quiver.sheet, quiverTint); };

  const heldFirst = place === 'back' ? face === 'down' : place === 'hand' && up;
  /** The small tools of quiet work belong to the move, whoever makes it. */
  const tools = (): void => { if (quiet) add('held', 'quiet_things'); };
  if (heldFirst) held();
  if (up) tools();
  if (up && showShield && shieldOnArm) put('shield', shield);
  if (face === 'down') quiverBack();
  if (!up) put('cloak', cloak);
  add('base', task ? 'base_task' : 'base', skin, true);
  if (!covers(legs)) {
    const pants = `start_pants_${starter('pants', look.pants)}`; add('pants', (feet?.bareToes || look.shoes === 'none') && has(`${pants}_ankle`) ? `${pants}_ankle` : pants, '', true);
  }
  if (!legs?.overFeet) put('legs', legs);
  if (!covers(feet) && look.shoes !== 'none') add('shoes', `start_shoes_${starter('shoes', look.shoes)}`, '', true);
  put('feet', feet);
  if (legs?.overFeet) put('legs', legs);
  if (!covers(body)) add('shirt', `start_shirt_${starter('shirt', look.shirt)}`, '', true);
  add('hands', task ? 'hands_task' : 'hands', skin, true);
  put('body', body); put('gloves', gloves);
  if (up) put('cloak', cloak);
  if (cloak?.front) add('cloak front', cloak.front, cloak.tint);
  if (showQuiver && wardrobe.sheets.get(quiver.front)?.groups.has(group)) add('quiver front', quiver.front, quiverTint);
  if (place === 'back' && !up && !lying) add('strap', design!.carry === 'bow' ? 'strap_bow' : 'strap');
  const mode = head?.hair ?? 'show';
  if (look.beard && wardrobe.beards.includes(look.beard.style)) add('beard', `beard_${look.beard.style}${mode === 'fringe' ? '_fringe' : ''}`, `hair:${look.beard.colour}`);
  if (look.hair && mode !== 'hide') add('hair', cut(mode), `hair:${look.hair.colour}${look.hair.tie ? `/${look.hair.tie}` : ''}`, true);
  put('head', head);
  const shieldLast = showShield && !(up && shieldOnArm), beltFirst = place === 'belt' && shieldLast && shieldOnArm;
  if (beltFirst) held();
  if (shieldLast) put('shield', shield);
  if (face !== 'down') quiverBack();
  if (!heldFirst && !beltFirst) held();
  if (!up) tools();
  if (quiet) add('held', 'quiet_sparks');
  return whole ? layers : null;
}
/** The sheets with the blows of what somebody wears and holds, or with the lever of a pry bar. None for whoever holds neither. */
export function blowSheets(look: WardrobeLook, wardrobe: Wardrobe): readonly string[] {
  const design = look.held?.design === undefined ? undefined : wardrobe.held[look.held.design]; const own = design && ['_blow', '_pry'].find(move => wardrobe.sheets.has(`${design.sheet}${move}`)); if (own === undefined) return [];
  return lookSheets(look, wardrobe).map(sheet => `${sheet}${own}`).filter(sheet => wardrobe.sheets.has(sheet));
}
/** The sheets of quiet work for what somebody wears. */
export function quietSheets(look: WardrobeLook, wardrobe: Wardrobe): readonly string[] {
  return [...lookSheets(look, wardrobe).map(sheet => `${sheet}_quiet`), 'quiet_things', 'quiet_sparks'].filter(sheet => wardrobe.sheets.has(sheet));
}
// Players get fresh look objects each frame. Cache only sheet names. Callers still
// check residency at each density, including after a load or eviction.
const sheetLists = new WeakMap<Wardrobe, Map<string, readonly string[]>>();
const SHEET_LIST_LIMIT = 128;
/** Every sheet a look can ask for, whatever the pose. */
export function lookSheets(look: WardrobeLook, wardrobe: Wardrobe): readonly string[] {
  let lists = sheetLists.get(wardrobe);
  if (lists === undefined) sheetLists.set(wardrobe, lists = new Map());
  const key = JSON.stringify(look), known = lists.get(key);
  if (known !== undefined) return known;

  const names = new Set<string>();
  const has = (sheet: string): boolean => {
    if (!wardrobe.sheets.has(sheet)) return false;
    names.add(sheet);
    return true;
  };
  for (const group of ['idle_down', 'idle_right', 'mount', ...(look.task === undefined ? [] : ['work_down'])]) figureLayers(look, group, 0, wardrobe, has);
  const design = look.held?.design === undefined ? undefined : wardrobe.held[look.held.design]; if (design) names.add(design.sheet);
  const size = look.held?.thing === undefined ? undefined : wardrobe.things[look.held.thing]; if (size) names.add(`thing_${size}`);
  const sheets = [...names];
  if (lists.size >= SHEET_LIST_LIMIT) lists.delete(lists.keys().next().value!);
  lists.set(key, sheets);
  return sheets;
}
