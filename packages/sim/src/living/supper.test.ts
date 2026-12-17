import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '../content/bootstrap-registry.js';
import { rehearseSupper, type SupperScenario } from './supper.js';
import { innFixture } from './towns.js';

const registry = bootstrapContentRegistry();
const plan = innFixture(registry);
const run = (scenario: SupperScenario) => rehearseSupper(registry, plan, scenario);

describe('Willow Lantern evening deliveries', () => {
  it.each([['normal', 'Wren'], ['tired', 'Otto']] as const)('settles a %s shift with %s once', (scenario, porter) => {
    const result = run(scenario);
    const id = result.bids.find(p => p.name === porter)!.id;
    expect(result).toMatchObject({ selected: porter, landing: 0, remaining: 0, served: 6, cooked: 3,
      receipt: { worker: id, tick: 6400, wage: 30, quantity: 3, item: 'raw_fish' } });
    expect(result.accounts.filter(a => a.id !== 'inn' && a.bronze > 0)).toEqual([{ id, bronze: 30 }]);
    expect(result.accounts.find(a => a.id === 'inn')?.bronze).toBe(470);
    expect(run(scenario)).toEqual(result);
  });

  it('lets the tired preferred porter choose sleep while a substitute takes the job', () => {
    expect(run('tired').bids[0]).toMatchObject({ name: 'Wren', preferred: 'bed', reason: 'urgent',
      rejected: [{ id: 'supper-fish', reason: 'urgent relief required' }] });
  });

  it('leaves an inaccessible lot unclaimed', () => {
    const result = run('blocked');
    expect(result).toMatchObject({ selected: null, landing: 3, served: 3, receipt: null });
    for (const bid of result.bids) expect(bid.rejected).toContainEqual({ id: 'supper-fish', reason: 'road closed' });
    expect(result.accounts.map(a => a.bronze)).toEqual([500, 0, 0]);
  });

  it('returns the whole lot on an urgent interruption without paying a wage', () => {
    const result = run('interrupted');
    expect(result).toMatchObject({ selected: 'Wren', interruption: 'urgent', landing: 3,
      receipt: null, cooked: 0, served: 3 });
    expect(result.accounts.map(a => a.bronze)).toEqual([500, 0, 0]);
  });

  it('never draws on the second town to fund the inn', () => {
    const short = innFixture(registry);
    short.towns[0]!.shifts = [];
    short.towns[0]!.budgetBronze = 29;
    expect(() => rehearseSupper(registry, short, 'normal')).toThrow('insufficient funds');
    expect(short.towns[1]!.budgetBronze).toBe(100);
  });
});
