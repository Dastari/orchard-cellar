import { readFileSync } from 'node:fs';
import * as sim from '@orchard/sim';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { composeLiveIslandCollision } from './content/live-island-composition.js';

const { TILE_SIZE_FIXED: T } = sim;
const source = ts.createSourceFile('index.ts', readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
const text = (name: string) => source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name)!.getText(source);

it('a blow ends at the rocks and walls of the map itself, but nobody has to walk round them yet', () => {
  const camp = sim.HEARTH_ENCOUNTERS[0]!, at = (x: number, y: number) => ({ x: (camp.tileX + x) * T, y: (camp.tileY + y) * T });
  const box = (x: number, y: number) => ({ left: at(x - 1, y).x, right: at(x + 1, y).x, top: at(x, y).y, bottom: at(x, y + 1).y });
  const rock = box(0, 1), bench = box(-4, 1), cells = 832 * 832, empty = { width: 832, height: 832, blocked: new Uint8Array(cells), elevations: new Uint8Array(cells).fill(camp.elevation), obstacles: [] as object[] };
  const island = { ground: { ...empty, obstacles: [rock, box(200, 0)] }, water: empty, baseObstacles: { ground: [], water: [] }, suppressedDecorationObstacleKeys: { ground: new Set<string>(), water: new Set<string>() } };
  const walked: unknown[] = [];
  const dependencies = { ...sim, composeLiveIslandCollision, contentRegistry: () => null, liveIslandCollisionRuntime: () => island, outdoorHostileSegment: () => true, combatElevationAt: () => camp.elevation, metAt: (_ctx: unknown, _map: unknown, at: object) => at,
    outdoorMovementAllowed: (_policy: unknown, _camp: unknown, _from: unknown, _to: unknown, ground: sim.CollisionMap) => { walked.push(ground.obstacles); return true; } };
  const fightGround = new Function(...Object.keys(dependencies), ts.transpileModule(`${text('mapThingsNear')}\n${text('fightGround')}\nreturn fightGround;`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText)(...Object.values(dependencies)) as (...parts: unknown[]) => { reaches: (from: object, to: object) => boolean; mayWalk: (from: object, to: object) => boolean };
  const ground = fightGround({}, camp, null, { ...empty, obstacles: [bench] }, [], 1n, 0);
  // Behind the rock, beside it, behind what somebody has set there.
  expect([ground.reaches(at(0, 0), at(0, 4)), ground.reaches(at(3, 0), at(3, 4)), ground.reaches(at(-4, 0), at(-4, 4))]).toEqual([false, true, false]);
  ground.mayWalk(at(0, 0), at(0, 4));
  expect(walked).toEqual([[bench]]);
});
