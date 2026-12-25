import { bootstrapContentRegistry, childrenOf } from '@orchard/sim';
import { expect, it } from 'vitest';
import { personRemark, type RemarkWorld } from './gameplay-people-remarks.js';

const world: RemarkWorld = { authorityTick: 0n, calendarTick: 0n, season: 'spring', sky: { raining: false, cloudShadow: 0, wind: 0 }, statistics: [], quests: [] };

it('every child has something to say while awake, and nothing in their sleep', () => {
  const children = [...childrenOf(bootstrapContentRegistry()).values()]; expect(children.length).toBeGreaterThan(0);
  for (const child of children) for (let turn = 0n; turn < 8n; turn += 1n) {
    const says = (wanderDirection: string) => personRemark(child, { id: BigInt(child.runtimeId), wanderDirection }, { ...world, authorityTick: turn * 800n });
    expect(says('play'), child.id).toBeTruthy(); expect(says('walking'), child.id).toBeTruthy(); expect(says('sleep'), child.id).toBeUndefined();
  }
});
