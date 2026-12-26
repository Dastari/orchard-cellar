import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import * as sim from '@orchard/sim';
import { npcBehaviourDefinitionId } from './behaviour/npc-target.js';

const sourceText = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
const source = ts.createSourceFile('index.ts', sourceText, ts.ScriptTarget.Latest, true);

function declaration(name: string): string {
  for (const node of source.statements) {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) return node.getText(source);
    if (!ts.isVariableStatement(node)) continue;
    for (const row of node.declarationList.declarations) {
      if (row.name.getText(source) !== name || !row.initializer || !ts.isCallExpression(row.initializer)) continue;
      const callback = row.initializer.arguments.find(ts.isArrowFunction);
      if (callback !== undefined) return `const ${name}=${callback.getText(source)};`;
    }
  }
  throw new Error(`missing production declaration:${name}`);
}

const bootstrap = sim.bootstrapContentRegistry();
const original = bootstrap.npcs.get('npc:willow_storekeeper')!;
const renamed = { ...original, id: 'npc:harbour_provisioner' as const };
const activeNpcs = new Map(bootstrap.npcs);
activeNpcs.delete(original.id);
activeNpcs.set(renamed.id, renamed);
const activeRegistry = { ...bootstrap, npcs: activeNpcs };

const npc = Object.freeze({
  id: BigInt(original.runtimeId),
  kind: original.runtimeKind ?? original.id.slice('npc:'.length),
  displayName: original.displayName,
  x: 0,
  y: 0,
  homeX: 0,
  homeY: 0,
  chunkX: 0,
  chunkY: 0,
  facing: 'down',
  moving: true,
  rider: undefined,
  wanderDirection: 'walk',
  nextDecisionTick: 1n,
  authorityTick: 1n,
  health: 100,
  spaceId: 0,
  lastHitCritical: false,
  panicUntilTick: undefined,
  panicSource: undefined,
  panicSourceX: 0,
  panicSourceY: 0,
});

function registryWithNpc(retired: boolean | 'missing') {
  const npcs = new Map(activeNpcs);
  if (retired === 'missing') npcs.delete(renamed.id);
  else npcs.set(renamed.id, { ...renamed, retired });
  return { ...activeRegistry, npcs };
}

describe('active NPC runtime authority', () => {
  it('resolves behaviour identity through active authored content without synthesizing a fallback id', () => {
    const code = ts.transpileModule(
      `${declaration('behaviourNpcSnapshot')}\n${declaration('resolvedBehaviourTarget')}\nreturn resolvedBehaviourTarget;`,
      { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
    ).outputText;
    let registry = activeRegistry;
    const resolve = new Function(
      'contentRegistry',
      'npcBehaviourDefinitionId',
      'TILE_SIZE_FIXED',
      code,
    )(
      () => registry,
      npcBehaviourDefinitionId,
      sim.TILE_SIZE_FIXED,
    ) as (ctx: unknown, kind: string, id: bigint) => { ref: { definitionId: string } } | null;
    const ctx = { db: {
      world_npc: { id: { find: (id: bigint) => id === npc.id ? npc : null } },
      world_wildlife_profile: { npcId: { find: () => null } },
      outdoor_enemy_profile: { npcId: { find: () => null } },
      rogue_enemy_profile: { npcId: { find: () => null } },
    } };

    expect(resolve(ctx, 'npc', npc.id)?.ref.definitionId).toBe(renamed.id);
    registry = registryWithNpc(true);
    expect(resolve(ctx, 'npc', npc.id)).toBeNull();
    registry = registryWithNpc('missing');
    expect(resolve(ctx, 'npc', npc.id)).toBeNull();
    expect(sourceText).not.toContain("runtimeNpcDefinition(contentRegistry(ctx), npc)?.id ?? `npc:${npc.kind}`");
  });

  it('revalidates an open merchant session before consulting its shop dialogue', () => {
    const code = ts.transpileModule(
      `${declaration('activeMerchantSession')}\n${declaration('personWithinReach')}\nreturn activeMerchantSession;`,
      { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
    ).outputText;
    let registry = activeRegistry;
    const dialogue = vi.fn(sim.runtimeDialogueDefinition);
    const session = new Function(
      'SenderError',
      'contentRegistry',
      'runtimeNpcDefinition',
      'runtimeDialogueDefinition',
      'npcWithinInteractionReach', 'questPersonSeen', 'questServices', 'deckBetween', 'keeperAsleep',
      code,
    )(
      Error,
      () => registry,
      sim.runtimeNpcDefinition,
      dialogue,
      () => true, () => ({ gone: false }), {}, () => false, sim.keeperAsleep,
    ) as (ctx: unknown, requireShop: boolean) => { npc: typeof npc };
    const active = { npcId: npc.id, dialogueId: 'willow_storekeeper', nodeId: 'shop' };
    const ctx = { sender: 'player', db: {
      active_dialogue: { identity: { find: () => active } },
      player_position: { identity: { find: () => ({ spaceId: 0 }) } },
      world_merchant: { npcId: { find: () => ({ dialogueId: active.dialogueId }) } },
      world_npc: { id: { find: () => npc } },
    } };

    expect(session(ctx, true).npc).toBe(npc);
    // Nobody buys from a shopkeeper who sleeps. One gets them up with a knock (`night-shops.ts`).
    const asleep = { ...npc, id: sim.nightKeepers(activeRegistry)[0]!.npcId, wanderDirection: 'sleep' }, inBed = { ...ctx, db: { ...ctx.db, world_npc: { id: { find: () => asleep } } } };
    expect(() => session(inBed, true)).toThrow('npc_asleep'); expect(session(inBed, false).npc).toBe(asleep);
    dialogue.mockClear();
    registry = registryWithNpc(true);
    expect(() => session(ctx, true)).toThrow('npc_not_interactable');
    expect(dialogue).not.toHaveBeenCalled();
    registry = registryWithNpc('missing');
    expect(() => session(ctx, true)).toThrow('npc_not_interactable');
    expect(dialogue).not.toHaveBeenCalled();
  });

  it('opens renamed active NPC dialogue and rejects retired or missing content before every write', () => {
    const code = ts.transpileModule(
      `${declaration('personWithinReach')}\n${declaration('interactNpc')}\nreturn interactNpc;`,
      { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
    ).outputText;
    let registry = activeRegistry;
    const openBoard = vi.fn();
    const updateNpc = vi.fn();
    const insertDialogue = vi.fn();
    const clearStash = vi.fn();
    const statistic = vi.fn();
    const remember = vi.fn(() => 'Good to see you again.');
    let seen: { gone: boolean; standIn?: { spaceId: number; tileX: number; tileY: number } } = { gone: false };
    let hour = 12;
    let dialogueId = 'willow_storekeeper';
    const interact = new Function(
      'requireAuthorizedSender', 'mountedNpcFor', 'npcWithinInteractionReach',
      'contentRegistry', 'runtimeNpcDefinition', 'runtimeDialogueDefinition',
      'updateWorldNpc', 'npcFacingTowardPoint', 'parseNpcFacing',
      'clearActiveHearthStash', 'recordPlayerStatistic', 'SenderError', 'rememberInteraction', 'favourTick', 'isQuestOwnNpcId',
      'questPersonSeen', 'questStandsFor', 'questServices', 'TILE_SIZE_FIXED', 'deckBetween', 'childAsleep', 'keeperAsleep', 'gameHour', 'cropCalendarTick', 'openBoard', code,
    )(
      () => {}, () => null, () => true,
      () => registry, sim.runtimeNpcDefinition, sim.runtimeDialogueDefinition,
      updateNpc, () => 'left', () => 'down',
      clearStash, statistic, Error, remember, () => 9n, (id: bigint) => id === 77n,
      () => seen, (_ctx: unknown, _s: unknown, id: bigint) => id === 77n ? npc.id : undefined, {}, sim.TILE_SIZE_FIXED, () => false, sim.childAsleep, sim.keeperAsleep, () => hour, () => 0n, openBoard,
    ) as (ctx: unknown, request: { npcId: bigint }) => void;
    let there: Omit<typeof npc, 'wanderDirection'> & { wanderDirection: string } = npc;
    const ctx = { sender: { toHexString: () => 'player' }, senderAuth: { jwt: null }, db: {
      membership: { identity: { find: () => null } },
      player_position: { identity: { find: () => ({ spaceId: 0, x: 0, y: 0 }) } },
      world_npc: { id: { find: () => there } },
      world_merchant: { npcId: { find: () => ({ dialogueId }) } },
      world_clock: { id: { find: () => ({ authorityTick: 12n }) } },
      active_dialogue: { identity: { find: () => null }, insert: insertDialogue },
    } };

    interact(ctx, { npcId: npc.id });
    expect(openBoard).toHaveBeenCalledExactlyOnceWith(ctx, registry, renamed.id);
    expect(updateNpc).toHaveBeenCalledOnce();
    expect(insertDialogue).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({socialGreeting: 'Good to see you again.'}));
    expect(remember).toHaveBeenCalledExactlyOnceWith(ctx, 9n, {kind: 'dialogue_open', npcId: npc.id, dialogueId: 'willow_storekeeper'});
    expect(clearStash).toHaveBeenCalledOnce();
    expect(statistic).toHaveBeenCalledTimes(2);

    // Somebody stands in for them, for this player only. The one everybody sees does not turn round, and remembers nothing.
    for (const mock of [updateNpc, insertDialogue, remember]) mock.mockClear();
    seen = { gone: true, standIn: { spaceId: 0, tileX: 1, tileY: 1 } }; interact(ctx, { npcId: 77n });
    expect(insertDialogue).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ npcId: npc.id, dialogueId: 'willow_storekeeper', socialGreeting: '' }));
    expect(updateNpc).not.toHaveBeenCalled(); expect(remember).not.toHaveBeenCalled();
    insertDialogue.mockClear(); seen = { gone: true, standIn: { spaceId: 5, tileX: 1, tileY: 1 } }; expect(() => interact(ctx, { npcId: npc.id })).toThrow('npc_not_interactable');
    seen = { gone: true }; expect(() => interact(ctx, { npcId: npc.id })).toThrow('npc_not_interactable'); expect(insertDialogue).not.toHaveBeenCalled();
    seen = { gone: false };

    // Nobody wakes a sleeping child. Awake, they answer like everybody else.
    const [child] = [...sim.childrenOf(activeRegistry).values()], beds = { ...npc, id: BigInt(child!.runtimeId), kind: child!.runtimeKind!, wanderDirection: 'sleep' };
    for (const mock of [updateNpc, insertDialogue, statistic]) mock.mockClear();
    there = beds; expect(() => interact(ctx, { npcId: beds.id })).toThrow('npc_asleep');
    for (const mock of [updateNpc, insertDialogue, statistic]) expect(mock).not.toHaveBeenCalled();
    there = { ...beds, wanderDirection: 'stand' }; interact(ctx, { npcId: beds.id }); expect(insertDialogue).toHaveBeenCalledOnce(); there = npc;
    insertDialogue.mockClear(); there = { ...npc, id: sim.nightKeepers(activeRegistry)[0]!.npcId, wanderDirection: 'sleep' }; expect(() => interact(ctx, { npcId: there.id })).toThrow('npc_asleep'); expect(insertDialogue).not.toHaveBeenCalled(); there = npc;

    const teacher = activeRegistry.npcs.get('npc:tower_garden')!;
    dialogueId = 'tower_garden';
    there = { ...npc, id: BigInt(teacher.runtimeId), kind: dialogueId };
    statistic.mockClear();
    for (const at of [5, 6, 16, 17]) {
      hour = at;
      interact(ctx, { npcId: there.id });
      expect(insertDialogue).toHaveBeenLastCalledWith(expect.objectContaining({ nodeId: at >= 6 && at < 17 ? 'greeting' : 'off_duty' }));
    }
    expect(statistic.mock.calls.filter(call => call[2] === 'quest_npc_talks')).toHaveLength(2);
    there = npc;
    dialogueId = 'willow_storekeeper';

    for (const unavailable of [registryWithNpc(true), registryWithNpc('missing')]) {
      registry = unavailable;
      openBoard.mockClear();
      updateNpc.mockClear();
      insertDialogue.mockClear();
      remember.mockClear();
      clearStash.mockClear();
      statistic.mockClear();
      expect(() => interact(ctx, { npcId: npc.id })).toThrow('npc_not_interactable');
      expect(openBoard).not.toHaveBeenCalled();
      expect(updateNpc).not.toHaveBeenCalled();
      expect(insertDialogue).not.toHaveBeenCalled();
      expect(remember).not.toHaveBeenCalled();
      expect(clearStash).not.toHaveBeenCalled();
      expect(statistic).not.toHaveBeenCalled();
    }
  });
});
