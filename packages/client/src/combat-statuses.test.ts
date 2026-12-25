import { describe, expect, it } from 'vitest';
import { ownStatuses, statusEffects } from './combat-statuses.js';

const row = (more: object = {}) => ({ subject: 'player:ab', kind: 'burning', spaceId: 0, amount: 30, since: 100n, until: 160n, ...more });
describe('the statuses of the player who looks', () => {
  it('are their own, of this place, not over, and no state of a spell', () => {
    const rows = [row(), row({ subject: 'player:cd' }), row({ spaceId: 3 }), row({ kind: 'poisoned', until: 120n }), row({ kind: 'mending' }), row({ kind: 'steady' }), row({ subject: 'npc:5' })];
    expect(ownStatuses(rows, 'ab', 0, 120n)).toEqual([{ kind: 'burning', amount: 30, since: 100n, until: 160n }]);
    expect(ownStatuses(rows, null, 0, 120n)).toEqual([]);
  });
  it('stand among the effects with the time they have left', () => {
    expect(statusEffects(ownStatuses([row()], 'ab', 0, 120n), 120n)).toEqual([{ effectKind: 'status_burning', name: 'Burning', stacks: 1, harmful: true, remainingTicks: 40, durationTicks: 60 }]);
  });
});
