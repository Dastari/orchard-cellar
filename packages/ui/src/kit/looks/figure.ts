import type { Direction } from '@orchard/sim';
import type { PlayerAppearanceSelection } from '@orchard/sim/appearance';
import type { UiRect } from '../../geometry.js';
import { bustLook, drawFigurePortrait, drawFigurePreview, LookHold, lookReady, personLook, prefetchLook, wardrobeArt, wardrobeFigures, type WardrobeLook } from '../../wardrobe/index.js';
import type { UiKitArt } from '../components/art.js';
import { paintUiSkin } from '../components/art.js';
import type { LooksChoices, LooksColourPart } from './choices.js';
import { lookColours } from './colours.js';
import type { LooksFigurePart } from './picker.js';

/** The figures of the book's Looks page. Each keeps the look it last showed until every sheet of a new one is here (BUG-226), so nothing flickers. */
export class LooksFigures {
  private readonly hold = new LookHold(wardrobeArt, 256);
  /** The look to draw, or null while nothing whole can be shown for this place yet. */
  private whole(key: string, wanted: WardrobeLook): WardrobeLook | null {
    const look = this.hold.resolve(key, wanted);
    return lookReady(look, wardrobeArt) ? look : null;
  }
  /** Stands with the soles at `foot`, `scale` logical pixels to one of its own. False while its art is missing. */
  person(context: CanvasRenderingContext2D, key: string, wanted: WardrobeLook, facing: Direction, scale: number, middle: number, foot: number): boolean {
    const look = this.whole(key, wanted);
    return look !== null && drawFigurePreview(context, wardrobeFigures, look, facing, { x: middle - 16 * scale, y: foot - 40 * scale, width: 32 * scale, height: 40 * scale });
  }
  face(context: CanvasRenderingContext2D, looks: PlayerAppearanceSelection, box: UiRect): boolean {
    const look = this.whole('face', bustLook(personLook(looks)));
    return look !== null && drawFigurePortrait(context, wardrobeFigures, look, box);
  }
}
/** Fetches what the tiles of every tab need, so turning to another one shows them at once. */
export function prefetchLooks(looks: PlayerAppearanceSelection, choices: LooksChoices): void {
  for (const part of ['hairKind', 'beard', 'shirtKind', 'pantsKind', 'shoesKind'] as const) for (const { kind } of choices[part]) prefetchLook(personLook({ ...looks, [part]: kind }), wardrobeArt);
}

/** Rows of the figure from its middle to its soles, for the part each tile looks at. */
const DROP: Readonly<Record<LooksFigurePart, number>> = { hairKind: 20, beard: 18.5, shirtKind: 14.5, pantsKind: 12.5, shoesKind: 11.5, skin: 19 };
const isCloth = (part: LooksFigurePart): boolean => part === 'shirtKind' || part === 'pantsKind' || part === 'shoesKind';
/** What a tile shows: clothes and beards without the hair that would hang over them, skin and clothes without a beard. */
const tileLook = (looks: PlayerAppearanceSelection, part: LooksFigurePart, kind: string): PlayerAppearanceSelection =>
  ({ ...looks, ...((isCloth(part) || part === 'beard') && { hairKind: 'bald' }), ...((isCloth(part) || part === 'skin') && { beard: 'none' }), [part]: kind });
const tileScale = (part: LooksFigurePart, { width, height }: UiRect): number => {
  const small = Math.min(width, height);
  return isCloth(part) ? 3 : part === 'beard' ? small >= 56 ? 3 : 2 : part === 'skin' ? small >= 100 ? 5 : small >= 78 ? 4 : small >= 54 ? 3 : 2 : 2;
};
function edge(context: CanvasRenderingContext2D, r: UiRect, out: number, wide: number, ink: string): void {
  context.fillStyle = ink; const x = r.x - out, y = r.y - out, w = r.width + 2 * out, h = r.height + 2 * out;
  context.fillRect(x, y, w, wide); context.fillRect(x, y + h - wide, w, wide); context.fillRect(x, y, wide, h); context.fillRect(x + w - wide, y, wide, h);
}
export interface LooksMark { readonly chosen: boolean; readonly hovered: boolean; readonly focused: boolean }
/** One choice on paper: a card with a small figure that has it. */
export function paintLooksTile(context: CanvasRenderingContext2D, art: UiKitArt, figures: LooksFigures, r: UiRect, looks: PlayerAppearanceSelection, part: LooksFigurePart, kind: string, { chosen, hovered, focused }: LooksMark): void {
  paintUiSkin(context, art.skin.kit, 'card.sunk.paper', r);
  if (chosen || hovered) { context.fillStyle = chosen ? '#ffeec2' : '#f6dcae'; context.fillRect(r.x + 1, r.y + 1, r.width - 2, r.height - 2); }
  const scale = tileScale(part, r);
  context.save(); context.beginPath(); context.rect(r.x + 1, r.y + 1, r.width - 2, r.height - 2); context.clip();
  figures.person(context, `${part}:${kind}`, personLook(tileLook(looks, part, kind)), 'down', scale, r.x + Math.floor(r.width / 2), Math.round(r.y + r.height / 2 + DROP[part] * scale));
  context.restore();
  if (chosen) { edge(context, r, 1, 1, '#4a1f12'); edge(context, r, .5, 1, '#e8982e'); edge(context, r, 0, .5, '#ffe79a'); }
  if (focused) edge(context, r, 2, .5, '#96400f');
}
/** One choice that is only a colour: a round drop of it. */
export function paintLooksColour(context: CanvasRenderingContext2D, r: UiRect, looks: PlayerAppearanceSelection, part: LooksColourPart, kind: string, { chosen, hovered, focused }: LooksMark): void {
  const [dark, face, light] = lookColours(part, kind, looks), size = Math.min(r.width, r.height, 22) - (chosen ? 0 : 2), cx = r.x + r.width / 2, cy = r.y + r.height / 2;
  const disc = (radius: number, ink: string, dy = 0) => { context.fillStyle = ink; for (let y = -radius; y < radius; y += .5) { const half = Math.round(Math.sqrt(Math.max(0, radius * radius - (y + .25) ** 2)) * 2) / 2; if (half) context.fillRect(cx - half, cy + y + dy, half * 2, .5); } };
  if (chosen) { disc(size / 2 + 1, '#4a1f12'); disc(size / 2 + .5, '#e8982e'); disc(size / 2 - 1, '#ffe79a'); disc(size / 2 - 1.5, '#4a1f12'); } else disc(size / 2, hovered ? '#c47a30' : '#4a1f12');
  const inner = size / 2 - (chosen ? 2 : 1); disc(inner, dark); disc(inner - .5, face, -.5);
  context.fillStyle = light; context.fillRect(cx - inner * .45, cy - inner * .62, inner * .7, 1); context.fillRect(cx - inner * .55, cy - inner * .45, 1, inner * .35);
  if (focused) { const half = size / 2 + 2; context.fillStyle = '#96400f'; context.fillRect(cx - half, cy + half + .5, half * 2, .5); }
}
/** The mirror: warm light, a floor and the shadow the person stands on. Returns where the soles are. */
export function paintLooksMirror(context: CanvasRenderingContext2D, art: UiKitArt, r: UiRect, scale: number, person: (middle: number, foot: number) => void): void {
  paintUiSkin(context, art.skin.frame, 'thin', r);
  const i = { x: r.x + 4, y: r.y + 4, width: r.width - 8, height: r.height - 8 }, floor = Math.max(16, Math.round(i.height * .2)), middle = i.x + Math.floor(i.width / 2), soles = i.y + i.height - Math.round(floor * .55);
  context.save(); context.beginPath(); context.rect(i.x, i.y, i.width, i.height); context.clip();
  context.fillStyle = '#e9c68c'; context.fillRect(i.x, i.y, i.width, i.height);
  context.fillStyle = '#f1d6a2'; for (const [at, wide] of [[.12, 10], [.24, 3]] as const) for (let y = 0; y < i.height; y += .5) context.fillRect(i.x + i.width * (at + .62) - y * .35, i.y + y, wide, .5);
  context.fillStyle = '#d6a868'; context.fillRect(i.x, i.y + i.height - floor, i.width, floor); context.fillStyle = '#c08a5c'; context.fillRect(i.x, i.y + i.height - floor, i.width, .5);
  context.fillStyle = '#ab8358'; for (let y = -2 * scale; y <= 2 * scale; y += 1) { const half = Math.round(9 * scale * Math.sqrt(1 - (y / (2 * scale)) ** 2)); context.fillRect(middle - half, Math.round(soles + y * .8), 2 * half, 1); }
  person(middle, soles + Math.round(8.6 * scale)); context.restore();
}
