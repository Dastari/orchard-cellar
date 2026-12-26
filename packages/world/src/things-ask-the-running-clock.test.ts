import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { authorityTickAtDayProgress, calendarAtAuthorityTick, TILE_SIZE_FIXED, TOPSIDE_SPACE_ID } from '@orchard/sim';

/** `world_environment.calendarTick` is the date of the moment in which somebody last turned the clock. It does not run. */
const source = ts.createSourceFile('index.ts', readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
const text = (name: string): string => {
  const found = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
  if (found === undefined) throw new Error(`missing production declaration:${name}`);
  return found.getText(source);
};
const at = (hour: number): bigint => authorityTickAtDayProgress(0n, ((hour - 6 + 24) % 24) / 24), TURNED = at(9), NOW = at(22);
const minute = (tick: bigint): number => { const { hour, minute: past } = calendarAtAuthorityTick(tick); return hour * 60 + past; }, LATE = minute(NOW);
const one = (row: unknown) => ({ identity: { find: () => row } }), none = { by_identity: { filter: () => [] } };
const ctx = { db: {
  world_clock: { id: { find: () => ({ authorityTick: 77n }) } }, world_environment: { id: { find: () => ({ calendarTick: TURNED }) } },
  player_survival: one({ hungerCenti: 1 }), player_stats: one({ vigourCenti: 1 }), player_wallet: one({ balanceBronze: 0n }), membership: one(null),
  player_quest: none, player_statistic: none, player_skill_node: none, player_known_recipe: none,
} };
type Snapshot = { readonly tick: bigint; readonly calendar: { readonly minuteOfDay: number } };
const dependencies: Record<string, unknown> = {
  calendarAtAuthorityTick, TILE_SIZE_FIXED, TOPSIDE_SPACE_ID, cropCalendarTick: () => NOW, createAuthorityBehaviourSnapshot: (input: Snapshot) => input,
  behaviourRegistrySnapshot: () => ({}), contentRegistry: () => ({ definitions: new Map() }), homesteadForSpace: () => null, accountOf: (id: unknown) => id, activeSpaceDefinition: () => null, instanceForSpace: () => null,
  carriedPlayerCellRows: () => [], behaviourItemSnapshot: () => null, homesteadRoleFor: () => null, mountedNpcFor: () => null, handsOccupiedFor: () => false, nearbyBehaviourObjects: () => [],
};
const load = (name: string): (...all: unknown[]) => Snapshot =>
  new Function(...Object.keys(dependencies), `${ts.transpileModule(text(name), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText};return ${name};`)(...Object.values(dependencies));

it('tells the rules of a thing the hour of now, for a player and for a timer (BUG-259)', () => {
  expect(minute(TURNED)).toBeLessThan(12 * 60); expect(LATE).toBeGreaterThan(21 * 60);
  const player = { toHexString: () => 'me' };
  expect(load('playerBehaviourSnapshot')(ctx, player, { spaceId: 0, x: 0, y: 0 })).toMatchObject({ tick: 77n, calendar: { minuteOfDay: LATE } });
  expect(load('timerBehaviourSnapshot')(ctx, { spaceId: '0' })).toMatchObject({ tick: 77n, calendar: { minuteOfDay: LATE } });
});
it('lights the street lamps by the hour of now, when a rule sets one and when a new map goes live (BUG-259)', () => {
  const all = source.text.replace(/\s/gu, '');
  expect(all).toContain('streetlampState(plan.stateJson,cropCalendarTick(ctx))');
  expect(all).toContain('settleTownStreetlamps(ctx,cropCalendarTick(ctx),liveIslandCollisionRuntime(ctx))');
});
