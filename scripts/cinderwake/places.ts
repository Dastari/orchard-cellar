/**
 * Two places of Cinderwake as facts on the map of the day: the Founders' gate on the summit and the ash shore in the south-east. Pure: reads and writes nothing.
 * Heights and tiles are those of the map, not of a picture: every level lifts the ground by one row.
 */
import { normalizeMapDocumentV3, type MapDocumentV3, type MapObjectInstance, type MapPrefabDocumentV2 } from '../../packages/sim/src/index.js';
import { key, readCinderGround, type Kind } from './ground.js';
import type { ArtEntry } from './mend.js';
import { reshape, type GroundChange } from './reshape.js';

/** What blocks and what covers, in game pixels from the foot of the piece. */
export interface PieceFacts { readonly name: string; readonly feet: readonly (readonly [number, number, number, number])[]; readonly height: number; readonly flat?: boolean; readonly light?: readonly [number, number, number] }
export interface Thing { readonly art: string; readonly at: readonly [x: number, y: number] }
export interface CinderPlace {
  readonly id: string; readonly label: string; readonly ground: GroundChange; readonly things: readonly Thing[];
  /** Tiles somebody on foot has to reach, and why. */
  readonly goals: readonly { readonly at: readonly [number, number]; readonly what: string }[];
}
type Edit = { kind?: Kind; level?: number; open?: true };
const box = (x0: number, y0: number, x1: number, y1: number, visit: (x: number, y: number) => void) => { for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) visit(x, y); };
const isPlant = (names: readonly string[]) => names.some(name => /blossom|shrub|sedge|crown|crystal|hot_columns|broad_pillar|column_cluster|standing_torch|cinder_fort|cinder_tower/u.test(name));

/** The middle of the keep, of its stairs and of the bridge. */
const MID = 721;
/** `south`: how many tiles further south the keep stands than the fortress of today. 0 keeps its place; the drawn plan has 8, which waits for the owner. */
export function foundersGate(south: number): CinderPlace {
  const top = 93 + south, front = 104 + south, yard = 114 + south, moat = yard + 3, tiles = new Map<string, Edit>(), paved = new Set<string>(), decks = new Set<string>();
  const set = (x: number, y: number, edit: Edit) => tiles.set(key(x, y), { ...tiles.get(key(x, y)), ...edit });
  // Under the fortress of today the ground itself is closed.
  box(711, 94, 731, 101, (x, y) => set(x, y, { open: true }));
  // Two terraces, the upper one for the keep. Their corners are cut off, and the upper one ends right behind the walls of the keep.
  box(MID - 13, top, MID + 13, yard, (x, y) => { const cut = Math.max(0, Math.abs(x - MID) - 10); if (y >= top + cut && y <= yard - cut) set(x, y, { level: 4 }); });
  box(MID - 10, top + 3, MID + 10, front, (x, y) => { const off = Math.abs(x - MID); if (y >= top + 5 && y <= front - Math.max(0, off - 8)) set(x, y, { level: 5 }); });
  // An arm of the western river runs round the front and ends in a pool.
  const flow = (x0: number, y0: number, x1: number, y1: number) => box(x0, y0, x1, y1, (x, y) => set(x, y, { kind: 'lava' }));
  flow(695, moat - 21 + (south === 0 ? 1 : 0), 705, moat - 17 + (south === 0 ? 1 : 0)); flow(701, moat - 17, 705, moat + 3); flow(701, moat, MID + (south === 0 ? 6 : 5), moat + 3); if (south === 0) flow(700, 104, 700, 104); // One tile of ash between two rivers would be too thin.
  box(701, moat, 702, moat + 3, (x, y) => { if (x - 701 + (moat + 3 - y) < 1) tiles.delete(key(x, y)); });
  // The way round the keep: between the yard and the eastern river there have to be two tiles of ground.
  box(734, 94, 736, south === 0 ? 105 : 107, (x, y) => set(x, y, { kind: 'ash', level: 3 }));
  // The bridge, and paving from the road to the stairs and up to the door.
  box(MID - 2, moat, MID + 2, moat + 3, (x, y) => { tiles.delete(key(x, y)); decks.add(key(x, y)); set(x, y, { kind: 'ash', level: 3 }); });
  box(MID - 2, moat + 4, MID + 2, moat + 6, (x, y) => paved.add(key(x, y)));
  if (south === 0) box(MID - 2, moat + 7, MID + 2, 126, (x, y) => paved.add(key(x, y)));
  box(705, south === 0 ? 124 : moat + 5, MID + 2, south === 0 ? 126 : moat + 6, (x, y) => paved.add(key(x, y))); box(705, 127, 707, 133, (x, y) => { if (y > moat + 4) paved.add(key(x, y)); });
  box(MID - 2, front + 2, MID + 2, yard, (x, y) => paved.add(key(x, y))); box(MID - 2, yard + 1, MID + 2, moat - 1, (x, y) => paved.add(key(x, y))); box(MID - 10, yard - 5, MID + 10, yard - 3, (x, y) => paved.add(key(x, y)));
  // In front of the bridge the summit needs three full rows of ground.
  if (south > 0) {
    box(697, 116, 700, 131, (x, y) => set(x, y, { level: 3 })); // Round the end of the arm.
    box(716, moat + 4, 724, moat + 7, (x, y) => set(x, y, { level: 3 }));
    // East of the yard and of the pool the summit was too narrow for a second cliff and for a way past them.
    ([[117, 737], [118, 737], [119, 737], [120, 737], [121, 736], [122, 736], [123, 736], [124, 736], [125, 735], [126, 734], [127, 733], [128, 733], [129, 732], [130, 731], [131, 730], [132, 728]] as const).forEach(([y, to]) => box(y > moat + 3 ? 724 : 727, y, to, y, (x, y) => set(x, y, tiles.get(key(x, y))?.level === undefined ? { level: 3 } : {})));
  }
  const window = (x: number, y: number) => x >= 699 && x <= 743 && y >= 90 && y <= 134;
  const foot = front - 2, y4 = (y: number) => yard - y;
  // Tall things stand on the yard, not at the foot of its cliff: the game paints higher ground over what stands in front of it (BUG-175).
  const things: Thing[] = [
    { art: 'founders_keep', at: [MID, foot] }, { art: 'brazier', at: [MID - 5, front] }, { art: 'brazier', at: [MID + 5, front] }, { art: 'chain', at: [MID - 7, front - 1] }, { art: 'chain', at: [MID + 6, front - 1] },
    { art: 'basalt_pillar_1', at: [MID - 4, yard] }, { art: 'basalt_pillar_2', at: [MID + 4, yard] }, { art: 'basalt_pillar_1', at: [MID - 4, moat + 4] }, { art: 'basalt_pillar_2', at: [MID + 4, moat + 4] }, { art: 'gate_deck', at: [MID, moat + 3] },
    { art: 'founder_statue', at: [MID - 4, y4(6)] }, { art: 'founder_broken', at: [MID + 4, y4(6)] },
    { art: 'door_sun', at: [MID - 11, y4(6)] }, { art: 'door_burnt', at: [MID - 9, y4(6)] }, { art: 'door_hand', at: [MID - 7, y4(6)] }, { art: 'door_tree', at: [MID - 11, y4(1)] }, { art: 'door_moon', at: [MID - 9, y4(1)] }, { art: 'door_ring', at: [MID - 7, y4(1)] },
    { art: 'crucible', at: [MID + 9, y4(6)] }, { art: 'gutter', at: [MID + 9, y4(6)] }, { art: 'key_mould', at: [MID + 9, y4(1)] }, { art: 'anvil', at: [MID + 6, y4(7)] }, { art: 'slag_heap', at: [MID + 11, y4(8)] },
    { art: 'iron_post', at: [MID - 4, yard + 2] }, { art: 'iron_post', at: [MID + 4, yard + 2] }, { art: 'columns_1', at: [MID - 11, top - 2] }, { art: 'columns_2', at: [MID + 9, top - 2] }, { art: 'blade', at: [MID + 6, moat + 4] }, { art: 'blade', at: [MID - 7, moat + 4] },
    { art: 'iron_post', at: [704, 133] }, { art: 'iron_post', at: [708, 133] },
  ];
  return {
    id: 'gate', label: "the Founders' gate", things,
    ground: { tiles, decks, paved, repave: window, stairs: [{ level: 5, left: MID - 2, width: 5, upper: front }, { level: 4, left: MID - 2, width: 5, upper: yard }],
      drop: ({ tileX: x, tileY: y, layer }, names) => layer !== 'ground' && window(x, y) && isPlant(names) && (names.some(name => /fort|tower|torch|hot_columns|broad_pillar/u.test(name)) || [0, 1, -1].some(dx => [0, 1, -1, -2].some(dy => { const at = key(x + dx, y + dy); return tiles.has(at) || paved.has(at) || decks.has(at); }))) },
    goals: [{ at: [MID, foot + 2], what: 'the door of the keep' }, { at: [MID, yard - 6], what: 'the middle of the yard' }, { at: [MID - 9, y4(3)], what: 'the six doors' }, { at: [MID + 9, y4(3)], what: 'the crucible' }, { at: [MID, moat + 1], what: 'the bridge' }, { at: [MID, top + 1], what: 'behind the keep' }, { at: [MID, 88], what: 'the shore of the lava lake' }, { at: [735, 112 + south], what: 'the east side of the summit' }],
  };
}

/** The middle of the causeway. */
const WAY = 750;
export function ashShore(): CinderPlace {
  const tiles = new Map<string, Edit>(), paved = new Set<string>(), set = (x: number, y: number, edit: Edit) => tiles.set(key(x, y), { ...tiles.get(key(x, y)), ...edit });
  // An even cliff behind the shore, with a stair of its own.
  box(741, 174, 755, 177, (x, y) => set(x, y, { level: y <= 175 ? 1 : 0 })); set(755, 178, { level: 0 });
  // A reef makes room for the arch.
  box(750, 209, 757, 213, (x, y) => set(x, y, { kind: 'sea' }));
  // The causeway and the small island at its end.
  box(WAY - 1, 198, WAY + 1, 212, (x, y) => set(x, y, { kind: 'ash', level: 0 }));
  box(WAY - 7, 211, WAY + 7, 219, (x, y) => { if (((x - WAY) / 6.4) ** 2 + ((y - 215) / 3.6) ** 2 < 1) set(x, y, { kind: 'ash', level: 0 }); });
  const things: Thing[] = [
    { art: 'sea_arch', at: [WAY, 208] }, { art: 'ledger', at: [WAY, 215] }, { art: 'wreck', at: [735, 206] },
    { art: 'iron_post', at: [WAY - 3, 197] }, { art: 'iron_post', at: [WAY + 3, 197] }, { art: 'iron_post', at: [WAY - 3, 214] }, { art: 'iron_post', at: [WAY + 3, 214] }, { art: 'brazier', at: [746, 178] }, { art: 'brazier', at: [751, 178] },
    { art: 'door_fish', at: [738, 197] }, { art: 'buried_house', at: [734, 193] }, { art: 'buried_chimney', at: [738, 192] }, { art: 'ash_heap', at: [739, 186] }, { art: 'ash_heap_small', at: [743, 187] }, { art: 'ash_heap', at: [736, 188] },
    { art: 'ash_cart', at: [754, 187] }, { art: 'shore_crates', at: [758, 185] }, { art: 'columns_1', at: [759, 188] }, { art: 'sea_columns_1', at: [760, 196] }, { art: 'sea_columns_2', at: [763, 203] }, { art: 'sea_columns_3', at: [765, 213] },
  ];
  return {
    id: 'shore', label: 'the ash shore', things,
    ground: { tiles, paved, stairs: [{ level: 1, left: 748, width: 2, upper: 175 }],
      drop: ({ tileX: x, tileY: y, id, layer }, names) => tiles.get(key(x, y))?.kind === 'sea' && !names.every(name => /swell/u.test(name)) || layer !== 'ground' && isPlant(names) && things.some(({ at: [a, b] }) => Math.abs(a - x) <= 2 && y <= b + 2 && y >= b - 3) || /skerr/u.test(id + names.join()) && [0, 1, -1].some(dx => [0, 1, -1].some(dy => tiles.has(key(x + dx, y + dy)))) },
    goals: [{ at: [748, 179], what: 'the foot of the stair' }, { at: [WAY, 207], what: 'under the arch' }, { at: [WAY, 217], what: 'the small island' }, { at: [735, 203], what: 'behind the wreck' }, { at: [735, 209], what: 'the beach in front of the wreck' }, { at: [742, 192], what: 'the buried house' }],
  };
}

/** The picture and the tiles its feet touch. The foot table of the content then says how much of a tile is closed. */
function prefabOf(name: string, art: ArtEntry, { feet, flat = false }: PieceFacts, assetRegistryRevision: string): MapPrefabDocumentV2 {
  const closed = new Set(feet.flatMap(([l, t, r, b]) => { const list: string[] = []; for (let y = Math.floor((t + 16) / 16); y <= Math.min(1, Math.floor((b + 15) / 16)); y += 1) for (let x = Math.floor((l + 8) / 16); x <= Math.floor((r + 7) / 16); x += 1) list.push(key(x, y)); return list; })), all = [...closed, '0,0'].map(tile => tile.split(',').map(Number) as [number, number]);
  const left = Math.min(...all.map(([x]) => x)), right = Math.max(...all.map(([x]) => x)), up = Math.min(...all.map(([, y]) => y)), down = Math.max(...all.map(([, y]) => y)), pivot = { tileX: -left, tileY: -up };
  return { schemaVersion: 2, kind: 'map_prefab', id: `cinderwake-place-${name.replaceAll('_', '-')}`, title: art.name, width: right - left + 1, height: down - up + 1, tileSize: 16, pivot, revision: 1, assetRegistryRevision, tags: ['authored.scenery'],
    collection: { id: 'cinderwake-places', label: 'Cinderwake places', color: '#c3401c' }, behaviors: [{ kind: 'static' }],
    placements: [{ id: 'visual', assetId: art.assetId, assetName: art.name, visual: { kind: 'state', name: 'base', frameIndex: 0 }, ...pivot, elevation: 0, layer: flat ? 'ground' : 'object', quarterTurns: 0, flipX: false }],
    cells: [...closed].map(tile => { const [x, y] = tile.split(',').map(Number) as [number, number]; return { id: `solid-${x - left}-${y - up}`, tileX: x - left, tileY: y - up, elevation: 0, collisionMask: 65535 }; }) };
}

export const placeMark = (id: string): string => `cinder-${id}-`;
export interface BuiltPlace { readonly document: MapDocumentV3; readonly cells: number; readonly dropped: readonly string[]; readonly things: number }
/** `pieces` say what a thing blocks; `artOf` finds its picture. */
export function buildPlace(map: MapDocumentV3, place: CinderPlace, pieces: Readonly<Record<string, PieceFacts>>, artOf: (piece: string) => ArtEntry, art: readonly ArtEntry[], assetRegistryRevision: string): BuiltPlace {
  const mark = placeMark(place.id); if (map.objects.some(({ id }) => id.startsWith(mark))) throw new Error(`${place.label} is already built`);
  const { document, cells, dropped } = reshape(map, place.ground, art, assetRegistryRevision), ground = readCinderGround(document), prefabs = new Map(document.prefabs.map(prefab => [prefab.id, prefab]));
  const objects = place.things.map(({ art: name, at: [tileX, tileY] }): MapObjectInstance => {
    const facts = pieces[name]; if (facts === undefined) throw new Error(`nothing is known of ${name}`); const made = prefabOf(name, artOf(name), facts, assetRegistryRevision), prefab = prefabs.get(made.id) ?? made; prefabs.set(made.id, prefab);
    return { id: `${mark}${name.replaceAll('_', '-')}-${tileX}-${tileY}`, prefabId: prefab.id, prefabRevision: prefab.revision, tileX, tileY, elevation: ground.level(tileX, tileY), layer: facts.flat === true ? 'ground' : 'objects', quarterTurns: 0, flipX: false, enabled: true };
  });
  return { document: normalizeMapDocumentV3({ ...document, prefabs: [...prefabs.values()], objects: [...document.objects, ...objects] }), cells, dropped, things: objects.length };
}
