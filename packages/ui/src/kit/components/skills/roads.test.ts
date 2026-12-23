import { SKILL_NODE_DEFINITIONS, type SkillNodeDefinition } from '@orchard/sim';
import { skillExperienceForLevel } from '@orchard/sim/skill-trees';
import { describe, expect, it } from 'vitest';
import type { SkillTreeModel } from '../../../skill-tree-ui.js';
import { SKILL_ROAD_PLACES, type SkillRoadId } from './road-places.js';
import { skillRoadLinkState } from './road.js';
import { readSkillTrack, skillNodesOf } from './state.js';
import { placeSkillRoad, skillCurve, skillLaneOf, skillLanesOf, skillLevelOf, skillLinkKey, skillNameBox, skillPlateBox, skillPlateSize, skillRoadIds, skillTracksOf, type ArtBox, type SkillRoad } from './roads.js';

const nodes = SKILL_NODE_DEFINITIONS, tracks = skillTracksOf(nodes), roads = tracks.flatMap(track => skillRoadIds(track, nodes));
const over = (a: ArtBox, b: ArtBox, gap: number) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) + gap > 0 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) + gap > 0;
type Point = readonly [number, number];
const side = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
/** Everything that touches something it should not. */
function faults(road: SkillRoad): { readonly faults: readonly string[]; readonly crossings: readonly string[] } {
  const found: string[] = [], crossings: string[] = [], places = [...road.places.values()];
  const plate = new Map(places.map(p => [p.node.id, skillPlateBox(p.kind, road.small, p.x, p.y)])), name = new Map(places.map(p => [p.node.id, skillNameBox(p.node.name, p.kind, road.small, p.x, p.y, p.side)]));
  const inside = (box: ArtBox, top: number) => box.x >= 2 && box.x + box.w <= road.width + 12 && box.y >= top && box.y + box.h <= road.height - 2;
  for (const a of places) {
    const id = a.node.id; if (!inside(plate.get(id)!, 28) || !inside(name.get(id)!, 26)) found.push(`${id} leaves the picture`);
    for (const b of places) { if (a === b) continue; const other = b.node.id;
      if (id < other && over(plate.get(id)!, plate.get(other)!, 7)) found.push(`${id} plate on plate ${other}`);
      if (id < other && over(name.get(id)!, name.get(other)!, 5)) found.push(`${id} name on name ${other}`);
      if (over(name.get(id)!, plate.get(other)!, 9)) found.push(`${id} name on plate ${other}`); }
  }
  const curves = road.links.map(link => { const a = road.places.get(link.from)!, b = road.places.get(link.to)!; return { link, points: skillCurve([a.x, a.y], [b.x, b.y], link.bend, 32) }; });
  curves.forEach(({ link, points }, index) => {
    for (const p of places) { const id = p.node.id, box = name.get(id)!, size = skillPlateSize(p.kind, road.small), reach = (size.d ?? size.r) + 6;
      if (id !== link.from && id !== link.to && points.some(([x, y]) => Math.hypot(x - p.x, y - p.y) < reach)) found.push(`link ${link.from}-${link.to} behind plate ${id}`);
      if (points.some(([x, y]) => x > box.x - 3 && x < box.x + box.w + 3 && y > box.y - 5 && y < box.y + box.h + 5)) found.push(`link ${link.from}-${link.to} on name ${id}`); }
    for (const other of curves.slice(index + 1)) { if ([other.link.from, other.link.to].some(id => id === link.from || id === link.to)) continue;
      let hit = false; for (let i = 0; i < 32 && !hit; i++) for (let j = 0; j < 32 && !hit; j++) { const a = points[i]!, b = points[i + 1]!, c = other.points[j]!, d = other.points[j + 1]!;
        hit = side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0; }
      if (hit) crossings.push(`${link.from}-${link.to} x ${other.link.from}-${other.link.to}`); }
  });
  return { faults: found, crossings };
}

describe('the painted roads of the skill window', () => {
  it('shows every skill of the data exactly once, and only skills of the data', () => {
    const shown = roads.flatMap(id => [...placeSkillRoad(id, nodes).places.values()].filter(place => !place.node.root).map(place => place.node.id));
    expect([...shown].sort()).toEqual(nodes.filter(node => !node.root).map(node => node.id).sort());
    for (const id of roads) for (const known of Object.keys(SKILL_ROAD_PLACES[id].at)) expect(nodes.some(node => node.id === known), `${id}: ${known}`).toBe(true);
  });
  it('has a drawn place for every skill the game has today', () => {
    for (const id of roads) for (const place of placeSkillRoad(id, nodes).places.keys()) expect(Object.keys(SKILL_ROAD_PLACES[id].at), id).toContain(place);
  });
  it.each(roads)('draws every link of %s from the data and bends no other', id => {
    const road = placeSkillRoad(id, nodes), links = new Set(road.links.map(link => skillLinkKey(link.from, link.to)));
    for (const key of Object.keys(SKILL_ROAD_PLACES[id].bend)) expect(links.has(key), key).toBe(true);
    for (const { node } of road.places.values()) for (const other of node.connects) if (road.places.has(other)) expect(links.has(skillLinkKey(node.id, other)), `${node.id} ${other}`).toBe(true);
  });
  it('leads the link past a skill that comes later through it, and shows how far the skills on both sides are', () => {
    const track = (ranks: Readonly<Record<string, number>>) => { const model: SkillTreeModel = { nodes, balanceBronze: 0n, ranks: Object.entries(ranks).map(([nodeId, rank]) => ({ nodeId, rank })), tracks: [{ track: 'industry', experience: skillExperienceForLevel(30), spentPoints: 0, bonusPoints: 0, respecCount: 0 }] };
      const road = placeSkillRoad('industry', skillNodesOf(model), nodes), state = readSkillTrack(model, 'industry'); return (a: string, b: string) => { const link = road.links.find(entry => skillLinkKey(entry.from, entry.to) === skillLinkKey(a, b)); return link && skillRoadLinkState(link, state); }; };
    const started = track({ ind_crank: 1, ind_eye: 1 }); expect(started('ind_eye', 'ind_gears')).toBeUndefined(); expect([started('ind_eye', 'ind_oil'), started('ind_oil', 'ind_gears'), started('ind_cooper', 'ind_joints')]).toEqual(['next', 'next', 'cold']);
    const learnt = track({ ind_crank: 1, ind_eye: 1, ind_gears: 1 }); expect([learnt('ind_eye', 'ind_oil'), learnt('ind_oil', 'ind_gears')]).toEqual(['lit', 'lit']);
  });
  it('hides no link: skills of different roads are joined only through a root', () => {
    for (const node of nodes) for (const other of node.connects) { const target = nodes.find(entry => entry.id === other)!; if (node.root || target.root) continue;
      expect(roads.some(id => { const road = placeSkillRoad(id, nodes); return road.places.has(node.id) && road.places.has(other); }), `${node.id} ${other}`).toBe(true); }
  });
  it.each(roads)('lets nothing touch on %s', id => {
    const result = faults(placeSkillRoad(id, nodes));
    expect(result.faults).toEqual([]);
    // The skill data asks for Pathfinder - Horizon Chaser, which has to cross two other roads.
    expect(result.crossings.length, result.crossings.join('; ')).toBe(id === 'way' ? 2 : 0);
  });
  it.each(roads)('stands every skill of %s in the strip of its own level', id => {
    const road = placeSkillRoad(id, nodes);
    for (const place of road.places.values()) { if (place.node.root) continue;
      const column = road.columns.findLast(entry => entry[0] <= skillLevelOf(place.node))!;
      if ('spans' in SKILL_ROAD_PLACES[id]) expect(column[0], place.node.id).toBeLessThanOrEqual(skillLevelOf(place.node)); else expect(column[0], place.node.id).toBe(skillLevelOf(place.node)); expect(place.x, place.node.id).toBeGreaterThanOrEqual(column[1] - 6); expect(place.x, place.node.id).toBeLessThanOrEqual(column[2] + 6); }
  });
  it('gives a new skill a free place, and a new level a strip of its own', () => {
    const extra: SkillNodeDefinition = { ...nodes.find(node => node.id === 'steady_draw')!, id: 'quiver_master', name: 'Quiver Master', requiresLevel: 20, connects: ['steady_draw'] };
    const road = placeSkillRoad('combat', [...nodes, extra]), place = road.places.get('quiver_master')!;
    expect(road.columns.at(-1)![0]).toBe(20); expect(road.width).toBeGreaterThan(SKILL_ROAD_PLACES.combat.width);
    expect(place.x).toBeGreaterThan(SKILL_ROAD_PLACES.combat.width); expect(faults(road).faults.filter(text => text.startsWith('quiver') || text.includes('plate quiver'))).toEqual([]);
  });
});

describe('tracks and lanes', () => {
  it('orders the tabs and names every lane a skill can be in', () => {
    expect(tracks).toEqual(['combat', 'magic', 'farming', 'explorer', 'industry'].filter(track => nodes.some(node => node.track === track)));
    for (const node of nodes) if (!node.root) expect(skillLanesOf(node.track, nodes).map(lane => lane.id), node.id).toContain(skillLaneOf(node));
  });
  it('keeps the trades without skills in sight as later, and shows Sailing only with its skills', () => {
    const lanes = skillLanesOf('explorer', nodes), sailing = nodes.some(node => node.id.startsWith('sail_'));
    expect(lanes.filter(lane => lane.later).map(lane => lane.name)).toEqual(['Smithing', 'Leather', 'Tailoring', 'Woodwork', 'Jewels']);
    expect(lanes.some(lane => lane.id === 'sailing')).toBe(sailing);
    const legs: SkillNodeDefinition = { ...nodes.find(node => node.id === 'trailblazer')!, id: 'sail_legs', name: 'Sea Legs', connects: ['explorer_root'] };
    expect(skillLanesOf('explorer', [...nodes, legs]).map(lane => lane.id)).toContain('sailing');
    expect(skillRoadIds('explorer', [...nodes, legs])).toEqual(['way', 'sailing']);
  });
  it('knows no ichor road: its look is being drawn again', () => { expect(Object.keys(SKILL_ROAD_PLACES).filter((id): id is SkillRoadId => id.includes('ichor'))).toEqual([]); });
});
