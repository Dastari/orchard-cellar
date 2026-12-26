import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import * as sim from '@orchard/sim';

const text = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
const source = ts.createSourceFile('index.ts', text, ts.ScriptTarget.Latest, true);
const declaration = (name: string) => source.statements
  .find(node => ts.isFunctionDeclaration(node) && node.name?.text === name)!.getText(source);
const identity = { toHexString: () => 'scout' };
const at = (tileX: number, tileY: number, spaceId = sim.TOPSIDE_SPACE_ID) =>
  ({ x: tileX * sim.TILE_SIZE_FIXED, y: tileY * sim.TILE_SIZE_FIXED, spaceId });

function discovery(rank: number) {
  const rows = new Map<string, { id: string; regions: number[] }>(), granted: bigint[] = [];
  let reads = 0;
  const table = { id: { find: (id: string) => { reads += 1; return rows.get(id) ?? null; },
    update: (row: { id: string; regions: number[] }) => { rows.set(row.id, row); } }, insert: (row: { id: string; regions: number[] }) => { rows.set(row.id, row); } };
  const ctx = { db: { player_region_discovery: table,
    player_skill_node: { by_identity: { filter: () => rank === 0 ? [] : [{ nodeId: 'field_notes', rank }] } } } };
  const dependencies = { ...sim, contentRegistry: () => sim.bootstrapContentRegistry(),
    grantSkillExperience: (_ctx: unknown, _identity: unknown, track: string, amount: bigint) => { expect(track).toBe('explorer'); granted.push(amount); } };
  const run = new Function(...Object.keys(dependencies), ts.transpile(`${declaration('playerSkillRanks')}\n${declaration('discoverPlayerRegion')}\nreturn discoverPlayerRegion;`,
    { target: ts.ScriptTarget.ES2022 }))(...Object.values(dependencies)) as (...args: unknown[]) => void;
  return { step: (from: object, to: object, biomeAt?: (x: number, y: number) => string) => run(ctx, identity, from, to, biomeAt), granted, rows, reads: () => reads };
}

const discoveryPlain = (rank: number) => rank === 0 ? 10n : 16n;

describe('explorer skills in the world', () => {
  it.each([[0, 10n], [1, 12n], [3, 16n]] as const)('gives Explorer experience once per new region at Field Notes rank %i', (rank, reward) => {
    const world = discovery(rank);
    world.step(at(31, 5), at(32, 5));
    world.step(at(32, 5), at(31, 5));
    expect(world.granted).toEqual([reward, reward]);
    world.step(at(31, 5), at(32, 5));
    expect(world.granted).toHaveLength(2);
    expect(world.rows.size).toBe(1);
  });
  it.each([[0, 20n], [3, 32n]] as const)('gives extra experience for a new region with a coast, seen from a boat, at Field Notes rank %i', (rank, reward) => {
    const world = discovery(rank);
    const shore = (x: number) => x < 40 ? 'water' : 'meadow';
    world.step(at(31, 5), at(32, 5), shore);
    // The same water again, and open sea with no land in it.
    world.step(at(31, 5), at(32, 5), shore);
    world.step(at(63, 5), at(64, 5), () => 'water');
    expect(world.granted).toEqual([reward, discoveryPlain(rank)]);
  });
  it('touches no table for a step inside a region or in any other space', () => {
    const world = discovery(3);
    world.step(at(40, 5), at(41, 5));
    world.step(at(31, 5, 900), at(32, 5, 900));
    expect([world.reads(), world.granted.length]).toEqual([0, 0]);
  });
  it('uses one rule for the pace in the authority step and in the client prediction', () => {
    const client = readFileSync(new URL('../../client/src/overworld-main.ts', import.meta.url), 'utf8');
    // Both ask the same function with the same skills, the same ground and the same low walk.
    const rule = /const pacePermille = footPermille\(pace, \{\s*running: [\s\S]*?plain: [\s\S]*? : null,\s*low: ([^,\n]+), softStep, boonPermille: rogueMoveSpeed,\s*skillPermille: huntersStride \* HUNTERS_STRIDE_PERCENT \* 10 \+ pathfinderPermille\(pathfinder, worn\),\s*\}\);/u;
    expect(text.match(rule)?.[1]).toBe('intent.low && mayWalkLow'); expect(client.match(rule)?.[1]).toBe('walksLow');
    // Both take the base speeds from the content, and give a horse the same skill.
    expect(text).toMatch(/pace = travelPace\(wildlifeRegistry\)/u); expect(client).toMatch(/const pace = travelPace\(snapshot\.content\.registry\);/u);
    expect(text).toMatch(/horsePermille\(horsemanship\)/u); expect(client).toMatch(/horsePermille\(explorerSkills\(snapshot\)\.horsemanship\)/u);
    // And both make of it what roots, frost and fear leave.
    for (const code of [text, client]) expect(code).toMatch(/permille: stepPermille \} = stepWithStatus\([\s\S]{0,300}, pacePermille\);/u);
    expect(client).toMatch(/recordPredictedStep\([\s\S]{0,160}: stepPermille,/u);
    expect(text).toMatch(/const worn = pathfinder === 0 \? undefined\s*: biomeWalked\(tickLiveMapRuntime\?\.staticView\.biomeAt\(Math\.floor\(beforeX[^;]*, player, movementCollision\);/u);
    expect(client).toMatch(/const worn = pathfinder === 0 \? undefined\s*: biomeWalked\(terrainBiomeAt\(renderTerrainFor\(snapshot\), Math\.floor\(predicted\.position\.x[^;]*, predicted, worldCollision\);/u);
    // A cart finds the same road below it, on a bridge too, whether the world or the client moves it.
    expect(text).toMatch(/haul\.step\(player, walks \?\? 'idle', movementCollision, row\.spaceId !== TOPSIDE_SPACE_ID \? null\s*: biomeWalked\(tickLiveMapRuntime/u);
    expect(readFileSync(new URL('../../client/src/horse-carts.ts', import.meta.url), 'utf8')).toMatch(/const biome = biomeWalked\(this\.biome\([^;]*, player, this\.map\);/u);
    // The faster step covers more ground, and rank 0 is the plain step.
    const start = { position: { x: 3_333, y: 4_444 }, facing: 'right', moving: false, location: 'estate' } as sim.PlayerState;
    const open = { width: 400, height: 400, blocked: new Uint8Array(160_000) } as sim.CollisionMap;
    const walk = (rank: number) => {
      let player = start;
      for (let step = 0; step < 600; step += 1) player = sim.movePlayerAtSpeedPermille(player, 'right', open, sim.footPermille(sim.USUAL_TRAVEL_PACE, { running: null, low: false, skillPermille: sim.pathfinderPermille(rank, 'dirt_terrace') }));
      return player.position.x - start.position.x;
    };
    expect(walk(1) / walk(0)).toBeCloseTo(1.05, 2);
    expect(walk(3) / walk(0)).toBeCloseTo(1.15, 2);
  });
});
