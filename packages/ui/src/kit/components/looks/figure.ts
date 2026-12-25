import type { Direction } from '@orchard/sim';
import type { PlayerAppearanceSelection } from '@orchard/sim/appearance';
import { announceArt, artDetailVersion } from '../../../art-density.js';
import type { UiRect } from '../../../geometry.js';
import { bustLook, drawFigurePortrait, drawFigurePreview, figurePreview, LookHold, lookReady, personLook, prefetchLook, wardrobeArt, wardrobeFigures, type FigureReach, type WardrobeLook } from '../../../wardrobe/index.js';
import type { UiKitArt } from '../art.js';
import { paintUiSkin } from '../art.js';
import type { LooksChoices, LooksColourPart } from './choices.js';
import { lookColours } from './colours.js';
import type { LooksFigurePart } from './picker.js';

/** One person of the page, and which way they face. */
export interface LooksPerson { readonly look: WardrobeLook; readonly facing: Direction }
type People = ReadonlyMap<string, LooksPerson>;
interface Ready { readonly people: People; readonly coarse: boolean }
interface Group { wanted: People; key: string; /** The last people shown with all their fine art. */ shown: People | null; /** Since when all is here but the fine art. */ since: number | null; known: (Ready & { readonly version: number; readonly until: number }) | null }
/** How long people wait for their fine art when they could already be drawn without it. */
const PATIENCE_MS = 2500;
/** The figures of the book's Looks page, in groups that change together: the mirror is one, the pictures of a part are another. A group keeps
 * the looks it last showed until every sheet of the new ones is here (BUG-226), and it is drawn as a whole at one density, so no picture
 * stands coarse beside a fine one. */
export class LooksFigures {
  private readonly hold = new LookHold(wardrobeArt);
  private readonly groups = new Map<string, Group>();
  constructor(private readonly now: () => number = Date.now) {}
  /** Who stands in a group from now on. */
  dress(group: string, people: People): void {
    const key = JSON.stringify([...people]), known = this.groups.get(group);
    if (known === undefined) this.groups.set(group, { wanted: people, key, shown: null, since: null, known: null });
    else if (known.key !== key) { known.wanted = people; known.key = key; known.since = null; known.known = null; }
  }
  /** What to draw for a group now, and whether without its fine art. */
  private ready(group: Group): Ready {
    if (group.shown === group.wanted) return { people: group.wanted, coarse: false };
    // The same for every picture of the group, until art arrives or patience ends.
    if (group.known?.version === artDetailVersion() && this.now() < group.known.until) return group.known;
    const ready = this.look(group); group.known = { ...ready, version: artDetailVersion(), until: group.since === null ? Infinity : group.since + PATIENCE_MS + 1 };
    if (group.known.until <= this.now()) group.known = { ...group.known, until: Infinity };
    return ready;
  }
  private look(group: Group): Ready {
    // Asks for all of them, so they come side by side.
    const states = [...group.wanted.values()].map(({ look, facing }) => lookReady(look, wardrobeArt) ? figurePreview(wardrobeFigures, look, facing) : null);
    if (states.every(state => state?.fine === true)) { group.shown = group.wanted; return { people: group.wanted, coarse: false }; }
    const all = states.every(state => state !== null);
    if (all && group.since === null) { group.since = this.now(); if (group.shown !== null) setTimeout(announceArt, PATIENCE_MS + 1); }
    return group.shown !== null && !(all && this.now() - group.since! > PATIENCE_MS) ? { people: group.shown, coarse: false } : { people: group.wanted, coarse: true };
  }
  /** All of these groups are shown with their fine art. */
  settled(groups: readonly string[]): boolean { return groups.every(name => { const group = this.groups.get(name); if (group !== undefined) this.ready(group); return group !== undefined && group.shown === group.wanted; }); }
  /** Draws one of a group; `place` gets how far they reach. False while the art is missing. */
  draw(context: CanvasRenderingContext2D, name: string, who: string, place: (reach: FigureReach) => LooksStand): boolean {
    const group = this.groups.get(name); if (group === undefined) return false;
    const { people, coarse } = this.ready(group), person = people.get(who); if (person === undefined || !lookReady(person.look, wardrobeArt)) return false;
    const known = figurePreview(wardrobeFigures, person.look, person.facing); if (known === null) return false;
    const { scale, middle, foot } = place(known.reach);
    return drawFigurePreview(context, wardrobeFigures, person.look, person.facing, { x: middle - 16 * scale, y: foot - 40 * scale, width: 32 * scale, height: 40 * scale }, coarse);
  }
  face(context: CanvasRenderingContext2D, looks: PlayerAppearanceSelection, box: UiRect): boolean {
    const wanted = bustLook(personLook(looks)), look = this.hold.resolve('face', wanted);
    return lookReady(look, wardrobeArt) && drawFigurePortrait(context, wardrobeFigures, look, box);
  }
}
/** Fetches what the tiles of every tab need, so turning to another one shows them at once. */
export function prefetchLooks(looks: PlayerAppearanceSelection, choices: LooksChoices): void {
  for (const part of ['hairKind', 'beard', 'shirtKind', 'pantsKind', 'shoesKind'] as const) for (const { kind } of choices[part]) prefetchLook(personLook({ ...looks, [part]: kind }), wardrobeArt);
}

/** Where somebody stands: `scale` logical pixels to one of their own; row 48 of their picture is at `foot`, column 32 at `middle`. */
export interface LooksStand { readonly scale: number; readonly middle: number; readonly foot: number }
/** The rows of a person in which hair of any length grows, and how wide the widest is. The soles are at the end of them. */
export const LOOKS_HAIR = { top: 16.5, bottom: 40, wide: 17 } as const;
/** Rows of the figure from its middle to its soles, for the pictures that only show a part of it. */
const DROP: Readonly<Record<'beard' | 'shirtKind' | 'pantsKind' | 'shoesKind', number>> = { beard: 18.5, shirtKind: 14.5, pantsKind: 12.5, shoesKind: 11.5 };
const isCloth = (part: LooksFigurePart): boolean => part === 'shirtKind' || part === 'pantsKind' || part === 'shoesKind';
/** What a tile shows: clothes and beards without the hair that would hang over them, skin and clothes without a beard. */
const tileLook = (looks: PlayerAppearanceSelection, part: LooksFigurePart, kind: string): PlayerAppearanceSelection =>
  ({ ...looks, ...((isCloth(part) || part === 'beard') && { hairKind: 'bald' }), ...((isCloth(part) || part === 'skin') && { beard: 'none' }), [part]: kind });
/** Everybody in the pictures of one part. */
export const looksPeople = (looks: PlayerAppearanceSelection, part: LooksFigurePart, kinds: readonly string[]): People => new Map(kinds.map(kind => [kind, { look: personLook(tileLook(looks, part, kind)), facing: 'down' }]));
/** Clothes and beards are shown close up. Hair and skin show the whole person, as large as the tile allows, with no hair beyond its edge. */
export function standOnTile(part: LooksFigurePart, r: UiRect, reach: Pick<FigureReach, 'top' | 'left' | 'right'>): LooksStand {
  const centre = r.x + Math.floor(r.width / 2), small = Math.min(r.width, r.height);
  if (part !== 'hairKind' && part !== 'skin') { const scale = part !== 'beard' || small >= 56 ? 3 : 2; return { scale, middle: centre, foot: Math.round(r.y + r.height / 2 + DROP[part] * scale) }; }
  // All hair stands at one scale and on one line; the people of the skin pictures share their hair, so they are as large as that allows.
  const { left, right } = reach, { bottom } = LOOKS_HAIR, top = part === 'skin' ? reach.top - .5 : LOOKS_HAIR.top, wide = part === 'skin' ? left + right : LOOKS_HAIR.wide, high = r.height - 2, scale = Math.max(1, Math.floor(Math.min(high / (bottom - top), (r.width - 2) / wide)));
  const over = Math.max(0, r.x + 1 - (centre - left * scale)), past = Math.max(0, centre + right * scale - (r.x + r.width - 1));
  return { scale, middle: centre + over - past, foot: Math.floor(r.y + 1 + (high + (bottom - top) * scale) / 2) + (48 - bottom) * scale };
}
function edge(context: CanvasRenderingContext2D, r: UiRect, out: number, wide: number, ink: string): void {
  context.fillStyle = ink; const x = r.x - out, y = r.y - out, w = r.width + 2 * out, h = r.height + 2 * out;
  context.fillRect(x, y, w, wide); context.fillRect(x, y + h - wide, w, wide); context.fillRect(x, y, wide, h); context.fillRect(x + w - wide, y, wide, h);
}
export interface LooksMark { readonly chosen: boolean; readonly hovered: boolean; readonly focused: boolean }
/** One choice on paper: a card with a small figure that has it. */
export function paintLooksTile(context: CanvasRenderingContext2D, art: UiKitArt, figures: LooksFigures, r: UiRect, part: LooksFigurePart, kind: string, { chosen, hovered, focused }: LooksMark): void {
  paintUiSkin(context, art.skin.kit, 'card.sunk.paper', r);
  if (chosen || hovered) { context.fillStyle = chosen ? '#ffeec2' : '#f6dcae'; context.fillRect(r.x + 1, r.y + 1, r.width - 2, r.height - 2); }
  context.save(); context.beginPath(); context.rect(r.x + 1, r.y + 1, r.width - 2, r.height - 2); context.clip();
  figures.draw(context, part, kind, reach => standOnTile(part, r, reach));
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
/** Where somebody stands in the mirror, and how high its floor is. */
export function standInMirror(r: UiRect, scale: number): LooksStand & { readonly soles: number; readonly floor: number } {
  const high = r.height - 8, floor = Math.max(16, Math.round(high * .2)), soles = r.y + 4 + high - Math.round(floor * .55);
  return { scale, middle: r.x + 4 + Math.floor((r.width - 8) / 2), foot: soles + Math.round(8.6 * scale), soles, floor };
}
/** The mirror: warm light, a floor and the shadow the person stands on. */
export function paintLooksMirror(context: CanvasRenderingContext2D, art: UiKitArt, r: UiRect, scale: number, person: (middle: number, foot: number) => void): void {
  paintUiSkin(context, art.skin.frame, 'thin', r);
  const i = { x: r.x + 4, y: r.y + 4, width: r.width - 8, height: r.height - 8 }, { floor, middle, foot, soles } = standInMirror(r, scale);
  context.save(); context.beginPath(); context.rect(i.x, i.y, i.width, i.height); context.clip();
  context.fillStyle = '#e9c68c'; context.fillRect(i.x, i.y, i.width, i.height);
  context.fillStyle = '#f1d6a2'; for (const [at, wide] of [[.12, 10], [.24, 3]] as const) for (let y = 0; y < i.height; y += .5) context.fillRect(i.x + i.width * (at + .62) - y * .35, i.y + y, wide, .5);
  context.fillStyle = '#d6a868'; context.fillRect(i.x, i.y + i.height - floor, i.width, floor); context.fillStyle = '#c08a5c'; context.fillRect(i.x, i.y + i.height - floor, i.width, .5);
  context.fillStyle = '#ab8358'; for (let y = -2 * scale; y <= 2 * scale; y += 1) { const half = Math.round(9 * scale * Math.sqrt(1 - (y / (2 * scale)) ** 2)); context.fillRect(middle - half, Math.round(soles + y * .8), 2 * half, 1); }
  person(middle, foot); context.restore();
}
