import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');

function sourceBetween(startAnchor: string, endAnchor: string): string {
  const start = source.indexOf(startAnchor);
  const end = source.indexOf(endAnchor, start + startAnchor.length);
  expect(start, startAnchor).toBeGreaterThanOrEqual(0);
  expect(end, endAnchor).toBeGreaterThan(start);
  return source.slice(start, end);
}

describe('per-player quest authority', () => {
  it('keeps quest state, baselines, rewards, and instanced props private', () => {
    const schema = sourceBetween('const player_quest = table(', 'const homestead_guest = table(');
    for (const name of [
      'player_quest', 'player_quest_baseline', 'player_skill_track',
      'quest_world_item', 'player_quest_reach_presence', 'player_quest_flag', 'player_thought',
    ]) {
      expect(schema).toContain(`name: '${name}'`);
    }
    expect(schema).not.toContain('public: true');
    expect(source).toContain("name: 'own_player_quests', public: true");
    expect(source).toContain("name: 'own_player_quest_baselines', public: true");
    expect(source).toContain("name: 'own_player_skill_tracks', public: true");
    expect(source).toContain("name: 'own_quest_world_items', public: true");
  });

  it('keeps stages private too, and hands each player only their own', () => {
    const runs = readFileSync(new URL('./quest-runs.ts', import.meta.url), 'utf8'), schema = runs.slice(runs.indexOf('export const player_quest_run = table('), runs.indexOf('type Identity ='));
    expect(schema).toContain("name: 'player_quest_run'");
    expect(schema).not.toContain('public: true');
    expect(sourceBetween('export const ownPlayerQuestRuns =', 'function villageOrderVintageRank(')).toContain('player_quest_run.by_identity.filter(ctx.sender)');
  });

  it('allows the quest owner to track and untrack an active quest', () => {
    const reducer = sourceBetween('export const setQuestPinned =', 'export const abandonQuest =');
    expect(reducer).toContain('requireAuthorizedSender(');
    expect(reducer).toContain("row.state === 'turned_in'");
    expect(reducer).toContain('player_quest.id.update({ ...row, pinned })');
  });

  it('authorizes and validates the private book against live quest, surface, and reach rows', () => {
    const reducer = sourceBetween('export const pickupQuestWorldItem =', 'export const setQuestPinned =');
    const auth = reducer.indexOf('requireAuthorizedSender(');
    expect(auth).toBeGreaterThanOrEqual(0);
    expect(reducer.indexOf('quest_world_item.id.find')).toBeGreaterThan(auth);
    expect(reducer).toContain("quest.state !== 'active'");
    expect(reducer).toContain('world_surface.id.find(item.surfaceId)');
    expect(reducer).toContain('tileTargetWithinFixedReach(');
    expect(reducer).toContain("objective?.kind === 'collect'");
    expect(reducer).toContain('requirement.itemKind === item.itemKind');
    expect(reducer).toContain("insertPlayerCarriedItem(ctx, item.itemKind, 1)");
    expect(reducer.indexOf('insertPlayerCarriedItem(ctx, item.itemKind, 1)'))
      .toBeLessThan(reducer.indexOf('quest_world_item.id.delete'));
    expect(reducer).toContain('refreshPlayerQuests(ctx, ctx.sender, authorityTick)');
  });

  it('retires caller debug reset in favour of the exact-player admin reset', () => {
    expect(source).not.toContain('export const resetMyQuestProgress =');
    const reducer = sourceBetween('export const adminResetQuests =', 'function adminPositionPointAtTile(');
    expect(reducer).toContain("operation: 'reset_quests'");
    expect(reducer).toContain('adminProgressionMutationBase(input)');
  });

  it('lets a player abandon only their own active quest and cleans quest-owned state', () => {
    const reducer = sourceBetween('export const abandonQuest =', 'export const setDisplayName =');
    expect(reducer).toContain('requireAuthorizedSender(');
    // What goes and what stays is played in `quest-runs.test.ts`.
    expect(reducer).toContain('abandonOwnQuest(ctx, questServices, questId, ');
  });
});
