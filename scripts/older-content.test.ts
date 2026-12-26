import { describe, expect, it } from 'vitest';
import * as sim from '../packages/sim/src/index.js';
import { unread } from './older-content.js';

describe('the content of the last release under the code of the next', () => {
  const rows = sim.bootstrapContentRows();
  it('has nothing to say when every row can be read', () => { expect(unread(sim, rows)).toEqual([]); });
  it('names what cannot be read, and why', () => {
    const broken = rows.map(row => row.kind !== 'town_law' ? row : { ...row, json: JSON.stringify({ ...JSON.parse(row.json) as object, guards: undefined }) });
    const [fault, ...more] = unread(sim, broken); expect(more).toEqual([]); expect(fault!.id).toMatch(/^town_law:/u); expect(fault!.message).toContain('guards');
  });
});
