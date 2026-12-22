import { describe, expect, it } from 'vitest';
import { uiMachineSample } from '../../lab/machine-samples.js';

const crucible = (state: string) => uiMachineSample('crucible', state).model;

describe('the crucible window', () => {
  it('gives each metal its own place with its own need', () => {
    expect(crucible('working').inputs.map(({ slot, itemKind, need }) => ({ slot, itemKind, need }))).toEqual([{ slot: 'entity:0', itemKind: 'copper_bar', need: 3 }, { slot: 'entity:3', itemKind: 'tin_bar', need: 1 }]);
    expect(crucible('working').made).toMatchObject({ itemKind: 'bronze_bar', rate: expect.stringMatching(/^Makes 4 from 3 .+ and 1 .+ in 1 min$/u) });
  });

  it('names the metal that is missing, and only that one', () => {
    const model = crucible('no-tin');
    expect(model.status).toMatchObject({ state: 'needs', title: expect.stringMatching(/^1 tin bar missing$/iu) });
    expect(model.inputs.map(({ tone }) => tone)).toEqual([undefined, 'warn']);
  });

  it('counts pours, not bars, for its coal', () => {
    const lines = JSON.stringify(crucible('working').cards);
    expect(lines).toMatch(/Enough for \d+ pours?/u); expect(lines).not.toMatch(/Enough for \d+ bars?/u);
  });

  it('asks for coal, room or metal, whichever stops it', () => {
    expect(crucible('out-of-fuel').status.state).not.toBe('working');
    expect(crucible('full').status.title).toBe('The mould is full');
    expect(crucible('ready').status).toMatchObject({ state: 'ready', action: { label: 'Collect' } });
    expect(crucible('empty').status).toMatchObject({ state: 'needs' });
  });
});
