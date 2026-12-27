import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { chanceNumber } from './chance.js';
import * as sim from '@orchard/sim';

const source = ts.createSourceFile('index.ts', readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
const FUNCTIONS = ['completeRogueEnemyDefeat', 'finishWonRogueRuns', 'beginRogueReward', 'insertRogueOffers', 'insertRogueExits', 'isRogueRoomKind'];
const REDUCERS = ['chooseRogueReward', 'skipRogueReward'];
function load(dependencies: Record<string, unknown>) {
  const functions = FUNCTIONS.map(name => source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name)!.getText(source));
  const reducers = REDUCERS.map(name => {
    const declaration = source.statements.flatMap(node => ts.isVariableStatement(node) ? [...node.declarationList.declarations] : []).find(node => node.name.getText(source) === name)!;
    return `const ${name} = ${(declaration.initializer as ts.CallExpression).arguments.find(ts.isArrowFunction)!.getText(source)};`;
  });
  const code = ts.transpileModule(`${[...functions, ...reducers].join('\n')}\nreturn {${[...FUNCTIONS, ...REDUCERS].join(',')}};`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(dependencies), code)(...Object.values(dependencies));
}
/** A run of the older kind has no row of its own in delve-run.ts. */
const OLDER_RUN = { delveState: () => null, delveExitRows: () => null, requireDelveTurn: () => undefined, shareDelveHealing: () => undefined, delveServices: {}, delveRoomWon: () => { throw new Error('older run'); }, spawnDelveWave: () => { throw new Error('older run'); } };
interface Offer { id: string; runId: bigint; slot: number; upgradeId: string; rarity: string; magnitudePermille: number; cost: number }
function fixture(patch: Partial<{ roomNumber: number; roomKind: string; phase: string; wave: number; maximumWaves: number; currency: number }> = {}, draw = 1) {
  let run = { id: 1n, seed: 9456, roomNumber: 6, roomKind: 'shop', phase: 'reward', wave: 0, maximumWaves: 0, currency: 60, updatedTick: 5n, theme: 'volcanic', ...patch };
  const offers = new Map<string, Offer>(), exits = new Map<string, unknown>(), upgrades = new Map<string, { id: string; magnitudePermille: number; stacks: number }>();
  let tally: { runId: bigint; foes: number } | null = null, alive = 0, tick = 100n;
  const finished: unknown[] = [], waves: number[] = [];
  const ctx = { sender: 'player', senderAuth: { jwt: {} }, db: {
    chance_key: { id: { find: () => ({ a: draw, b: 2, c: 3, d: 4 }) } },
    membership: { identity: { find: () => null } }, world_clock: { id: { find: () => ({ authorityTick: tick }) } }, player_stats: { identity: { find: () => null } },
    rogue_run: { iter: () => [run], id: { update: (row: typeof run) => { run = row; } } },
    rogue_enemy_profile: { by_run: { filter: () => [{ npcId: 1n }] } }, world_npc: { id: { find: () => ({ health: alive }) } },
    rogue_run_tally: { insert: (row: { runId: bigint; foes: number }) => { tally = row; }, runId: { find: () => tally, update: (row: { runId: bigint; foes: number }) => { tally = row; } } },
    rogue_reward_offer: { insert: (row: Offer) => { offers.set(row.id, row); }, by_run: { filter: () => offers.values() }, id: { find: (id: string) => offers.get(id) ?? null, delete: (id: string) => offers.delete(id) } },
    rogue_room_exit: { insert: (row: { id: string }) => { exits.set(row.id, row); } },
    rogue_run_upgrade: { insert: (row: { id: string; magnitudePermille: number; stacks: number }) => { upgrades.set(row.id, row); },
      id: { find: (id: string) => upgrades.get(id) ?? null, update: (row: { id: string; magnitudePermille: number; stacks: number }) => { upgrades.set(row.id, row); } } },
  } };
  const api = load({ ...sim, chanceNumber, SenderError: Error, requireAuthorizedSender: () => undefined, ...OLDER_RUN, accountOf: (id: unknown) => id, rogueRunForIdentity: () => run,
    contentRegistry: () => sim.bootstrapContentRegistry(), resolvedStatsForRow: () => null, ROGUE_ENDING_TICKS: 32n,
    spawnRogueWave: (_ctx: unknown, _run: unknown, wave: number) => { waves.push(wave); }, finishRogueRun: (_ctx: unknown, row: unknown) => { finished.push(row); } });
  if (run.phase === 'reward') api.insertRogueOffers(ctx, run);
  return { get run() { return run; }, offers, exits, upgrades, finished, waves, get foes() { return tally?.foes ?? 0; },
    choose: (slot: number) => api.chooseRogueReward(ctx, { slot }), leave: () => api.skipRogueReward(ctx),
    beat: (living = 0) => { alive = living; api.completeRogueEnemyDefeat(ctx, run, tick); }, tick: (at: bigint) => { tick = at; api.finishWonRogueRuns(ctx, at); } };
}

describe('the course of a Delve run', () => {
  it('draws new stock independently of the room, keeping the prices and the displayed choices', () => {
    const first = fixture(), second = fixture({}, 2);
    expect(second.run).toEqual(first.run);
    expect([...second.offers.values()]).not.toEqual([...first.offers.values()]);
    expect([...second.offers.values()].map(offer => offer.cost)).toEqual([24, 27, 30]);
    const chosen = [...second.offers.values()][0]!;
    second.choose(chosen.slot);
    expect([...second.upgrades.values()]).toMatchObject([{ upgradeId: chosen.upgradeId, magnitudePermille: chosen.magnitudePermille }]);
  });

  it('lets a player buy at the Trader as long as the embers last, each thing once, and leave whenever they like', () => {
    const f = fixture();
    expect([...f.offers.values()].map(offer => offer.cost)).toEqual([24, 27, 30]);
    f.choose(0);
    expect(f.run).toMatchObject({ phase: 'reward', currency: 36 }); expect(f.offers.size).toBe(2); expect(f.exits.size).toBe(0);
    expect(() => f.choose(0)).toThrow('reward_not_ready');
    f.choose(1);
    expect(f.run).toMatchObject({ phase: 'reward', currency: 9 }); expect(f.upgrades.size).toBe(2);
    expect(() => f.choose(2)).toThrow('not_enough_run_currency');
    f.leave();
    expect(f.run.phase).toBe('doors'); expect(f.offers.size).toBe(0); expect(f.exits.size).toBe(3); expect(f.run.currency).toBe(9);
  });
  it('opens the doors by itself when the Trader has nothing left', () => {
    const f = fixture({ currency: 200 }); f.choose(2); f.choose(0); f.choose(1);
    expect(f.run).toMatchObject({ phase: 'doors', currency: 119 }); expect(f.exits.size).toBe(3);
  });
  it('ends the choice after one boon everywhere else, and never lets it be skipped', () => {
    const f = fixture({ roomKind: 'elite', currency: 0 });
    expect(() => f.leave()).toThrow('shop_skip_not_available');
    f.choose(1);
    expect(f.run.phase).toBe('doors'); expect(f.offers.size).toBe(0); expect(f.upgrades.size).toBe(1);
  });
  it('counts what falls and goes straight to the ending after the last guardian, a moment later and once', () => {
    const f = fixture({ roomNumber: 11, roomKind: 'boss', phase: 'combat', wave: 1, maximumWaves: 3 });
    f.beat(7); expect(f.foes).toBe(1); expect(f.waves).toEqual([]);
    f.beat(); expect(f.waves).toEqual([2]); expect(f.run).toMatchObject({ phase: 'combat', wave: 2 });
    f.beat();
    expect(f.foes).toBe(3); expect(f.run.phase).toBe('complete'); expect(f.offers.size).toBe(0); expect(f.finished).toEqual([]);
    f.tick(120n); expect(f.finished).toEqual([]);
    f.tick(132n); expect(f.finished).toHaveLength(1);
  });
  it('still offers a boon after the first two guardians', () => {
    const f = fixture({ roomNumber: 7, roomKind: 'boss', phase: 'combat', wave: 2, maximumWaves: 3 }); f.beat();
    expect(f.run.phase).toBe('reward'); expect(f.offers.size).toBe(3); f.tick(1_000n); expect(f.finished).toEqual([]);
  });
});
