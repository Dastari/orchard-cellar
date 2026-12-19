import { expect, it, vi } from 'vitest';
import { applyTownAction, townActions, townStatus } from './activation.js';

const empty = { generation: 0, town: '', revision: 0, enabled: false, running: false };
const staged = { town: { id: 'yarrow-fold' }, revision: 6 };
const active = { generation: 1, town: staged.town.id, revision: 6, enabled: true, running: true };
const start = townActions(empty, staged)[0]!;

it('starts only a fetched revision and resumes the retained copy after a new save', () => {
  expect(townActions(empty)).toEqual([]);
  expect(townActions(empty, { town: { id: 'willowharbour' }, revision: 1 })).toEqual([]);
  expect(start).toEqual({ target: active.town, revision: 6, expectedGeneration: 0, action: 'activate' });
  const changed = { ...staged, revision: 7 };
  expect(townActions({ ...active, running: false }, changed)).toEqual([
    { ...start, expectedGeneration: 1, action: 'deactivate' },
  ]);
  expect(townActions({ ...active, generation: 2, enabled: false, running: false }, changed)).toEqual([
    { ...start, expectedGeneration: 2, action: 'resume' },
    { ...start, expectedGeneration: 2, revision: 7 },
  ]);
});

it('verifies a single write and refuses to retry stale or suspended activations', async () => {
  for (const status of [
    active,
    { ...active, generation: 2 },
    { ...active, revision: 7 },
    { ...active, running: false },
  ]) {
    const send = vi.fn(async () => {});
    const result = applyTownAction(start, send, async () => JSON.stringify(status));
    if (status === active) await expect(result).resolves.toEqual(active);
    else await expect(result).rejects.toThrow(/Refresh/);
    expect(send).toHaveBeenCalledExactlyOnceWith(start);
  }
  expect(() => townStatus(JSON.stringify({ ...empty, running: true }))).toThrow();
  expect(() => townStatus(JSON.stringify({ ...active, generation: -1 }))).toThrow();
});
