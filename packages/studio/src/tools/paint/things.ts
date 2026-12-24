import type { MapDocumentV3, MapPrefabDocumentV2 } from '@orchard/sim';

export const THING_KINDS = [
  { id: 'trees', name: 'Trees and plants', test: /^(tree|nature|crop)_|flower|bush|sprout|grass|mushroom|sedge|blossom/u }, { id: 'walls', name: 'Walls and fences', test: /fence|hedge|picket|gate|wall/u },
  { id: 'houses', name: 'Houses', test: /^(building|structure)_|house|barn|tower|cottage|roof|tent/u }, { id: 'lights', name: 'Lights', test: /lamp|lantern|torch|candle|brazier/u },
  { id: 'harbour', name: 'Harbour', test: /quay|boat|crane|net|buoy|dock|pier|crate|barrel|cargo/u }, { id: 'ground', name: 'Ground details', test: /^tile_/u }, { id: 'other', name: 'Furniture and more', test: /^/u },
] as const;
export type ThingKind = typeof THING_KINDS[number]['id'];
/** Whatever belongs to a harbour set stays together, its lamps and its walls too. */
const kindOf = (asset: string): ThingKind => /_harbour_/u.test(asset) ? 'harbour' : THING_KINDS.find(entry => entry.test.test(asset))!.id;
export interface Thing { readonly prefab: MapPrefabDocumentV2; readonly name: string; readonly kind: ThingKind; readonly count: number; /** Joins its neighbours by itself. */ readonly joins: boolean }

/** A name a person would say. Most things on the map only carry the name of their picture file. */
export function thingTitle(title: string, asset: string): string {
  if (!/_/u.test(title)) return `${title[0]?.toUpperCase() ?? ''}${title.slice(1)}`;
  const words: string[] = asset.replace(/^(tile|prop|tree|nature|building|structure|scenery|sign|vehicle|wildlife|crop)_/u, '').split('_').filter(word => !['cf', 'village', 'hearth', 'willow', 'join', 'mature', 'camp', 'idle', 'cinder', 'summit', 'furniture', 'detail', 'flow', 'boundary'].includes(word) && !/^(\d+|[a-z])$/u.test(word));
  // A lamp of the yard is a yard lamp, and a spruce that is young a young spruce.
  const front = words.findIndex(word => ['young', 'large', 'small', 'tall', 'wide', 'big', 'little'].includes(word)); if (front > 0) words.unshift(...words.splice(front, 1)); if (words[0] === 'lamp' && words.length > 1) words.push(words.shift()!);
  const name = (words.join(' ') || asset.replaceAll('_', ' ')).trim(); return `${name[0]?.toUpperCase() ?? ''}${name.slice(1)}`;
}
/** A thing that is not on this map, by its picture: a machine, a chest, a tent somebody puts up. */
export function drawnThing(asset: string): Thing {
  const visual = { kind: 'animation', name: 'base' } as const;
  return { name: thingTitle(asset, asset), kind: kindOf(asset), count: 0, joins: false, prefab: { schemaVersion: 2, kind: 'map_prefab', id: asset, title: asset, width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 0, assetRegistryRevision: '', tags: [], collection: null, behaviors: [], cells: [],
    placements: [{ id: asset, layer: 'objects', tileX: 0, tileY: 0, assetName: asset, visual, flipX: false, quarterTurns: 0 }] } as unknown as MapPrefabDocumentV2 };
}
/** Every thing the map knows, one entry a name, the most used first. */
export function mapThings(document: Pick<MapDocumentV3, 'prefabs' | 'objects'>): Thing[] {
  const counts = new Map<string, number>(); for (const { prefabId } of document.objects) counts.set(prefabId, (counts.get(prefabId) ?? 0) + 1);
  const byName = new Map<string, Thing>();
  for (const prefab of document.prefabs) {
    const asset = prefab.placements[0]?.assetName; if (!asset || asset.startsWith('tile_')) continue;
    const joins = prefab.tags.includes('studio.smart-family'), kind = joins ? 'walls' : kindOf(asset), count = counts.get(prefab.id) ?? 0, plain = joins ? prefab.title : thingTitle(prefab.title, asset);
    // Two pictures of the same thing are two things to choose from.
    let name = plain; for (let number = 2; !joins && byName.has(name) && byName.get(name)!.prefab.placements[0]?.assetName !== asset; number += 1) name = `${plain} ${number}`;
    const known = byName.get(name);
    if (known && (known.joins || !joins && known.count >= count)) { byName.set(name, { ...known, count: known.count + count }); continue; }
    byName.set(name, { prefab, name, kind, count: count + (known?.count ?? 0), joins });
  }
  return [...byName.values()].sort((a, b) => Number(b.joins) - Number(a.joins) || b.count - a.count || a.name.localeCompare(b.name));
}

const WORLD_THINGS: Readonly<Record<string, string>> = { fish_pool: 'A fishing spot', fallen_branch: 'A fallen branch', loose_stone: 'A loose stone', rock_large: 'A big rock', rock_basalt: 'A basalt rock', cactus: 'A cactus', homestead: 'A homestead', chest: 'A chest' };
/** What stands in the world itself, by the word for one of it. */
export function worldThingName(kind: string): string {
  if (WORLD_THINGS[kind]) return WORLD_THINGS[kind]!; const [first, ...rest] = kind.replace(/^.*:/u, '').split('_'), words = first === 'ore' ? `${rest.join(' ')} ore` : first === 'tree' ? `${rest.join(' ')} tree` : [first, ...rest].join(' ');
  return `${/^[aeiou]/u.test(words) ? 'An' : 'A'} ${words}`;
}
