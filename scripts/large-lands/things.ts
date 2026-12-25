/** What stands on the drafted ground of a zone: single trees in loose groves, stones and branches. Woods one cannot walk into belong to the ground itself. */
import type { MapDocumentV3 } from '@orchard/sim';
import { isLandResourceId, landResourceId } from '../../packages/world/src/content/lands.js';
import type { LandThing } from './land-chunks.js';
import type { WildLand } from '@orchard/sim/north-wild';
import { floorAt } from './floors.js';
import { noiseField } from './plan.js';

/** Trees of a land's look, the common ones more than once. */
const TREES: Readonly<Record<string, readonly string[]>> = {
  green: ['tree_oak', 'tree_oak', 'tree_birch', 'tree', 'tree', 'tree_apple'], swamp: ['tree', 'tree_oak'], jungle: ['tree_palm', 'tree'], desert: ['cactus', 'tree_acacia'], snow: ['tree_spruce'], volcanic: ['tree_ashwood'],
};
/** The wild that stands there already (`wild.ts`) makes the wood or the moor; between it grow a few trees to fell. */
const BESIDE: Readonly<Partial<Record<WildLand, readonly [trees: readonly string[], share: number]>>> = { wood: [['tree_ashwood', 'tree_birch', 'tree_ashwood'], .5], moor: [['tree_ashwood'], .12] };
/** Tiles between two trees whose tops would lie on each other, and how far things keep from ways, water, steps and hubs. */
const APART = 3, ROOM = 2;
/** Tiles a crown reaches north of its foot. */
const CROWN = 6;

/** `keep` are the hubs, with the tiles round them that stay free. Tiles are those of the land; ids are the land's own and go by place, so a later draft moves nothing that stayed. */
export function thingsOnLand(document: MapDocumentV3, spaceId: number, open: (tileX: number, tileY: number) => boolean, keep: readonly { readonly tileX: number; readonly tileY: number; readonly radius: number }[], wildAt: (tileX: number, tileY: number) => WildLand | null = () => null, seed = 1225): readonly LandThing[] {
  const { width, height, cells } = document, noise = noiseField(seed), taken = new Set<number>(), ways = new Set<number>(), shade = new Set<number>(), found: LandThing[] = [], grass = new Map<number, string>();
  const orchard = new Set<number>(), steps = new Set(document.transitions.flatMap(({ lowerTileX, lowerTileY, upperTileX, upperTileY }) => [lowerTileY * width + lowerTileX, upperTileY * width + upperTileX]));
  for (const [key, cell] of Object.entries(cells)) {
    if (cell.parts?.some(({ slot }) => slot.startsWith('path:')) === true) { const [x, y] = key.split(',').map(Number) as [number, number]; ways.add(y * width + x); }
    if (cell.surface === 'water' || cell.parts?.some(({ slot }) => slot.startsWith('path:') || slot.startsWith('forest')) === true) continue;
    const [x, y] = key.split(',').map(Number) as [number, number], land = cell.parts?.find((part) => part.slot === 'land') as { readonly family?: string } | undefined;
    if (floorAt(cell) === 'lawn') orchard.add(y * width + x);
    grass.set(y * width + x, cell.biome === 'beach' ? 'beach' : land?.family ?? 'green');
  }
  const free = (x: number, y: number): boolean => { const own = cells[`${x},${y}`]?.elevation ?? 0; for (let dy = -ROOM; dy <= ROOM; dy += 1) for (let dx = -ROOM; dx <= ROOM; dx += 1) { const at = (y + dy) * width + x + dx; if (!grass.has(at) || steps.has(at) || !open(x + dx, y + dy) || (cells[`${x + dx},${y + dy}`]?.elevation ?? 0) !== own) return false; } return true; };
  const put = (kind: string, x: number, y: number, apart: number) => { for (let dy = -apart; dy <= apart; dy += 1) for (let dx = -apart; dx <= apart; dx += 1) taken.add((y + dy) * width + x + dx); found.push({ id: landResourceId(spaceId, y * width + x), kind, tileX: x, tileY: y }); };
  // By place and not by a running dice: a change in one corner leaves the rest of the land as it was.
  const dice = (x: number, y: number, salt: number): number => { let h = Math.imul(x + salt * 7919, 374761393) ^ Math.imul(y - salt * 104729, 668265263) ^ seed; h = Math.imul(h ^ (h >>> 13), 1274126177); h = Math.imul(h ^ (h >>> 16), 1103515245); return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32; };
  // Nothing grows on or right beside what stands on the map.
  for (const { tileX, tileY, layer } of document.objects) for (let dy = -1; dy <= 1; dy += 1) for (let dx = layer === 'ground' ? 0 : -1; dx <= (layer === 'ground' ? 0 : 1); dx += 1) taken.add((tileY + dy) * width + tileX + dx);
  // No crown over a way, nor over what people come to see.
  for (const at of ways) for (let down = 2; down <= CROWN; down += 1) for (let dx = -2; dx <= 2; dx += 1) shade.add(at + down * width + dx);
  for (const { tileX, tileY, prefabId } of document.objects) if (/^north-(sight|toll)/u.test(prefabId)) for (let down = 1; down <= CROWN; down += 1) for (let dx = -4; dx <= 4; dx += 1) shade.add((tileY + down) * width + tileX + dx);
  for (let y = ROOM; y < height - ROOM; y += 1) for (let x = ROOM; x < width - ROOM; x += 1) {
    const look = grass.get(y * width + x); if (look === undefined || taken.has(y * width + x)) continue;
    if (keep.some(({ tileX, tileY, radius }) => Math.hypot(x - tileX, y - tileY) < radius)) continue;
    // An orchard stands in rows; here and there a tree is gone.
    if (orchard.has(y * width + x)) { if (x % 5 === y % 8 >> 2 && y % 4 === 0 && dice(x, y, 5) > .12 && free(x, y) && !shade.has(y * width + x)) put('tree_apple', x, y, 2); continue; }
    const grove = noise(x, y, 34) * .7 + noise(x, y, 11) * .3, chance = dice(x, y, 1), wild = wildAt(x, y), beside = wild === null ? undefined : BESIDE[wild], trees = beside?.[0] ?? TREES[look];
    if (trees !== undefined && chance < (grove > .22 ? .085 : grove > -.1 ? .014 : .002) * (beside?.[1] ?? 1)) { if (free(x, y) && !shade.has(y * width + x)) put(trees[Math.floor(dice(x, y, 2) * trees.length)]!, x, y, APART); }
    else if (look !== 'beach' && chance > .9984) { if (free(x, y)) put('rock_large', x, y, 2); }
    else if (chance > .9965 && chance < .9984) { if (free(x, y)) put(look === 'beach' || dice(x, y, 3) < .5 ? 'loose_stone' : 'fallen_branch', x, y, 1); }
  }
  if (found.some(({ id }) => !isLandResourceId(spaceId, BigInt(id)))) throw new Error('an id outside the land');
  return found;
}
