import { readFileSync } from 'node:fs';
import * as sim from '@orchard/sim';
import ts from 'typescript';
import { expect, it } from 'vitest';
import * as decks from './decks.js';
import { composeLiveIslandCollision } from './content/live-island-composition.js';

const { TILE_SIZE_FIXED: T } = sim;
const source = ts.createSourceFile('index.ts', readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
const text = (name: string) => source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name)!.getText(source);

it('blows and movement use the same scoped rocks and walls (BUG-234)', () => {
  const camp = sim.HEARTH_ENCOUNTERS[0]!, at = (x: number, y: number) => ({ x: (camp.tileX + x) * T, y: (camp.tileY + y) * T });
  const box = (x: number, y: number) => ({ left: at(x - 1, y).x, right: at(x + 1, y).x, top: at(x, y).y, bottom: at(x, y + 1).y });
  const rock = box(0, 1), bench = box(-4, 1), cells = 832 * 832, empty = { width: 832, height: 832, blocked: new Uint8Array(cells), elevations: new Uint8Array(cells).fill(camp.elevation), obstacles: [] as sim.CollisionObstacle[] };
  const island = { ground: { ...empty, obstacles: [rock, box(200, 0)] }, water: empty, baseObstacles: { ground: [], water: [] }, suppressedDecorationObstacleKeys: { ground: new Set<string>(), water: new Set<string>() } };
  const walked: unknown[] = [];
  const dependencies = { ...sim, ...decks, composeLiveIslandCollision, contentRegistry: () => null, liveIslandCollisionRuntime: () => island, outdoorHostileSegment: () => true, combatElevationAt: () => camp.elevation, metAt: (_ctx: unknown, _map: unknown, at: object) => at,
    outdoorMovementAllowed: (_policy: unknown, _camp: unknown, _from: unknown, _to: unknown, ground: sim.CollisionMap) => { walked.push(ground.obstacles); return true; } };
  const fightGround = new Function(...Object.keys(dependencies), ts.transpileModule(`${text('fightGround')}\nreturn fightGround;`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText)(...Object.values(dependencies)) as (...parts: unknown[]) => { reaches: (from: object, to: object) => boolean; mayWalk: (from: object, to: object) => boolean };
  const scope = new Set([Math.floor(camp.tileX / sim.SURVIVAL_CHUNK_TILES) + ':' + Math.floor((camp.tileY + 1) / sim.SURVIVAL_CHUNK_TILES)]);
  const collision = composeLiveIslandCollision({ ...empty, obstacles: [bench] }, island, 'ground', scope);
  const ground = fightGround({}, camp, null, collision, [], 1n, 0);
  // Behind the rock, beside it, behind what somebody has set there.
  expect([ground.reaches(at(0, 0), at(0, 4)), ground.reaches(at(3, 0), at(3, 4)), ground.reaches(at(-4, 0), at(-4, 4))]).toEqual([false, true, false]);
  ground.mayWalk(at(0, 0), at(0, 4));
  expect(walked).toEqual([expect.arrayContaining([bench, rock])]);
});

it('a rush that ends beyond the bridge leaves its level behind, and one from below stays below', () => {
  const camp = sim.HEARTH_ENCOUNTERS[0]!, cells = 832 * 832, y = camp.tileY, place = (x: number, deck = false) => ({ id: 5n, x: (camp.tileX + x + .5) * T, y: (y + .5) * T, deck });
  const moved = (from: ReturnType<typeof place>, to: object, height: number, below = camp.elevation) => {
    const layer = sim.deckLayer([{ id: 'way', tileX: camp.tileX, tileY: y - 1, height, rows: ['######', '......', '######'], ends: [{ tileX: camp.tileX, tileY: y, side: 'w', way: 'level' }, { tileX: camp.tileX + 5, tileY: y, side: 'e', way: 'level' }] }]);
    const map = { width: 832, height: 832, blocked: new Uint8Array(cells), elevations: new Int16Array(cells).fill(below), obstacles: [], decks: layer }, rows: { deck: boolean }[] = [];
    const dependencies = { ...sim, ...decks, contentRegistry: () => null, combatElevationAt: () => camp.elevation, updateWorldNpc: (_ctx: unknown, row: { deck: boolean }) => rows.push(row) };
    const ground = new Function(...Object.keys(dependencies), ts.transpileModule(`${text('fightGround')}\nreturn fightGround;`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText)(...Object.values(dependencies))(
      { db: { world_npc: { id: { find: () => from } } } }, camp, null, map, [], 1n, 0) as { moveNpc: (row: object) => void };
    ground.moveNpc({ ...from, ...to }); return rows[0]!.deck;
  };
  const { x: beyond } = place(8), { x: on } = place(2);
  expect(moved(place(4, true), { x: beyond }, camp.elevation)).toBe(false);
  expect(moved(place(4, true), { x: on }, camp.elevation)).toBe(true);
  // A bridge above the camp: whoever fights below it stays there.
  expect(moved(place(-2), { x: on }, camp.elevation + 3)).toBe(false);
  // Over a river the deck is the only place of this height.
  expect(moved(place(-2), { x: on }, camp.elevation, camp.elevation - 1)).toBe(true);
});
