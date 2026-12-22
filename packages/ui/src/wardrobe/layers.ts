import { UNLIT } from './colours.js';
import type { HairMode, Wardrobe, WornPiece, WornSlot } from './catalogue.js';
import type { WardrobeLook } from './look.js';

export type FigurePart = 'quiver' | 'quiver front' | 'cloak' | 'cloak front' | 'base' | 'pants' | 'legs' | 'shoes' | 'feet' | 'shirt'
  | 'hands' | 'body' | 'gloves' | 'beard' | 'hair' | 'head' | 'shield' | 'held';
export interface FigureLayer { readonly part: FigurePart; readonly sheet: string; readonly tint: string }
export type FigureFace = 'down' | 'right' | 'up';

/** Which way the actor looks in a frame. Riding frames are one group: 0-1, 6-11 down; 2-3, 12-17 to the side; 4-5, 18-23 up. */
export function figureFace(group: string, index: number): FigureFace {
  if (group === 'mount') return index < 2 || (index >= 6 && index < 12) ? 'down' : index < 4 || (index >= 12 && index < 18) ? 'right' : 'up';
  return group.endsWith('_up') ? 'up' : group.endsWith('_down') ? 'down' : 'right';
}
/** The shield is on the arm in these poses, else on the back. */
const SHIELD_ON_ARM = /^(idle|walk|jump|swing_sword|hold)/;

/**
 * The layers of one frame, from back to front. This is the only place that knows the order.
 *
 * Facing down or to the side: quiver (down) | cloak | skin | trousers | shoes | skirt | shirt | hands | body armour | gloves |
 * cloak front | quiver strap | beard | hair | hat | shield | quiver (side) | held thing.
 * Facing up: held thing and the shield on the arm come first, the cloak comes after the gloves, the shield on the back
 * and the quiver come last.
 *
 * What is missing (`has` says no, or the index does not know the name) falls back in one way:
 * - skin, hands, starting clothes or hair: the whole figure is null, and the caller draws the figure of the old atlas;
 * - a worn piece: the starting clothes of that place, and all of the hair when it is a hat;
 * - a held thing, shield or quiver, also when it has no drawing for this pose: it is left out.
 */
export function figureLayers(look: WardrobeLook, group: string, index: number, wardrobe: Wardrobe, has: (sheet: string) => boolean): readonly FigureLayer[] | null {
  const face = figureFace(group, index), up = face === 'up', lying = group.startsWith('lying');
  const starter = (slot: 'shirt' | 'pants' | 'shoes', wanted: string): string => wardrobe.starters[slot].includes(wanted) ? wanted : wardrobe.starters[slot][0]!;
  /** Hearth armour was drawn over the starting clothes, the pieces with free colours instead of them. */
  const covers = (item: WornPiece | null | undefined): boolean => item?.way !== undefined;
  const piece = (slot: WornSlot): (WornPiece & { readonly tint: string }) | null => {
    const choice = look.worn?.[slot], found = choice && wardrobe.pieces[choice.piece];
    if (!choice || !found || found.slot !== slot || !has(found.sheet) || (found.front !== undefined && !has(found.front))) return null;
    const way = choice.way ?? found.way; return { ...found, tint: way === undefined ? '' : `way:${way}` };
  };
  const [hat, body, cloak, legs, feet, gloves, shield] = (['head', 'body', 'cloak', 'legs', 'feet', 'hands', 'shield'] as const).map(piece) as [ReturnType<typeof piece>, ...ReturnType<typeof piece>[]];
  const style = look.hair && (wardrobe.hair.includes(look.hair.style) ? look.hair.style : wardrobe.hair[0]!);
  const cut = (mode: HairMode): string => `hair_${style}${mode === 'show' ? '' : `_${mode}`}`;
  // A hat waits for the hair that belongs under it, or the hair would stick through it or vanish.
  const head = hat && style && hat.hair !== undefined && hat.hair !== 'hide' && !has(cut(hat.hair)) ? null : hat;
  const layers: FigureLayer[] = []; let whole = true;
  const add = (part: FigurePart, sheet: string, tint = '', needed = false): void => {
    if (has(sheet)) layers.push({ part, sheet, tint }); else if (needed) whole = false;
  };
  const put = (part: FigurePart, item: ReturnType<typeof piece> | undefined): void => { if (item) add(part, item.sheet, item.tint); };
  const skin = `skin:${look.skin}${look.eyes ? `/${look.eyes}` : ''}`;
  const quiver = look.quiver && wardrobe.quivers[look.quiver.piece], quiverTint = quiver ? `way:${look.quiver!.way ?? quiver.way ?? ''}` : '';
  const design = look.held && wardrobe.held[look.held.design], heldWay = design && (look.held!.way ?? design.way);
  const held = (): void => {
    if (design && !lying && wardrobe.sheets.get(design.sheet)?.groups.has(group)) add('held', design.sheet, (heldWay === undefined ? '' : `way:${heldWay}`) + (look.held!.lit === false ? UNLIT : ''));
  };
  const shieldOnArm = SHIELD_ON_ARM.test(group), showShield = shield && !lying && !(quiver && !shieldOnArm);
  const showQuiver = quiver && !(shield && !shieldOnArm);
  const quiverBack = (): void => { if (showQuiver) add('quiver', quiver.sheet, quiverTint); };

  if (up) held();
  if (up && showShield && shieldOnArm) put('shield', shield);
  if (face === 'down') quiverBack();
  if (!up) put('cloak', cloak);
  add('base', 'base', skin, true);
  if (!covers(legs)) {
    const pants = `start_pants_${starter('pants', look.pants)}`; add('pants', feet?.bareToes && has(`${pants}_ankle`) ? `${pants}_ankle` : pants, '', true);
  }
  if (!legs?.overFeet) put('legs', legs);
  if (!covers(feet)) add('shoes', `start_shoes_${starter('shoes', look.shoes)}`, '', true);
  put('feet', feet);
  if (legs?.overFeet) put('legs', legs);
  if (!covers(body)) add('shirt', `start_shirt_${starter('shirt', look.shirt)}`, '', true);
  add('hands', 'hands', skin, true);
  put('body', body); put('gloves', gloves);
  if (up) put('cloak', cloak);
  if (cloak?.front) add('cloak front', cloak.front, cloak.tint);
  if (showQuiver && wardrobe.sheets.get(quiver.front)?.groups.has(group)) add('quiver front', quiver.front, quiverTint);
  const mode = head?.hair ?? 'show';
  if (look.beard && wardrobe.beards.includes(look.beard.style)) add('beard', `beard_${look.beard.style}${mode === 'fringe' ? '_fringe' : ''}`, `hair:${look.beard.colour}`);
  if (look.hair && mode !== 'hide') add('hair', cut(mode), `hair:${look.hair.colour}${look.hair.tie ? `/${look.hair.tie}` : ''}`, true);
  put('head', head);
  if (showShield && !(up && shieldOnArm)) put('shield', shield);
  if (face !== 'down') quiverBack();
  if (!up) held();
  return whole ? layers : null;
}
/** Every sheet a look can ask for, whatever the pose. */
export function lookSheets(look: WardrobeLook, wardrobe: Wardrobe): readonly string[] {
  const names = new Set<string>(), has = (sheet: string): boolean => { if (wardrobe.sheets.has(sheet)) names.add(sheet); return wardrobe.sheets.has(sheet); };
  for (const group of ['idle_down', 'idle_right', 'mount']) figureLayers(look, group, 0, wardrobe, has);
  const design = look.held && wardrobe.held[look.held.design]; if (design) names.add(design.sheet);
  return [...names];
}
