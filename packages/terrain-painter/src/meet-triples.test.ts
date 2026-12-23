import { describe, expect, it } from 'vitest';
import { proof, TRIPLES } from './ground/meet-proof.mjs';

describe('three lands that meet', () => {
  const hoods = new Set<number>();
  it.each(TRIPLES.map((names, seed) => [names.join(', '), names, seed] as const))('%s', (_, names, seed) => {
    const found = proof(names, seed);
    found.hoods.forEach(hood => hoods.add(hood));
    expect([found.holes, found.wrong]).toEqual([0, 0]);
    expect(found.straight).toBeLessThan(48);
    expect(found.off).toBeLessThanOrEqual(6);
    expect(found.shares).toBeLessThan(1e-9);
  });

  it('saw nearly every way eight neighbours can lie', () => expect(hoods.size).toBeGreaterThan(245));
});
