import type { SkillNodeDefinition } from '@orchard/sim';
import type { UiFrameStyle } from '../../skin/frame-styles.js';
import { hearthWidth, type HearthFace } from '../../../hearth-font.js';
import { SKILL_ROAD_PLACES, type SkillRoadId, type SkillRoadPlaces } from './road-places.js';

/** The parts of the skill window that are not skill data: the order of the tracks, what each is made of, its lanes and its
 * roads. All measures here are art px (half a logical pixel), as the approved drawings have them. */

export type SkillLinkKind = 'chain' | 'light' | 'vine' | 'road' | 'rope' | 'pipe';
export type SkillMetal = 'iron' | 'rune' | 'oak' | 'wood' | 'copper';
export interface SkillTrackLook {
  readonly name: string; readonly frame: UiFrameStyle; readonly well: 'iron' | 'oak' | 'rune' | 'stone' | 'wood';
  readonly metal: SkillMetal; readonly link: SkillLinkKind;
  /** Dark, middle and light of the jewels on the end of a branch. */
  readonly gem: readonly [string, string, string];
}
/** Tracks in the order of their tabs. A track shows as soon as its skills are in the data. */
export const SKILL_TRACK_LOOKS: Readonly<Record<string, SkillTrackLook>> = {
  combat: { name: 'Combat', frame: 'war', well: 'iron', metal: 'iron', link: 'chain', gem: ['#7c1a2a', '#d83c3c', '#ffa890'] },
  magic: { name: 'Magic', frame: 'arcane', well: 'rune', metal: 'rune', link: 'light', gem: ['#5420a8', '#a35bec', '#f0d6ff'] },
  farming: { name: 'Farming', frame: 'crate', well: 'wood', metal: 'oak', link: 'vine', gem: ['#1f7a45', '#4fb552', '#d0ff9a'] },
  explorer: { name: 'Journeyman', frame: 'window', well: 'wood', metal: 'wood', link: 'road', gem: ['#0f5a6c', '#27a9b8', '#a8f4ec'] },
  industry: { name: 'Industry', frame: 'forge', well: 'iron', metal: 'copper', link: 'pipe', gem: ['#8a4a10', '#f0962a', '#ffe08a'] },
};
export const skillTrackLook = (track: string): SkillTrackLook => SKILL_TRACK_LOOKS[track] ?? SKILL_TRACK_LOOKS['explorer']!;
export function skillTracksOf(nodes: readonly SkillNodeDefinition[]): readonly string[] {
  const known = new Set<string>(nodes.map(node => node.track)), order = Object.keys(SKILL_TRACK_LOOKS);
  return [...order.filter(track => known.has(track)), ...[...known].filter(track => !order.includes(track))];
}

/** `later`: a trade that is planned but has no skills yet stays visible, with the ranks it will hold (Roadmap/Journeyman Tree). */
export interface SkillLane { readonly id: string; readonly name: string; readonly later?: { readonly ranks: number; readonly picture: number } }
const LANES: Readonly<Record<string, readonly SkillLane[]>> = {
  combat: [{ id: 'bow', name: 'Bow' }, { id: 'blade', name: 'Blade' }, { id: 'guard', name: 'Guard' }],
  magic: [{ id: 'fire', name: 'Fire' }, { id: 'storm', name: 'Storm' }, { id: 'rain', name: 'Rain' }, { id: 'wisp', name: 'Light' }, { id: 'ways', name: 'Ways' }],
  farming: [{ id: 'farming', name: 'Fields' }, { id: 'woodcutting', name: 'Woods' }, { id: 'fishing', name: 'Water' }, { id: 'animal_husbandry', name: 'Animals' }, { id: 'mining', name: 'Mine' }],
  explorer: [{ id: 'way', name: 'Wayfaring' }, { id: 'sailing', name: 'Sailing' },
    { id: 'smithing', name: 'Smithing', later: { ranks: 18, picture: 0 } }, { id: 'leather', name: 'Leather', later: { ranks: 13, picture: 1 } },
    { id: 'tailor', name: 'Tailoring', later: { ranks: 13, picture: 2 } }, { id: 'wood', name: 'Woodwork', later: { ranks: 12, picture: 3 } },
    { id: 'jewel', name: 'Jewels', later: { ranks: 11, picture: 4 } }],
  industry: [{ id: 'works', name: 'Works' }, { id: 'rail', name: 'Belts and rail' }, { id: 'power', name: 'Power' }, { id: 'fire', name: 'Fire' }, { id: 'liquids', name: 'Liquids' }],
};
const LANE_OF: Readonly<Record<string, string>> = Object.fromEntries(Object.entries({
  bow: ['archery_basics', 'steady_draw', 'critical_eye', 'piercing_shot', 'multishot', 'perfect_volley', 'hunters_stride'],
  blade: ['blade_training', 'quick_recovery', 'power_swing', 'blade_dancer'],
  guard: ['battle_conditioning', 'weapon_arts', 'shield_discipline', 'battle_hardened', 'soft_step'],
  works: ['ind_crank', 'ind_eye', 'ind_oil', 'ind_gears', 'ind_pattern', 'ind_engineer'], rail: ['ind_belt', 'ind_flow', 'ind_timetable'],
  power: ['ind_wind', 'ind_steam', 'ind_night'], fire: ['ind_stoker', 'ind_bellows', 'ind_pour', 'ind_foundry'],
  liquids: ['ind_cooper', 'ind_joints', 'ind_still'],
}).flatMap(([lane, ids]) => ids.map(id => [id, lane])));
const TRADE_LANES: Readonly<Record<string, string>> = { smithing: 'smithing', leather: 'leather', tailoring: 'tailor', woodwork: 'wood', jewels: 'jewel' };
/** Which part of its track a skill belongs to; the root belongs to all of them. */
export function skillLaneOf(node: SkillNodeDefinition): string | null {
  if (node.root) return null;
  const listed = LANE_OF[node.id]; if (listed) return listed;
  if (node.track === 'magic') return node.id.split('_')[1] ?? 'fire';
  if (node.track === 'farming') return node.specialization ?? 'farming';
  if (node.track === 'explorer') return TRADE_LANES[node.specialization ?? ''] ?? (node.id.startsWith('sail_') ? 'sailing' : 'way');
  return LANES[node.track]?.[0]?.id ?? 'all';
}
/** The lanes of a track that have skills in the data, and the trades that come later. */
export function skillLanesOf(track: string, nodes: readonly SkillNodeDefinition[]): readonly SkillLane[] {
  const used = new Set(nodes.filter(node => node.track === track).map(skillLaneOf));
  return (LANES[track] ?? []).flatMap(lane => used.has(lane.id) ? [{ id: lane.id, name: lane.name }] : lane.later ? [lane] : []);
}

/** `step`: a small step with ranks. `major`: a skill of its own. `cap`: the end of a branch. */
export type SkillKind = 'root' | 'step' | 'major' | 'cap';
const CAPS = new Set(['perfect_volley', 'blade_dancer', 'horizon_chaser', 'cartographer', 'harvest_festival', 'mother_lode', 'ore_mapping', 'master_angler', 'master_forester',
  'herd_keeper', 'hive_keeper', 'leather_nothing_wasted', 'tailor_master_weaver', 'jewel_brilliant_cut', 'wood_fine_grain', 'smith_masterwork', 'ind_foundry', 'ind_night', 'ind_still', 'ind_engineer', 'sail_captain', 'magic_fire_flame_wall', 'magic_storm_thunderhead', 'magic_wisp_daybreak', 'magic_rain_harvest_moon']);
/** The skills that teach a spell stand on a square plate, however many ranks they have. */
const SPELLS = new Set(['fire_mastery', 'fire_kindle', 'storm_spark', 'rain_mastery', 'rain_quicken', 'rain_frost_shard', 'wisp_mastery', 'wisp_mend',
  'fire_flame_burst', 'fire_ember_storm', 'storm_thunderclap', 'storm_chain_lightning', 'storm_charge', 'rain_ice_path', 'rain_root_snare', 'wisp_ward', 'ways_hearth', 'ways_mark', 'ways_blink', 'ways_portal'].map(id => `magic_${id}`));
export function skillKindOf(node: SkillNodeDefinition): SkillKind {
  return node.root ? 'root' : CAPS.has(node.id) ? 'cap' : SPELLS.has(node.id) || node.maxRank === 1 && (node.pointCost > 1 || node.id === 'ind_eye') ? 'major' : 'step';
}
export const skillLevelOf = (node: SkillNodeDefinition): number => Math.max(1, node.requiresLevel ?? 0);

// ---------- measures of plates and names ----------
export interface SkillPlateSize { readonly r: number; readonly icon: 32 | 64; readonly rim: number; /** Points of a star. */ readonly d?: number }
const SIZE: Readonly<Record<SkillKind, SkillPlateSize>> = { step: { r: 26, icon: 32, rim: 7 }, major: { r: 40, icon: 64, rim: 9 }, cap: { r: 41, d: 61, icon: 64, rim: 9 }, root: { r: 40, icon: 64, rim: 9 } };
const SMALL: Readonly<Record<SkillKind, SkillPlateSize>> = { step: SIZE.step, major: { r: 27, icon: 32, rim: 7 }, cap: { r: 27, d: 41, icon: 32, rim: 7 }, root: { r: 33, icon: 32, rim: 7 } };
export const skillPlateSize = (kind: SkillKind, small = false): SkillPlateSize => (small ? SMALL : SIZE)[kind];
export interface ArtBox { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
/** A plate with its ranks or lock below and its seal. */
export function skillPlateBox(kind: SkillKind, small: boolean, x: number, y: number): ArtBox {
  const size = skillPlateSize(kind, small), out = (size.d ?? size.r) + 2, below = Math.max(out, size.r + (size.d ? 16 : 11));
  return { x: x - out, y: y - out, w: out * 2, h: out + below };
}
export const skillNameFace = (small: boolean): HearthFace => small ? 'small' : 'bold';
export const skillNameLine = (small: boolean): number => small ? 12 : 15;
function wrapArt(text: string, width: number, face: HearthFace): readonly string[] {
  const lines: string[] = []; let line = '';
  for (const word of text.split(' ')) { const next = line ? `${line} ${word}` : word; if (line && hearthWidth(next, face) > width) { lines.push(line); line = word; } else line = next; }
  return [...lines, line];
}
/** The lines of a name and their box above or below its plate. */
export function skillNameBox(name: string, kind: SkillKind, small: boolean, x: number, y: number, side: 't' | 'b'): ArtBox & { readonly lines: readonly string[] } {
  const size = skillPlateSize(kind, small), face = skillNameFace(small), lines = wrapArt(name, small || kind === 'root' ? 104 : 160, face);
  const w = Math.max(...lines.map(line => hearthWidth(line, face))), h = lines.length * skillNameLine(small) - 3;
  const top = side === 't' ? y - (size.d ?? size.r) - 7 - h : kind === 'root' ? y + size.r + 7 : size.d ? Math.max(y + size.r + 20, y + size.d - 14) : y + size.r + 15;
  return { x: x - w / 2, y: top, w, h, lines };
}
const BEND = [[.5, .5], [.12, .8], [.8, .12], [.05, .95], [.95, .05]] as const;
export type ArtPoint = readonly [x: number, y: number];
/** A link is one soft curve from the middle of a plate to the middle of the next. */
export function skillCurve(from: ArtPoint, to: ArtPoint, bend = 0, steps = 80): readonly ArtPoint[] {
  const [x0, y0] = from, [x1, y1] = to, [early, late] = BEND[bend] ?? BEND[0], a = x0 + (x1 - x0) * early, b = x1 - (x1 - x0) * late;
  return Array.from({ length: steps + 1 }, (_, index) => { const t = index / steps, u = 1 - t, q = 3 * u * u * t, r = 3 * u * t * t;
    return [u ** 3 * x0 + q * a + r * b + t ** 3 * x1, u ** 3 * y0 + q * y0 + r * y1 + t ** 3 * y1] as const; });
}

// ---------- the road ----------
export interface SkillRoadPlace { readonly node: SkillNodeDefinition; readonly kind: SkillKind; readonly x: number; readonly y: number; readonly side: 't' | 'b' }
export interface SkillRoadLink {
  readonly from: string; readonly to: string; readonly bend: number;
  /** One end is a skill that comes later. The way leads through it, so the link shows how far the skills on both sides of it are. */ readonly carries?: readonly (readonly [string, string])[];
}
export interface SkillRoad {
  readonly id: SkillRoadId; readonly land: string; readonly small: boolean; readonly width: number; readonly height: number; readonly lanes: readonly string[]; readonly link: SkillLinkKind;
  readonly columns: SkillRoadPlaces['columns']; readonly places: ReadonlyMap<string, SkillRoadPlace>; readonly links: readonly SkillRoadLink[];
}
export const skillLinkKey = (a: string, b: string): string => a < b ? `${a}|${b}` : `${b}|${a}`;
/** The roads of a track that have a skill to show, in the order of its lanes. */
export function skillRoadIds(track: string, nodes: readonly SkillNodeDefinition[]): readonly SkillRoadId[] {
  const lanes = new Set(nodes.filter(node => node.track === track).map(skillLaneOf));
  return (Object.keys(SKILL_ROAD_PLACES) as SkillRoadId[]).filter(id => SKILL_ROAD_PLACES[id].track === track && SKILL_ROAD_PLACES[id].lanes.some(lane => lanes.has(lane)));
}
export function skillRoadOfLane(track: string, lane: string, nodes: readonly SkillNodeDefinition[]): SkillRoadId | null {
  const ids = skillRoadIds(track, nodes);
  return ids.find(id => (SKILL_ROAD_PLACES[id].lanes as readonly string[]).includes(lane)) ?? ids[0] ?? null;
}
const apart = (a: ArtBox, b: ArtBox, gap: number): number => {
  const x = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) + gap, y = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) + gap;
  return x > 0 && y > 0 ? Math.min(x, y) : 0;
};
/** Puts the skills of a road on its land. A skill the drawing does not know yet (new content) takes the freest spot in the strip of its level;
 * a level beyond the last strip gets a strip of its own, and the road grows longer. `authored`: the skills as the data links them. The skills
 * players can use may be linked past one that comes later; such a link is not drawn, the ones to the skill between them carry it. */
export function placeSkillRoad(id: SkillRoadId, nodes: readonly SkillNodeDefinition[], authored: readonly SkillNodeDefinition[] = nodes): SkillRoad {
  const drawn: SkillRoadPlaces = SKILL_ROAD_PLACES[id], here = nodes.filter(node => node.track === drawn.track && (node.root || drawn.lanes.includes(skillLaneOf(node) ?? '')));
  const places = new Map<string, SkillRoadPlace>(), columns = drawn.columns.map(column => [...column] as [number, number, number]);
  let width = drawn.width;
  for (const node of here) { const at = drawn.at[node.id]; if (at) places.set(node.id, { node, kind: skillKindOf(node), x: at[0], y: at[1], side: at[2] }); }
  for (const node of here.filter(node => !places.has(node.id)).sort((a, b) => skillLevelOf(a) - skillLevelOf(b))) {
    const level = skillLevelOf(node), kind = skillKindOf(node);
    if (level > columns.at(-1)![0]) { columns.push([level, width, width + 178]); width += 178; }
    const [, from, to] = columns.findLast(column => column[0] <= level) ?? columns[0]!, taken = [...places.values()].flatMap(place => [
      skillPlateBox(place.kind, drawn.small, place.x, place.y), skillNameBox(place.node.name, place.kind, drawn.small, place.x, place.y, place.side)]);
    let best: SkillRoadPlace | null = null, least = Infinity;
    for (let y = 92; y <= drawn.height - 76; y += 12) for (let x = from + 20; x <= to - 20; x += 14) {
      const plate = skillPlateBox(kind, drawn.small, x, y), name = skillNameBox(node.name, kind, drawn.small, x, y, 'b');
      const out = Math.max(0, name.x + name.w - width) + Math.max(0, -name.x), cost = taken.reduce((sum, box) => sum + apart(plate, box, 10) + apart(name, box, 10), out * 4) + Math.abs(y - drawn.height / 2) * .001;
      if (cost < least) { least = cost; best = { node, kind, x, y, side: 'b' }; }
    }
    if (best) places.set(node.id, best);
  }
  const drawnLinks = new Set(authored.flatMap(node => node.connects.map(other => skillLinkKey(node.id, other)))), carried = new Map<string, (readonly [string, string])[]>();
  const between = (a: string, b: string) => drawnLinks.has(skillLinkKey(a, b)) ? undefined : [...places.keys()].find(other => drawnLinks.has(skillLinkKey(a, other)) && drawnLinks.has(skillLinkKey(other, b)));
  const links: SkillRoadLink[] = [], seen = new Set<string>();
  for (const { node } of places.values()) for (const other of node.connects) {
    const target = places.get(other), key = skillLinkKey(node.id, other); if (!target || seen.has(key)) continue;
    seen.add(key); const middle = between(node.id, other);
    if (middle) { for (const end of [node.id, other]) { const part = skillLinkKey(end, middle); carried.set(part, [...carried.get(part) ?? [], [node.id, other]]); } continue; }
    const start = places.get(node.id)!, forward = start.x <= target.x;
    links.push({ from: forward ? node.id : other, to: forward ? other : node.id, bend: drawn.bend[key] ?? 0 });
  }
  return { id, land: drawn.land ?? id, small: drawn.small, width, height: drawn.height, lanes: drawn.lanes, link: id === 'sailing' ? 'rope' : skillTrackLook(drawn.track).link, columns, places,
    links: links.map(link => { const carries = carried.get(skillLinkKey(link.from, link.to)); return carries ? { ...link, carries } : link; }) };
}

/** The small picture of a skill at work. One for each kind of work; new skills borrow the one of their lane. */
const SPELL_SCENES = { fire: 'firebolt', fire_kindle: 'spell-kindle', storm: 'spell-spark', rain: 'spell-rain', rain_quicken: 'spell-quicken-growth', rain_frost_shard: 'spell-frost-shard', wisp: 'spell-wisp', wisp_mend: 'spell-mend',
  fire_flame_burst: 'spell-flame-burst', fire_flame_wall: 'spell-flame-wall', fire_ember_storm: 'spell-flame-burst', storm_charge: 'spell-charge', rain_ice_path: 'spell-ice-path', rain_harvest_moon: 'spell-harvest-moon', storm_thunderclap: 'spell-thunderclap', storm_chain_lightning: 'spell-spark', storm_thunderhead: 'spell-thunderhead', rain_root_snare: 'spell-root-snare', wisp_ward: 'spell-ward', wisp_daybreak: 'spell-daybreak', ways: 'spell-hearth-recall', ways_mark: 'spell-recall', ways_blink: 'spell-blink', ways_portal: 'spell-portal' } as const;
export type SkillScene = typeof SPELL_SCENES[keyof typeof SPELL_SCENES] | 'archery' | 'volley' | 'duel' | 'harvest' | 'mining' | 'leap' | 'sails' | 'furnace';
export function skillSceneOf(node: SkillNodeDefinition): SkillScene {
  const lane = skillLaneOf(node);
  if (node.id === 'multishot' || node.id === 'perfect_volley') return 'volley';
  if (lane === 'bow') return 'archery';
  if (node.track === 'combat') return 'duel';
  if (node.track === 'magic') { const scenes: Readonly<Record<string, SkillScene>> = SPELL_SCENES; return scenes[node.id.replace('magic_', '')] ?? scenes[lane ?? 'fire'] ?? 'firebolt'; }
  if ((node.track as string) === 'industry') return 'furnace';
  if (node.track === 'explorer') return lane === 'sailing' ? 'sails' : 'leap';
  return lane === 'mining' ? 'mining' : 'harvest';
}
