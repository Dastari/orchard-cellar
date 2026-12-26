import { readFileSync } from 'node:fs';
import { bootstrapContentRegistry, TOWN_ALARM } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { ringTownAlarm } from './town-bell.js';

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
    const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), from = source.indexOf('export const visibleWorldSpeech ='), view = source.slice(from, source.indexOf('\nexport const ', from));
    expect(view).toContain('world_speech.by_space.filter(TOWN_ALARM.spaceId)');
  });
});
