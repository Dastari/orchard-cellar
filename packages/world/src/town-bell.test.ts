import { readFileSync } from 'node:fs';
import { bootstrapContentRegistry, DEBUG_SPACE_ID, FIRST_HOMESTEAD_SPACE_ID, TOWN_ALARM } from '@orchard/sim';
import { isPrivateSpace } from '@orchard/sim/private-places';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { ringTownAlarm } from './town-bell.js';

const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), file = ts.createSourceFile('index.ts', source, ts.ScriptTarget.Latest, true);
/** A piece of the world as it is written, run with what it is given. */
function real(expression: string, given: Record<string, unknown>): unknown {
  const code = ts.transpileModule(`const it = ${expression};`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(given), `${code}\nreturn it;`)(...Object.values(given));
}
class Refused extends Error {}

type Line = { id: bigint; speaker: unknown; speakerNpcId: unknown; kind: string; body: string; spaceId: number; createdTick: bigint; expiresTick: bigint };
function town() {
  const lines = new Map<bigint, Line>(); let next = 1n;
  const world_speech = { by_space: { filter: (space: number) => [...lines.values()].filter(({ spaceId }) => spaceId === space) }, id: { delete: (id: bigint) => lines.delete(id) },
    insert: (row: Line) => { const line = { ...row, id: next++ }; lines.set(line.id, line); return line; } };
  return { lines, ctx: { db: { world_speech }, databaseIdentity: 'the world', sender: 'a thief' } as unknown as Parameters<typeof ringTownAlarm>[0] };
}

describe('the alarm of the town bell', () => {
  it('rings once, however often the guards ask, and again after three minutes', () => {
    const { lines, ctx } = town(), quiet = BigInt(TOWN_ALARM.quietTicks); expect(quiet).toBe(3600n);
    expect([100n, 101n, 100n + quiet - 1n, 100n + quiet, 101n + quiet].map(tick => ringTownAlarm(ctx, tick))).toEqual([true, false, false, true, false]);
    expect([...lines.values()].map(({ id, createdTick }) => [id, createdTick])).toEqual([[2n, 100n + quiet]]);
  });
  it('names neither the player nor a guard nor a place', () => {
    const { lines, ctx } = town(); ringTownAlarm(ctx, 5n);
    expect([...lines.values()]).toEqual([{ id: 1n, speaker: 'the world', speakerNpcId: undefined, speakerDisplayName: '', kind: 'bell', body: 'The watch rings the bell.', x: 0, y: 0, createdTick: 5n, expiresTick: 3605n, spaceId: TOWN_ALARM.spaceId }]);
  });
  it('lies in a space that no place in the game has, and goes to everybody', () => {
    expect([...bootstrapContentRegistry().spaces.values()].map(({ spaceId }) => spaceId)).not.toContain(TOWN_ALARM.spaceId);
    const from = source.indexOf('export const visibleWorldSpeech ='), view = source.slice(from, source.indexOf('\nexport const ', from));
    expect(view).toContain('world_speech.by_space.filter(TOWN_ALARM.spaceId)');
  });
  it('cannot be spoken by a player, by no kind and in no space', () => {
    const { lines, ctx } = town(), makeNoise = vi.fn(), me = { spaceId: 0, x: 7, y: 9 };
    const speech = file.statements.find((part): part is ts.VariableStatement => ts.isVariableStatement(part) && part.declarationList.declarations[0]?.name.getText(file) === 'sendWorldSpeech')!;
    const reducer = speech.declarationList.declarations[0]!.initializer as ts.CallExpression, speak = real(reducer.arguments[1]!.getText(file), {
      makeNoise, SenderError: Refused, requireAuthorizedSender: () => undefined, accountOf: (who: unknown) => who, normalizeChatMessage: (body: string) => body, CHAT_SEND_COOLDOWN_MICROS: 0n, recordPlayerStatistic: () => undefined,
    }) as (ctx: unknown, said: { kind: string; body: string }) => void;
    const one = <T>(row: T) => ({ identity: { find: () => row }, id: { find: () => row } });
    const player = { ...ctx, sender: 'a speaker', senderAuth: { jwt: null }, timestamp: { microsSinceUnixEpoch: 1n }, db: { world_speech: { ...ctx.db.world_speech, by_speaker: { filter: () => [] } }, membership: one(null), character_profile: one({ nameChosen: true }),
      chat_sender_state: { ...one(null), insert: () => undefined }, player_public: one({ displayName: 'A thief' }), player_position: one(me), world_clock: one({ authorityTick: 1n }) } };
    for (const kind of [TOWN_ALARM.speech, 'Bell', ' bell', '']) expect(() => speak(player, { kind, body: TOWN_ALARM.words })).toThrow(Refused);
    expect(lines.size).toBe(0);
    for (const kind of ['say', 'shout']) speak(player, { kind, body: TOWN_ALARM.words });
    expect(makeNoise.mock.calls).toEqual([[player.db, player.sender, me, 'shout', 1n]]);
    expect([...lines.values()].map(({ kind, spaceId }) => [kind, spaceId])).toEqual([['say', me.spaceId], ['shout', me.spaceId]]);
  });
  it('has a space for itself: no farm, house or run is ever given its number', () => {
    const asked: number[] = [], taken = (_ctx: unknown, spaceId: number) => { asked.push(spaceId); return {}; }, given = {
      SenderError: Refused, contentRegistry: () => ({ compiled: { spaces: [] } }), homesteadForSpace: taken, rogueRunForSpace: taken, activeSpaceDefinition: () => undefined, isPrivateSpace, FIRST_HOMESTEAD_SPACE_ID, DEBUG_SPACE_ID, FIRST_ROGUE_SPACE_ID: 50_000, LAST_ROGUE_SPACE_ID: 59_999 };
    expect(source).toContain('const FIRST_ROGUE_SPACE_ID = 50_000;\nconst LAST_ROGUE_SPACE_ID = 59_999;');
    // Every loop in the world that looks for a free number, with all of them taken.
    const looking = file.statements.filter((part): part is ts.FunctionDeclaration => ts.isFunctionDeclaration(part) && /for \(let spaceId = /u.test(part.getText(file)));
    expect(looking.map(({ name }) => name!.text)).toEqual(['nextRogueSpaceId', 'nextResidenceSpacePair', 'nextHomesteadSpaceId']);
    for (const next of looking) expect(() => (real(next.getText(file), given) as (ctx: unknown) => number)({}), next.name!.text).toThrow(Refused);
    expect(asked.length).toBeGreaterThan(50_000); expect(Math.max(...new Set(asked))).toBeLessThan(TOWN_ALARM.spaceId);
  });
});
