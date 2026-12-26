import { readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { createLiveIslandMapDocument, objectBounds, type MapDocumentV3 } from '../packages/sim/src/index.js';
import { WOOD_KINDS } from '@orchard/terrain-painter/wood';
import { GroundPlan, key } from './main-island/ground.js';
import { PLACE_WOODS } from './main-island/place-woods.js';
import { buildPlace, type PlaceFacts } from './main-island/places.js';
import { bent, planWoods, type WoodPlan } from './main-island/woods.js';

const folder = new URL('./main-island/places/', import.meta.url), PLACES = readdirSync(folder).filter(file => /^(bob|fin)\.json$/u.test(file)).map(file => JSON.parse(readFileSync(new URL(file, folder), 'utf8')) as PlaceFacts);
/** The island as it began, with the two places built on it. */
let map: MapDocumentV3, plan: WoodPlan, ground: GroundPlan;
const trees = () => [...plan.cells].filter(([, kind]) => kind !== 'under').map(([at, kind]) => { const [x, y] = at.split(',').map(Number) as [number, number]; return { x, y, kind }; });
beforeAll(() => {
  // The bare earth east of the lake has become grass since the island began.
  const today = new GroundPlan(createLiveIslandMapDocument()); for (let y = 314; y <= 334; y += 1) for (let x = 424; x <= 437; x += 1) if (today.ground(x, y) === 'dirt') today.become(x, y, 'grass');
  map = today.document();
  for (const facts of PLACES) {
    const art = [...new Set([...facts.things.map(thing => thing.art), 'tile_village_quay_cap', 'tile_village_quay_front', 'tile_village_ruts'])].map((name, index) => ({ assetId: index + 1, name }));
    const kept = new Set(map.landmarks.map(({ id }) => id));
    map = buildPlace(map, { ...facts, objectsGone: [], landmarksGone: facts.landmarksGone.filter(id => kept.has(`landmark-${id}`)), landmarksMoved: facts.landmarksMoved.filter(([id]) => kept.has(`landmark-${id}`)) }, {}, art, 'art').document;
  }
  ground = new GroundPlan(map); plan = planWoods(map, {}, PLACE_WOODS);
}, 240_000);

describe('the woods around the farm and the lake', () => {
  it('knows its kinds of trees, and every one of its woods is really there', () => {
    expect(PLACES.map(({ id }) => id).sort()).toEqual(['bob', 'fin']);
    for (const { name, kinds, outline } of PLACE_WOODS.woods) {
      for (const kind of kinds) expect(WOOD_KINDS).toContain(kind);
      const xs = outline.map(([x]) => x), ys = outline.map(([, y]) => y), here = trees().filter(({ x, y }) => x >= Math.min(...xs) && x <= Math.max(...xs) && y >= Math.min(...ys) && y <= Math.max(...ys));
      expect(here.length, name).toBeGreaterThan(20);
    }
  });

  it('stands on level green ground and never on a path, in the water or on a thing of the two places', () => {
    const taken = new Set(PLACES.flatMap(({ things, paths, water, deck = [] }) => [
      ...things.filter(({ art }) => objectBounds(art) !== null).map(({ at: [x, y] }) => key(x, y)),
      ...[...paths, ...water, ...deck].flatMap(([y, from, to]) => Array.from({ length: to - from + 1 }, (_, i) => key(from + i, y))),
    ]));
    for (const { x, y } of trees()) {
      expect(['grass', 'dry_grass'], `${x},${y}`).toContain(ground.ground(x, y)); expect(taken.has(key(x, y)), `${x},${y}`).toBe(false);
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0, -2]] as const) expect(ground.level(x + a, y + b), `${x},${y}`).toBe(ground.level(x, y));
    }
  });

  it('leaves the road of the farm open, and the way behind the lake at least below the crowns', () => {
    for (const { room, line } of PLACE_WOODS.ways) for (const [x, y] of bent(line)) expect(room === 'thin' ? [undefined, 'under'] : [undefined], `${x},${y}`).toContain(plan.cells.get(key(Math.floor(x + .5), Math.floor(y + .5))));
  });
});
