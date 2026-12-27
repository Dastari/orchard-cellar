/** The one large thing one comes to see in an area of a zone, laid on the drafted ground: as near to the middle of the area as there is room, never on a way, on water, over an edge or on a tile somebody needs. */
import { sightPieces } from '@orchard/sim/north-sights';
import type { NorthPiece } from '@orchard/sim/north-set';
import type { MapDocumentV3 } from '@orchard/sim';

type Feet = readonly (readonly [left: number, top: number, right: number, bottom: number])[];
export interface AreaSpot { readonly id: string; readonly tileX: number; readonly tileY: number }
export interface SightWork { readonly pieces: readonly { readonly piece: NorthPiece; readonly elevation: number }[]; readonly left: readonly string[] }

const S = 'prop_north_sight_', still = (asset: string, tileX: number, tileY: number, frameIndex = 0): NorthPiece => ({ asset, visual: { kind: 'variant', name: 'base', frameIndex }, tileX, tileY, layer: 'objects', solid: true });
const moving = (asset: string, tileX: number, tileY: number, name = 'base'): NorthPiece => ({ asset, visual: { kind: 'animation', name }, tileX, tileY, layer: 'objects', solid: true });
const middle = { tileX: 0, tileY: 0 };
/** Around the middle of the area. An area that is not here is its own sight: a lake, a path, a heath. */
const AREAS: Readonly<Record<string, readonly NorthPiece[]>> = {
  'area:tw_hollow': [moving(`${S}web`, 0, 0)],
  'area:tw_beams': [still('prop_north_stump_giant', -4, -2, 2), still('prop_north_stump_giant', 3, -3, 0), still('prop_north_stump_giant', 0, 2, 2), still('prop_north_stump_giant', 6, 2, 1), still('prop_north_trunk', -6, 3, 1), still('prop_north_trunk', 9, -1, 0)],
  'area:tw_pits': sightPieces('charcoal_pits', middle),
  'area:tw_roots': [still(`${S}leg_tree`, 0, 0)],
  'area:tw_span': [still(`${S}great_tree`, 0, 0)],
  'area:tw_antler': [moving(`${S}antler_tree`, -7, 0), moving(`${S}antler_tree`, 7, 2)],
  // Wide and not deep, as the hill it stands on; the ways run through it.
  'area:hm_ring': Array.from({ length: 13 }, (_, at) => still('prop_north_standing_stone', Math.round(Math.cos(at / 13 * 2 * Math.PI) * 9), Math.round(Math.sin(at / 13 * 2 * Math.PI) * 3.4), at * 3 % 5)),
  'area:hm_eyrie': [still(`${S}eyrie`, -4, 0), still(`${S}eyrie_empty`, 5, -3)],
  'area:hm_barrows': sightPieces('barrow_field', middle),
  'area:sh_beacon_cove': [moving('prop_north_beacon', 0, 0)],
  'area:sh_reed_lake': [still(`${S}leaning_birch`, 0, 0)],
  'area:sh_tin_downs': sightPieces('tin_scars', middle),
  'area:sh_wet_cove': sightPieces('lost_pier', middle),
  // What fell from the tower lies where it fell, most of it on one side, with brambles between.
  'area:sh_tower': [still(`${S}watch_tower`, 0, 0), ...([[-4, 1, 2], [-6, -1, 3], [-3, 3, 1], [-8, 2, 2], [5, 2, 3], [7, -1, 1]] as const).map(([x, y, frame]) => still('prop_north_fallen', x, y, frame)), ...([[-5, 2, 0], [-7, 0, 2], [4, 1, 4], [6, 1, 1], [-3, -1, 3]] as const).map(([x, y, frame]) => still('prop_north_bramble', x, y, frame)), still('prop_north_lying_stone', -6, 5)],
  'area:sh_clover': sightPieces('bee_field', middle),
  'area:sh_hazel': [still(`${S}hazel`, 0, 0)],
  'area:sh_boar_downs': sightPieces('ploughed_hill', middle),
  'area:lw_cuts': [still(`${S}peat_stack`, -4, 0), still(`${S}peat_stack`, 5, 3)],
  'area:lw_leeches': sightPieces('lily_pond', middle),
  'area:lw_mill': [moving(`${S}sunk_mill`, 0, 0)],
  'area:lw_lights': [moving(`${S}lantern_reed_tall`, -4, 0, 'on'), moving(`${S}lantern_reed`, 0, 2, 'on'), moving(`${S}lantern_reed_tall`, 5, 1, 'on')],
  'area:lw_road': sightPieces('drowned_lamps', middle),
  'area:lw_shelf': [still(`${S}gloves`, 0, 0)],
  'area:lw_eelweir': sightPieces('eel_avenue', middle),
  'area:dl_river': sightPieces('dry_harbour', middle),
  'area:dl_tomb': [still(`${S}nowhere_stair`, 0, 0)],
  'area:dl_pans': sightPieces('salt_pans', middle),
  'area:dl_noon': sightPieces('noon_ring', middle),
  'area:dl_buried': sightPieces('buried_caravan', middle),
  'area:sb_terraces': [moving(`${S}terrace_spout`, 0, 0)],
  'area:qc_bells': sightPieces('bell_wood', middle),
  'area:qc_market': [moving(`${S}tiny_market`, 0, 0, 'on')],
  'area:qc_parasol': sightPieces('seat_ring', middle),
  'area:ff_sulph': sightPieces('yellow_steps', middle),
  'area:ff_hood': sightPieces('slag_camp', middle),
  'area:lw2_lake': sightPieces('ice_holes', middle),
  'area:lw2_drowned': sightPieces('snowed_village', middle),
  'area:lw2_stag': sightPieces('stone_ring_snow', middle),
  'area:pw_crater': sightPieces('crystal_crater', middle),
  'area:pw_silver': sightPieces('silver_curtain', middle),
  'area:pw_place': [still(`${S}laid_table`, 0, 0)],
  'area:dn_road': sightPieces('white_road', middle),
  'area:dn_field': sightPieces('bell_mud', middle),
  'area:dn_fork': [still(`${S}mast_fork`, 0, 0)],
  'area:dn_coast': sightPieces('ice_town', middle),
};
/** Areas whose sight stands in the water, or lies on it; where the draft has no water near, it stands on the wet ground. */
const WET: ReadonlySet<string> = new Set(['area:sh_wet_cove', 'area:lw_leeches', 'area:lw_lights', 'area:lw_mill', 'area:lw_road', 'area:lw_eelweir']);
/** Areas whose sight runs through the rock itself. */
const VEINS: ReadonlySet<string> = new Set(['area:hm_crags']);

/** `feet` says where a piece stops people, in pixels from the middle of its foot; `needed` are tiles that somebody or something else stands on. All tiles are those of the document. */
export function sightsAt(document: MapDocumentV3, areas: readonly AreaSpot[], needed: readonly { readonly tileX: number; readonly tileY: number }[], feet: (asset: string) => Feet): SightWork {
  const pieces: { piece: NorthPiece; elevation: number }[] = [], left: string[] = [], { cells } = document, taken = new Set(needed.flatMap(({ tileX, tileY }) => [`${tileX},${tileY}`, `${tileX},${tileY + 1}`]));
  for (const { lowerTileX, lowerTileY, upperTileX, upperTileY } of document.transitions) { taken.add(`${lowerTileX},${lowerTileY}`); taken.add(`${upperTileX},${upperTileY}`); }
  const level = (x: number, y: number): number => cells[`${x},${y}`]?.elevation ?? 0;
  const open = (x: number, y: number, own: number, wet: boolean): boolean => { const cell = cells[`${x},${y}`]; return cell !== undefined && (cell.surface === 'water') === wet && cell.biome !== 'waterfall' && cell.collision !== 'force_block' && (cell.elevation ?? 0) === own && !taken.has(`${x},${y}`) && cell.parts?.some(({ slot }) => slot.startsWith('path:') || slot === 'water') !== true; };
  /** Its feet and a tile all round stand on open ground of one height. */
  const fits = ({ asset, tileX, tileY }: NorthPiece, own: number, wet: boolean): boolean => {
    const boxes = feet(asset).length === 0 ? [[-14, -12, 14, 0] as const] : feet(asset);
    for (const [l, t, r, b] of boxes) for (let y = Math.floor((t + 16) / 16) + tileY - 1; y <= Math.floor((b + 15) / 16) + tileY; y += 1) for (let x = Math.floor((l + 8) / 16) + tileX - 1; x <= Math.floor((r + 7) / 16) + tileX + 1; x += 1) if (!open(x, y, own, wet)) return false;
    return true;
  };
  for (const { id, tileX, tileY } of areas) {
    if (VEINS.has(id)) {
      let last = -99; for (let y = tileY - 14; y <= tileY + 14; y += 1) for (let x = tileX - 18; x <= tileX + 18; x += 1) if (level(x, y) - level(x, y + 1) === 2 && cells[`${x},${y + 1}`]?.surface !== 'water' && !taken.has(`${x},${y}`) && !taken.has(`${x},${y + 1}`) && Math.abs(x - last) > 2 + (x * 7 + y) % 4) { last = x; pieces.push({ piece: { ...moving(`${S}vein`, x, y, `v${(x + y) % 4}`), solid: false }, elevation: level(x, y + 1) }); }
      continue;
    }
    const plan = AREAS[id]; if (plan === undefined) continue;
    let laidOut = false; for (const wet of WET.has(id) ? [true, false] : [false]) {
    const spots: (readonly [number, number])[] = []; for (let dy = -16; dy <= 16; dy += 1) for (let dx = -16; dx <= 16; dx += 1) spots.push([dx, dy]); spots.sort(([ax, ay], [bx, by]) => ax * ax + ay * ay - bx * bx - by * by || ax - bx || ay - by);
    const at = (dx: number, dy: number): readonly NorthPiece[] => plan.map((piece) => ({ ...piece, tileX: tileX + dx + piece.tileX, tileY: tileY + dy + piece.tileY }));
    const way = (x: number, y: number): boolean => cells[`${x},${y}`]?.parts?.some(({ slot }) => slot.startsWith('path:')) === true, behind = ({ tileX: x, tileY: y }: NorthPiece): boolean => { for (let up = 1; up < 7; up += 1) for (const dx of [-3, 0, 3]) if (way(x + dx, y - up)) return true; return false; };
    const room = ([dx, dy]: readonly [number, number]): boolean => { const own = level(tileX + dx, tileY + dy); return at(dx, dy).every((piece) => fits(piece, own, wet)); };
    // Better a few tiles aside than in front of a way.
    const whole = spots.find((spot) => room(spot) && !at(...spot).some(behind)) ?? spots.find(room);
    // Where a way runs through it, a large sight may miss a piece or two.
    const missing = ([dx, dy]: readonly [number, number]): number => { const own = level(tileX + dx, tileY + dy); return at(dx, dy).filter((piece) => !fits(piece, own, wet)).length; }, spot = whole ?? [...spots].slice(0, 260).sort((a, b) => missing(a) - missing(b))[0]!;
    const own = level(tileX + spot[0], tileY + spot[1]), laid = at(...spot).filter((piece) => fits(piece, own, wet)); if (laid.length < plan.length * .5) continue;
    for (const piece of laid) pieces.push({ piece, elevation: own }); laidOut = true; break;
    }
    if (!laidOut) left.push(`${id} has no room for its sight`);
  }
  return { pieces, left };
}
