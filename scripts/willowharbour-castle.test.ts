import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  activeSurvivalLandmarks, applyMapDocumentDelta, bootstrapContentRegistry, createLiveIslandMapDocument, createMapChangeGround, createMapChangeRule, createMapDocumentDelta, rowsOnChangedGround,
  deckFaults, mapDocumentSemanticHash, movePlayerAtSpeedPermille, parseMapDocumentV3, PLAYER_HITBOX_FOOT_OFFSET, positionCollides, terrainPlacementRefusal, TILE_SIZE_FIXED, TOPSIDE_SPACE_ID, townLawOf,
  type CollisionMap, type Direction, type PlayerState, type TerrainTransition, type TownPlace,
  roomPlanCollisionForSpace,
} from '../packages/sim/src/index.js';
import { deckRope } from '../packages/sim/src/climbing-rope.js';
import { deckLayer, sameLevel } from '../packages/sim/src/deck.js';
import { closedAreasAt, privateAreasAt } from '../packages/sim/src/private-areas.js';
import { islandDoors } from '../packages/sim/src/living/harbour.js';
import { createIslandWalker, mapCollision } from '../packages/engine/src/island-walker.js';
import { deckWalks } from './deck-walks.js';
import { liveMapObjectCollisionObstacles } from '../packages/engine/src/live-map-runtime.js';
import { route, site } from '../packages/world/src/resident-route.js';
import { wayBackFrom } from './map-change-make.js';
import { RELEASE_STEPS } from './release-map/steps.js';
import { thingPrefab, type ArtEntry } from './small-place.js';
import { buildCastle, CASTLE_PIECES } from './willowharbour-village/castle.js';
import { CASTLE_CLIMB, CASTLE_DECKS, CASTLE_DOOR, CASTLE_DOORSTEP, CASTLE_FRAME, CASTLE_GOALS, CASTLE_TREES, castleLevel, castleRims, GATE_DOOR, GATE_DOORSTEP, GATE_LANDING, GATE_RAMP, isLake, isNewLand, LOFT_DOOR, LOFT_DOORSTEP, NECK, OLD_TRAIL, WALKABLE_LATER, WING_DOOR, WING_DOORSTEP } from './willowharbour-village/castle-plan.js';

const registry = bootstrapContentRegistry(), landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID);
const parse = (json: string) => parseMapDocumentV3(json, landmarks);
const art = JSON.parse(readFileSync(new URL('../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: ArtEntry[] };
const artOf = (name: string) => { const entry = art.assets.find(item => item.name === name); if (entry === undefined) throw new Error(`no ${name}`); return entry; };
/** The hill of today in short: a meadow with the sea north of it, one step high down to row 359, the neck of the lake, the stair before the gate with a lone step beside it, the trail at its end. */
const base = (() => {
  const map = parse(JSON.stringify(createLiveIslandMapDocument())), cells: Record<string, object> = {}, { minX, minY, maxX, maxY } = CASTLE_FRAME;
  for (let y = minY - 6; y <= maxY + 6; y += 1) for (let x = minX - 6; x <= maxX + 6; x += 1) {
    const sea = y < 341 || x < 86, neck = x >= NECK[0] && x <= NECK[2] && y >= NECK[1] && y <= NECK[3], elevation = x === 145 && y === 360 ? 1 : y >= 360 || y < 348 && x <= OLD_TRAIL[0] || x > 187 || x < 91 ? 0 : 1;
    if (sea) delete cells[`${x},${y}`]; else cells[`${x},${y}`] = neck ? { elevation: 1, surface: 'water', biome: 'freshwater' } : { elevation, surface: 'grass', biome: 'meadow' };
  }
  const slope = (x: number, y: number, a: number, b: number, more = {}): TerrainTransition => ({ contourLevel: 1, kind: 'slope', direction: a === 0 ? 'up' : 'right', lowerTileX: x, lowerTileY: y, upperTileX: x + a, upperTileY: y + b, ...more });
  const trees = [...new Set(CASTLE_TREES.map(({ art: name }) => name))].map(name => thingPrefab({ art: name, through: true }, artOf(name).assetId, { mark: 'a-tree-', collection: { id: 'trees', label: 'Trees', color: '#5f8a4a' } }, art.revision));
  return { ...map, cells, prefabs: [...map.prefabs, ...trees], transitions: [...[146, 147, 148, 149].map(x => slope(x, 360, 0, -1)), ...[0, 1].map(row => slope(OLD_TRAIL[0], OLD_TRAIL[1] + row, 1, 0, { look: 'trail' }))] } as unknown as typeof map;
})();
const build = (tables = {}, map = base) => buildCastle(map, tables, registry, artOf, art.revision);

describe('the castle in the north of Willowharbour', () => {
  const built = build();

  it('stands on the map with its walls, houses and yards, once only', () => {
    const mine = built.document.objects.filter(({ id }) => id.startsWith('willow-castle-'));
    expect(mine.length).toBeGreaterThan(700); expect(new Set(mine.map(({ id }) => id)).size).toBe(mine.length);
    expect(() => build({}, built.document)).toThrow(); expect(() => build({ world_chest: [{ id: 1, spaceId: 0, tileX: 140, tileY: 348 }] })).toThrow('somebody has settled');
    const lamp = mine.find(({ id }) => id.includes('street-lamp'))!;
    expect(() => build({}, { ...base, prefabs: built.document.prefabs, objects: [{ ...lamp, id: 'somebodys-lamp' }] })).toThrow('somebodys-lamp stands on the ground');
  });

  it('can be reached at every door, yard and garden from the road, and nothing inside its walls is shut in', () => {
    const { walk } = createIslandWalker(built.document), [start] = CASTLE_GOALS, seen = new Set([start!.at.join()]), queue = [start!.at];
    for (const [x, y] of queue) for (const [a, b] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) { const next = `${x + a},${y + b}`; if (seen.has(next) || !walk(x, y, a, b) || !walk(x + a, y + b, -a, -b)) continue; seen.add(next); queue.push([x + a, y + b]); }
    expect(CASTLE_GOALS.filter(({ at }) => !seen.has(at.join())).map(({ what }) => what)).toEqual([]);
  });

  it('has no chest of the wild inside its walls', () => {
    // From the western wall to the end of the right wing, and from the sea wall to the gate.
    const wild = townLawOf(registry)!.locked.filter(({ loot }) => loot !== undefined).map(({ id, x, y }) => ({ id, x: x / 16, y: y / 16 })); expect(wild.length).toBeGreaterThan(5);
    expect(wild.filter(({ x, y }) => x > 92 && x < 180 && y > 326 && y < 361).map(({ id }) => id)).toEqual([]);
  });

  it('moves the shore out and never in, digs its lake on land only, and keeps the neck of the lake', () => {
    const wet = (map: typeof base, tile: string) => (map.cells[tile]?.biome ?? 'water') === 'water';
    const lost = Object.keys(base.cells).filter(tile => !wet(base, tile) && wet(built.document, tile));
    expect(lost).toEqual([]); expect(isNewLand(140, 340) && !wet(built.document, '140,340')).toBe(true); expect(isLake(136, 355)).toBe(true);
    for (let x = NECK[0]; x <= NECK[2]; x += 1) for (let y = NECK[1]; y <= NECK[3]; y += 1) expect(built.document.cells[`${x},${y}`]).toEqual(base.cells[`${x},${y}`]);
  });

  it('has nobody standing on the rim of a step', () => {
    const [west, top, east] = GATE_LANDING; for (const [x, y] of castleRims()) expect(castleLevel(x, y)! > 0 || y === top && x >= west && x <= east, `${x},${y}`).toBe(true);
    expect(WALKABLE_LATER.map(({ boxes }) => boxes.length)).toEqual([1, 1]);
  });

  describe('its walls people walk on', () => {
    const { document } = built, map: CollisionMap = { ...mapCollision(document), decks: deckLayer(document.decks)!, obstacles: liveMapObjectCollisionObstacles(document) };
    const at = (x: number, y: number, deck?: true): PlayerState => ({ position: { x: (x + 0.5) * TILE_SIZE_FIXED, y: (y + 0.5) * TILE_SIZE_FIXED + PLAYER_HITBOX_FOOT_OFFSET + 48 }, facing: 'down', moving: false, location: 'estate', ...(deck ? { deck } : {}) });
    const tileOf = ({ position: { x, y }, deck = false }: PlayerState) => [Math.floor(x / TILE_SIZE_FIXED), Math.floor((y - PLAYER_HITBOX_FOOT_OFFSET - 1) / TILE_SIZE_FIXED), deck];
    const goes = (who: PlayerState, ...ways: readonly (readonly [Direction, number])[]): PlayerState => { for (const [way, tiles] of ways) for (let step = 0; step < tiles * 16; step += 1) who = movePlayerAtSpeedPermille(who, way, map, 1_000); return who; };

    it('are two decks without a fault, and nobody stands inside them', () => {
      expect(document.decks!.map(({ id, height }) => [id, height])).toEqual([['castle-gate-wall', 4], ['castle-sea-wall', 5]]); expect(deckFaults(document)).toEqual([]);
      for (const { floor, open, hollow } of CASTLE_DECKS) for (const [x, y] of [...floor, ...open]) if (document.cells[`${x},${y}`]?.surface !== 'water') expect(document.cells[`${x},${y}`]?.collision, `${x},${y}`).toBe(hollow !== undefined && x >= hollow[0] && x <= hollow[2] && y === hollow[1] ? undefined : 'force_block');
    });
    it('are gone over at each foot of their stairs, up and down', () => { const walks = deckWalks(document); expect(walks.filter(({ ok }) => !ok)).toEqual([]); expect(walks).toHaveLength(16); });
    it('lead up from the court by a stair, over the gate to the last tile, and down again', () => {
      const up = goes(at(158, 359), ['up', 12]); expect(tileOf(up)).toEqual([158, 353, true]);
      const corner = goes(up, ['left', 1.5], ['down', 6]); expect(tileOf(corner)).toEqual([157, 358, true]); const end = goes(corner, ['left', 20]); expect(tileOf(end)).toEqual([142, 358, true]);
      expect(tileOf(goes(end, ['right', 16], ['up', 8], ['right', 1], ['down', 14]))[2]).toBe(false);
      // Halfway the parapet between the stair and the floor beside it keeps people on their side.
      for (const y of [355, 356, 357]) { expect(tileOf(goes(at(157, y, true), ['right', 2]))[0]).toBe(157); expect(tileOf(goes(at(158, y, true), ['left', 2]))[0]).toBe(158); }
      const sea = goes(at(154, 343), ['up', 16]); expect(tileOf(sea)).toEqual([154, 336, true]); expect(tileOf(goes(sea, ['down', 14]))[2]).toBe(false);
      const west = goes(sea, ['left', 60]); expect(tileOf(west)).toEqual([97, 336, true]); expect(tileOf(goes(west, ['right', 62]))).toEqual([155, 336, true]);
    });
    it('let people through the gate below whoever stands over it', () => {
      const inside = tileOf(goes(at(147, 361), ['up', 8])); expect(inside[1]).toBeLessThan(356); expect(inside[2]).toBe(false); expect(tileOf(goes(at(147, 358, true), ['up', 3], ['down', 3]))).toEqual([147, 358, true]);
      expect(sameLevel(at(147, 358).position, { ...at(147, 358).position, deck: true }, map)).toBe(false);
    });
    it('are for the guards from the first step on, and the gate below them is for everybody', () => {
      const whose = (x: number, y: number, deck: boolean) => privateAreasAt(registry, document.regions!, { spaceId: TOPSIDE_SPACE_ID, x: (x + 0.5) * TILE_SIZE_FIXED, y: (y + 0.5) * TILE_SIZE_FIXED, deck }).map(({ id, minds }) => [id, minds]);
      for (const { floor, open, stairs } of CASTLE_DECKS) for (const [x, y] of [...floor, ...open, ...stairs.map(([left, , , bottom]) => [left, bottom] as const)]) { expect(whose(x, y, true), `${x},${y}`).toEqual([['private_area:castle_walls', 'guards']]); expect(whose(x, y, false), `${x},${y}`).toEqual([]); }
      expect(whose(158, 358, false)).toEqual([]); const { out } = registry.privateAreas.get('private_area:castle_walls')!; expect(positionCollides(at(out!.tileX, out!.tileY).position, map)).toBe(false);
    });
    it('put whoever a guard leads out of the castle where one may be at any hour, with a free way to the street before the gate', () => {
      const stranger = { everywhere: false, areas: new Set<string>() }, shut = (x: number, y: number, hour: number) => closedAreasAt(registry, document.regions!, { spaceId: TOPSIDE_SPACE_ID, x: (x + 0.5) * TILE_SIZE_FIXED, y: (y + 0.5) * TILE_SIZE_FIXED }, hour, stranger).map(({ id }) => id);
      const rooms = [...registry.spaces.values()].filter(({ id }) => id.startsWith('space:castle_')).flatMap(({ spaceId }) => { const doors = islandDoors(registry, spaceId); return doors === null || doors === undefined ? [] : [[doors.exit.toTileX, doors.exit.toTileY] as const]; });
      const { out } = registry.privateAreas.get('private_area:castle_walls')!, ends = [...rooms, [out!.tileX, out!.tileY] as const]; expect(rooms.length).toBeGreaterThan(3);
      const { walk } = createIslandWalker(document);
      for (const hour of [2, 6.5, 12, 20.9, 21, 23]) {
        const seen = new Set(['147,363']), next: (readonly [number, number])[] = [[147, 363]]; expect(shut(147, 363, hour)).toEqual([]);
        for (let at = next.shift(); at !== undefined; at = next.shift()) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const x = at[0] + dx, y = at[1] + dy; if (x < 90 || x > 186 || y < 334 || y > 366 || seen.has(`${x},${y}`) || !walk(x, y, -dx, -dy) || shut(x, y, hour).length > 0) continue;
          seen.add(`${x},${y}`); next.push([x, y]);
        }
        for (const [x, y] of ends) { expect(shut(x, y, hour), `${x},${y} at ${hour}`).toEqual([]); expect(seen.has(`${x},${y}`), `from ${x},${y} at ${hour}`).toBe(true); }
      }
    });
    it('lie on the rounds of the guards of the town, and every stop there leads to the next', () => {
      const near = ({ tileY }: TownPlace) => tileY < 366, place = ({ tileX, tileY, deck: up }: TownPlace) => ({ ...site(TOPSIDE_SPACE_ID, tileX, tileY), ...(up ? { deck: true } : {}) });
      for (const { npc, round } of townLawOf(registry)!.guards) {
        const pairs = round.map((stop, i) => [stop, round[(i + 1) % round.length]!] as const).filter(([a, b]) => near(a) && near(b)); expect(pairs.length, npc).toBeGreaterThan(10);
        for (const [a, b] of pairs) expect(route(map, place(a), place(b)).length, `${npc} ${JSON.stringify([a, b])}`).toBeGreaterThan(0);
      }
      const over = (npc: string) => new Set(townLawOf(registry)!.guards.find(guard => guard.npc === npc)!.round.filter(({ deck: up }) => up).map(({ tileY }) => tileY < 340 ? 'sea' : 'gate'));
      expect([...over('npc:town_guard_west')]).toEqual(['gate']); expect([...over('npc:town_guard_east')]).toEqual(['gate', 'sea']);
    });
    it('and so do the stops in its rooms, from every door', () => {
      const law = townLawOf(registry)!, doors = [...registry.spaces.values()].flatMap(({ portals }) => portals ?? []), rooms = new Set(law.visits!.flat().map(({ space }) => space!)); expect(rooms.size).toBe(8);
      for (const space of rooms) { const { spaceId } = registry.spaces.get(space)!, floor = roomPlanCollisionForSpace(registry, spaceId)!, ins = doors.filter(({ toSpace }) => toSpace === space), outs = doors.filter(({ fromSpace }) => fromSpace === space); expect(ins.length, space).toBeGreaterThan(0);
        for (const { toTileX, toTileY } of ins) for (const [x, y] of [...law.visits!.flat().filter(stop => stop.space === space).map(({ tileX, tileY }) => [tileX, tileY] as const), ...outs.map(({ fromTileX, fromTileY }) => [fromTileX, fromTileY] as const)])
          if (x !== toTileX || y !== toTileY) expect(route(floor, site(spaceId, toTileX, toTileY), site(spaceId, x, y)).length, `${space} ${toTileX},${toTileY} to ${x},${y}`).toBeGreaterThan(0); }
      for (const { fromSpace, fromTileX, fromTileY, toSpace } of doors) if (fromSpace === 'space:island' && rooms.has(toSpace)) expect(positionCollides(site(TOPSIDE_SPACE_ID, fromTileX, fromTileY + 1), map), toSpace).toBe(false);
    });
    it('can be climbed from outside on one stretch only', () => {
      const from = (x: number, y: number, way: 'up' | 'down') => { const who = at(x, y).position, rope = positionCollides(who, map) ? null : deckRope(who, way, map); return rope !== null && typeof rope !== 'string'; };
      const before = Array.from({ length: 18 }, (_, i) => 141 + i).filter(x => from(x, 360, 'up')); expect(before.length).toBeGreaterThan(2); for (const x of before) expect(CASTLE_CLIMB.map(([tile]) => tile)).toContain(x);
      for (let x = 95; x <= 157; x += 1) for (const y of [333, 334, 335]) expect(from(x, y, 'down'), `${x},${y}`).toBe(false);
      const over = (x: number, y: number, way: 'up' | 'down') => { const rope = deckRope({ ...at(x, y).position, deck: true }, way, map); return rope !== null && typeof rope !== 'string'; };
      expect(Array.from({ length: 16 }, (_, i) => 142 + i).filter(x => over(x, 358, 'down'))).toEqual(before); for (let x = 97; x <= 155; x += 1) expect(over(x, 336, 'up'), `${x}`).toBe(false);
    });
  });

  it('lets horses and carts in: a ramp as wide as the arch, and no stair, before the gate', () => {
    const ways = built.document.transitions.filter(({ lowerTileX: x, lowerTileY: y }) => x >= 144 && x <= 151 && y >= 356 && y <= 364);
    expect(ways.map(({ look, lowerTileX, lowerTileY }) => [look, lowerTileX, lowerTileY])).toEqual([GATE_RAMP.from, GATE_RAMP.to].map(x => ['ramp', x, GATE_RAMP.lower]));
  });

  it('leads into its rooms and out again', () => {
    const spaces = [...registry.spaces.values()], doors = { castle_ground: [CASTLE_DOOR, CASTLE_DOORSTEP], castle_ashguard_wing: [WING_DOOR, WING_DOORSTEP], castle_gatehouse: [GATE_DOOR, GATE_DOORSTEP], castle_right_wing: [LOFT_DOOR, LOFT_DOORSTEP] } as const;
    for (const [id, [door, step]] of Object.entries(doors)) {
      const portals = spaces.flatMap(({ portals: list = [] }) => list);
      expect(portals.filter(({ toSpace, fromTileX, fromTileY }) => toSpace === `space:${id}` && fromTileX === door[0] && fromTileY === door[1]), id).toHaveLength(1);
      expect(portals.filter(({ fromSpace, toTileX, toTileY, toSpace }) => fromSpace === `space:${id}` && toSpace === 'space:island' && toTileX === step[0] && toTileY === step[1]), id).toHaveLength(1);
    }
  });

  it('is a step of the release that the ground rules take, and that can be undone', () => {
    // The old stair stands beside a lone step that the rules would not take today: on the way back it lies one lower, and nothing else differs.
    const back = wayBackFrom(built.document, base), other = Object.keys(base.cells).filter(tile => JSON.stringify(back.cells[tile]) !== JSON.stringify(base.cells[tile]));
    expect(other).toEqual(['145,360']); expect(back.transitions).toEqual(base.transitions); expect(back.objects).toEqual(base.objects);
    expect([terrainPlacementRefusal(base, built.document), terrainPlacementRefusal(built.document, back)]).toEqual([null, null]);
    expect(mapDocumentSemanticHash(parse(applyMapDocumentDelta(built.document, createMapDocumentDelta(built.document, back))))).toBe(mapDocumentSemanticHash(back));
    const known = new Set([...registry.objects.values()].map(({ components }) => components.sprite?.asset as string)); expect(CASTLE_PIECES.filter(name => !known.has(name))).toEqual([]);
    expect(RELEASE_STEPS).not.toContain('castle'); // Live since map 31.
  });

  it('keeps the side door on foot when the map goes back, with its stair, and forgives nothing else', () => {
    // As on the live island: the door lies high in a wood of more than 300 tiles that nobody walks into from the road, and its room is there already.
    const cells = Object.fromEntries(Object.entries(base.cells).map(([tile, cell]) => { const [x, y] = tile.split(',').map(Number) as [number, number], inside = x > 90 && x < 128 && y > 340 && y < 364, thicket = x > 92 && x < 100 && y > 353 && y < 361 && !(x > 93 && x < 99 && y > 354 && y < 360);
      return [tile, inside ? { ...cell, cliffFamily: 'stone_1', elevation: y < 351 ? 2 : 1, ...(thicket || x === 91 || x === 127 || y === 341 || y === 363 ? { collision: 'force_block' as const, collisionReason: 'trees' } : {}) } : cell]; }));
    const wood = parse(JSON.stringify({ ...base, cells })), target = parse(JSON.stringify(build({}, wood).document)), road: [number, number] = [147, 366], ground = (map: typeof base) => createMapChangeGround(mapCollision(map), () => ''), [now, before] = [ground(target), ground(wood)];
    const back = wayBackFrom(target, wood, new Set([WING_DOOR.join(), WING_DOORSTEP.join()]), {}, [road]), fates = (after: typeof now, tiles: readonly (readonly [number, number])[]) => { const rule = createMapChangeRule(now, after, [road]); return tiles.map(([x, y]) => rule(x, y).fate); };
    expect(back.transitions.filter(({ lowerTileX: x, lowerTileY: y }) => x > 100 && x < 110 && y === WING_DOORSTEP[1] + 1).length).toBeGreaterThan(0); expect(terrainPlacementRefusal(target, back)).toBeNull();
    // Without the way both tiles are cut off; with it they stay. The rule is the same for a door, for somebody who stands there and for what they put down.
    expect(fates(before, [WING_DOOR, WING_DOORSTEP])).toEqual(['cut-off', 'cut-off']); expect(fates(ground(back), [WING_DOOR, WING_DOORSTEP])).toEqual(['stays', 'stays']);
    // And the castle can come again on what the undo leaves, stair and all.
    const again = parse(JSON.stringify(build({}, back).document)); expect(createMapDocumentDelta(target, again)).toEqual(createMapDocumentDelta(target, target));
    // Whoever stands where a thicket grows shut around them again still counts.
    const deep: [number, number] = [96, 357]; expect(fates(ground(back), [deep])).toEqual(['cut-off']);
    const { rows } = rowsOnChangedGround({ before: now, after: ground(back), box: { minX: 86, minY: 336, maxX: 190, maxY: 366 }, starts: [road], lamps: [], tables: { memory_mark: [{ id: 1, spaceId: 0, tileX: deep[0], tileY: deep[1] }, { id: 2, spaceId: 0, tileX: WING_DOORSTEP[0], tileY: WING_DOORSTEP[1] }] } });
    expect(rows.map(({ fate }) => fate)).toEqual(['cut-off', 'stays']);
  });
});
