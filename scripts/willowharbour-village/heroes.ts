/**
 * The hero places of Willowharbour (wiki: Roadmap/Willowharbour Heroes), each as a map change of its own.
 * A place is a list of facts in `heroes/<name>.json`; this makes the map from it. Pure: reads and writes nothing.
 * Whatever is swapped keeps its id, so doors, homes and an undo find it again.
 */
import { createHash } from 'node:crypto';
import { normalizeMapDocumentV3, objectBounds, PAVING_FAMILIES, type MapDocumentV3, type MapObjectInstance, type MapPrefabDocumentV2 } from '../../packages/sim/src/index.js';

type Tile = readonly [x: number, y: number];
export interface HeroFacts {
  readonly id: string; readonly label: string;
  /** First and last tile, x before y. Everything the place changes lies in here. */
  readonly window: readonly [number, number, number, number];
  /** Fingerprint of the ground the place was drawn on, `groundMark`. */
  readonly ground: string;
  /** Rows of tiles that get another height, as grass. */
  readonly heights: readonly (readonly [y: number, from: number, to: number, level: number])[];
  readonly stairs: readonly { readonly level: number; readonly left: number; readonly width: number; readonly upper: number }[];
  /** Rows of tiles with ground of a kind on them, stone, earth or a trodden way; `null` turns it into grass. Later rows win. */
  readonly paving: readonly (readonly [y: number, from: number, to: number, family: string | null])[];
  /** An old piece becomes a new one, on its tile or on another one. */
  readonly swaps: readonly { readonly was: string; readonly at: Tile; readonly art: string; readonly to?: Tile }[];
  readonly gone: readonly { readonly was: string; readonly at: Tile }[];
  readonly moved: readonly { readonly was: string; readonly at: Tile; readonly to: Tile }[];
  readonly things: readonly { readonly art: string; readonly at: Tile }[];
  /** Rows of tiles that become open sea; whatever stood on them has to be named above. */
  readonly water?: readonly (readonly [y: number, from: number, to: number])[];
  /** Pieces of a quay that lie on the ground, by the prefab the map already has (planks and piles come in several looks). */
  readonly laid?: readonly { readonly prefab: string; readonly at: Tile }[];
  /** Places somebody must be able to walk to: doors, stalls, stairs. */
  readonly goals: Readonly<Record<string, Tile>>;
}
/** One entry of packages/assets/generated/asset-registry.json. */
export interface HeroArt { readonly assetId: number; readonly name: string; readonly states: readonly string[]; readonly animations: Readonly<Record<string, unknown>>; readonly variants: Readonly<Record<string, unknown>> }
export interface HeroChange { readonly document: MapDocumentV3; readonly cells: number; readonly swapped: number; readonly added: number; readonly gone: number; readonly moved: number; readonly lifted: number }

/** What a brush writes with a family: stone under paving, earth under a yard, grass under a trodden way. Heights stay green. */
const under = (family: string | null, height: number) => { const kind = height > 0 ? undefined : PAVING_FAMILIES.find(({ id }) => id === family); return { surface: kind?.surface ?? 'grass', biome: kind?.biome ?? 'meadow' } as const; };
const key = (x: number, y: number): string => `${x},${y}`;
const row = ([y, from, to]: readonly [number, number, number, ...unknown[]]): Tile[] => Array.from({ length: to - from + 1 }, (_, i) => [from + i, y] as const);
const sorted = (value: unknown): unknown => Array.isArray(value) ? value.map(sorted) : value !== null && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : 1).map(([name, inner]) => [name, sorted(inner)])) : value;
/** Marks the ground of a place, one tile more on every side: somebody who worked there since must be asked. */
export function groundMark(map: Pick<MapDocumentV3, 'cells' | 'transitions'>, facts: Pick<HeroFacts, 'heights' | 'paving' | 'stairs' | 'water'>): string {
  const tiles = new Set([...facts.heights, ...facts.paving, ...facts.water ?? []].flatMap(row).flatMap(([x, y]) => [-1, 0, 1].flatMap(a => [-1, 0, 1].map(b => key(x + a, y + b)))));
  const stairs = map.transitions.filter(t => tiles.has(key(t.lowerTileX, t.lowerTileY)) || tiles.has(key(t.upperTileX, t.upperTileY))).map(t => JSON.stringify(sorted(t))).sort();
  return createHash('sha256').update(JSON.stringify([[...tiles].sort().map(tile => [tile, sorted(map.cells[tile] ?? null)]), stairs])).digest('hex').slice(0, 12);
}

/** The drawing with every tile that its feet touch. The foot table (`object-bounds.json`) then says how much of the tile blocks. */
function prefabOf(art: HeroArt, assetRegistryRevision: string): MapPrefabDocumentV2 {
  const feet = objectBounds(art.name)?.feet ?? [], left = Math.min(0, ...feet.map(([l]) => Math.floor((l + 8) / 16))), right = Math.max(0, ...feet.map(([, , r]) => Math.floor((r + 7) / 16))), up = Math.max(0, ...feet.map(([, t]) => Math.ceil(-t / 16) - 1)), pivot = { tileX: -left, tileY: up };
  const touched = new Set(feet.flatMap(([l, t, r, b]) => { const list: string[] = []; for (let y = Math.floor((t + 16) / 16); y <= Math.min(0, Math.floor((b + 15) / 16)); y += 1) for (let x = Math.floor((l + 8) / 16); x <= Math.floor((r + 7) / 16); x += 1) list.push(key(x + pivot.tileX, y + pivot.tileY)); return list; }));
  return {
    schemaVersion: 2, kind: 'map_prefab', id: `village-${art.name.replace(/^(prop|building)_willow_/u, 'willow-').replaceAll('_', '-')}`, title: art.name, width: right - left + 1, height: up + 1, tileSize: 16, pivot, revision: 1, assetRegistryRevision,
    tags: [art.name.startsWith('building_') ? 'authored.building' : 'authored.scenery', 'village'], collection: { id: 'willowharbour-village', label: 'Willowharbour village', color: '#d8b38a' }, behaviors: [{ kind: 'static' }],
    placements: [{ id: 'visual', assetId: art.assetId, assetName: art.name, visual: { kind: art.animations['base'] === undefined ? 'state' : 'animation', name: 'base', frameIndex: 0 }, ...pivot, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false }],
    cells: [...touched].map(tile => { const [tileX, tileY] = tile.split(',').map(Number) as [number, number]; return { id: `solid-${tileX}-${tileY}`, tileX, tileY, elevation: 0, collisionMask: 65535 }; }),
  };
}

/** Every drawing a place puts somewhere. */
const heroPieces = ({ swaps, things }: Pick<HeroFacts, 'swaps' | 'things'>): readonly string[] => [...new Set([...swaps, ...things].map(({ art }) => art))];
/** Those that were drawn for the hero places. The content has to know them; a fence, a tree or a barrel of the village stands on the map already. */
export const heroNews = (facts: Pick<HeroFacts, 'swaps' | 'things'>): readonly string[] => heroPieces(facts).filter(name => /^(?:building|prop)_willow_/u.test(name));

export function buildHero(map: MapDocumentV3, facts: HeroFacts, art: readonly HeroArt[], assetRegistryRevision: string): HeroChange {
  const refuse = (why: string): never => { throw new Error(`${facts.label}: ${why}`); }, [minX, minY, maxX, maxY] = facts.window, inside = ([x, y]: Tile) => x >= minX && x <= maxX && y >= minY && y <= maxY;
  const drawn = new Map(map.prefabs.map(prefab => [prefab.id, prefab.placements[0]?.assetName ?? ''])), pieces = heroPieces(facts);
  if (facts.swaps.some(({ art: name, at, to = at }) => map.objects.some(object => object.tileX === to[0] && object.tileY === to[1] && drawn.get(object.prefabId) === name))) refuse('is already built');
  const mark = groundMark(map, facts); if (mark !== facts.ground) refuse(`the ground is not the one it was drawn on (${mark}, expected ${facts.ground})`);
  const entries: readonly { readonly at: Tile; readonly to?: Tile }[] = [...facts.swaps, ...facts.gone, ...facts.moved, ...facts.things, ...facts.laid ?? []];
  for (const tile of entries.flatMap(({ at, to }) => to === undefined ? [at] : [at, to])) if (!inside(tile)) refuse(`${tile.join(',')} lies outside its window`);

  const cells = { ...map.cells }, changed = new Set<string>(), level = (x: number, y: number) => cells[key(x, y)]?.elevation ?? 0;
  const write = (x: number, y: number, height: number, family: string | null) => {
    const raised = height > 0 ? { elevation: height, cliffFamily: 'stone_1' as const } : {}, parts = family === null ? {} : { parts: [{ slot: 'surface' as const, family }] };
    cells[key(x, y)] = { ...raised, ...parts, ...under(family, height) }; changed.add(key(x, y));
  };
  const familyAt = (x: number, y: number) => cells[key(x, y)]?.parts?.find(part => part.slot === 'surface')?.family ?? null;
  for (const run of facts.heights) for (const [x, y] of row(run)) { if (cells[key(x, y)]?.surface === 'water') refuse(`${x},${y} is water and cannot rise`); write(x, y, run[3], familyAt(x, y)); }
  for (const run of facts.paving) for (const [x, y] of row(run)) write(x, y, level(x, y), run[3]);
  for (const run of facts.water ?? []) for (const [x, y] of row(run)) { if (level(x, y) !== 0) refuse(`${x},${y} lies too high for the sea`); cells[key(x, y)] = { surface: 'water', biome: 'water' }; changed.add(key(x, y)); }

  const known = new Map(map.prefabs.map(prefab => [prefab.id, prefab])), single = map.prefabs.filter(({ placements }) => placements.length === 1);
  // The map has some drawings in several kinds, with other feet: the kind that stands in this place already comes first.
  const here = new Set(map.objects.filter(({ tileX, tileY }) => inside([tileX, tileY])).map(({ prefabId }) => prefabId)), shown = new Map([...single, ...single.filter(({ id }) => here.has(id))].map(prefab => [prefab.placements[0]!.assetName, prefab])), prefabs = new Map(pieces.map(name => { const old = shown.get(name); if (old !== undefined) return [name, old] as const; const entry = art.find(piece => piece.name === name) ?? refuse(`run \`npm run assets:build\` first, ${name} is missing`); return [name, prefabOf(entry, assetRegistryRevision)] as const; }));
  const objects = new Map(map.objects.map(object => [object.id, object])), touched = new Set<string>();
  const find = (was: string, [x, y]: Tile): MapObjectInstance => {
    const found = map.objects.filter(object => object.tileX === x && object.tileY === y && drawn.get(object.prefabId) === was); if (found.length !== 1) refuse(`${found.length} pieces ${was} stand at ${x},${y}, not one`);
    const one = found[0]!; if (touched.has(one.id)) refuse(`${was} at ${x},${y} is named twice`); touched.add(one.id); return one;
  };
  const set = (base: Partial<MapObjectInstance> & Pick<MapObjectInstance, 'id'>, name: string, [tileX, tileY]: Tile) => { const prefab = prefabs.get(name)!; objects.set(base.id, { ...base, id: base.id, prefabId: prefab.id, prefabRevision: known.get(prefab.id)?.revision ?? prefab.revision, tileX, tileY, elevation: level(tileX, tileY), layer: 'objects', quarterTurns: 0, flipX: false, enabled: true }); };
  for (const { was, at, art: name, to = at } of facts.swaps) { const { id } = find(was, at); set({ id }, name, to); }
  for (const { was, at } of facts.gone) objects.delete(find(was, at).id);
  for (const { was, at, to } of facts.moved) { const old = find(was, at); objects.set(old.id, { ...old, tileX: to[0], tileY: to[1], elevation: level(...to) }); }
  for (const { art: name, at } of facts.things) { const id = `${prefabs.get(name)!.id}-${at[0]}-${at[1]}`; if (objects.has(id)) refuse(`${id} is already there`); set({ id }, name, at); }
  for (const { prefab, at: [tileX, tileY] } of facts.laid ?? []) {
    const old = known.get(prefab) ?? refuse(`the map has no ${prefab}`), id = `${prefab}-${tileX}-${tileY}`; if (objects.has(id)) refuse(`${id} is already there`);
    objects.set(id, { id, prefabId: old.id, prefabRevision: old.revision, tileX, tileY, elevation: level(tileX, tileY), layer: 'ground', quarterTurns: 0, flipX: false, enabled: true });
  }
  const drowned = new Set((facts.water ?? []).flatMap(row).map(tile => key(...tile))), laid = new Set((facts.laid ?? []).map(({ prefab, at }) => `${prefab}-${at.join('-')}`));
  for (const object of objects.values()) if (drowned.has(key(object.tileX, object.tileY)) && !touched.has(object.id) && !laid.has(object.id)) refuse(`${drawn.get(object.prefabId) ?? object.id} at ${object.tileX},${object.tileY} would stand in the sea`);
  // What stands on ground that rose goes up with it.
  let lifted = 0; const rose = new Set(facts.heights.flatMap(row).map(tile => key(...tile)));
  for (const object of objects.values()) if (!touched.has(object.id) && rose.has(key(object.tileX, object.tileY)) && object.elevation !== level(object.tileX, object.tileY)) { objects.set(object.id, { ...object, elevation: level(object.tileX, object.tileY) }); lifted += 1; }

  const stairs = facts.stairs.flatMap(({ level: contourLevel, left, width, upper }) => Array.from({ length: width }, (_, i) => ({ contourLevel, kind: 'slope' as const, direction: 'up' as const, lowerTileX: left + i, lowerTileY: upper + 1, upperTileX: left + i, upperTileY: upper })));
  const document = normalizeMapDocumentV3({ ...map, cells, transitions: [...map.transitions, ...stairs], prefabs: [...map.prefabs, ...[...prefabs.values()].filter(({ id }) => !known.has(id))], objects: [...objects.values()] });
  return { document, cells: changed.size, swapped: facts.swaps.length, added: facts.things.length + (facts.laid?.length ?? 0), gone: facts.gone.length, moved: facts.moved.length, lifted };
}
