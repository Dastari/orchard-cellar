import { describe, expect, it } from 'vitest';
import npcsJson from '../../../assets/content/npcs.json' with { type: 'json' };

import { DIALOGUE_DEFINITIONS } from '../dialogue.js';
import { QUEST_DEFINITIONS } from '../quests.js';
import {
  parseDialogueDefinition,
  parseNpcDefinition,
  parseQuestDefinition,
} from './npc-definition.js';
import { bootstrapContentDefinitions } from './bootstrap-registry.js';
import { validateContentDefinitions } from './validate.js';

describe('NPC/dialogue/quest content definitions', () => {
  const definitionsOfKind = <K extends 'npc' | 'dialogue' | 'quest'>(kind: K) => (
    bootstrapContentDefinitions().filter(
      (definition): definition is Extract<ReturnType<typeof bootstrapContentDefinitions>[number], { kind: K }> => definition.kind === kind,
    )
  );
  const bootstrapNpcDefinitions = () => [...definitionsOfKind('npc')]
    .sort((left, right) => Number(left.runtimeId) - Number(right.runtimeId));
  const bootstrapDialogueDefinitions = () => definitionsOfKind('dialogue');
  const bootstrapQuestDefinitions = () => definitionsOfKind('quest');

  it('round-trips every bootstrap definition through its versioned parser', () => {
    for (const definition of bootstrapNpcDefinitions()) expect(parseNpcDefinition(JSON.stringify(definition))).toEqual(definition);
    for (const definition of bootstrapDialogueDefinitions()) expect(parseDialogueDefinition(JSON.stringify(definition))).toEqual(definition);
    for (const definition of bootstrapQuestDefinitions()) expect(parseQuestDefinition(JSON.stringify(definition))).toEqual(definition);
  });

  it('stores expanded mount, fishing-cycle, and starter projection fields in authored JSON', () => {
    const boat = npcsJson.find(({ id }) => id === 'npc:boat')!;
    const horse = npcsJson.find(({ id }) => id === 'npc:horse')!;
    const fisher = npcsJson.find(({ id }) => id === 'npc:fisherman_fin')!;
    expect(boat.mount).toMatchObject({ adapter: 'boat', reachFixed: 768 });
    expect(horse).toMatchObject({
      mount: {
        adapter: 'horse', reachFixed: 512, dismountDistanceFixed: 288,
        jump: { maximumBlockedTiles: 3, maximumApproachTiles: 1, durationTicks: 10 },
        wander: { radiusFixed: 768, speedFixed: 8, blockedRetryTicks: 8 },
      },
      wildlifeProfile: { species: 'horse', variant: 0, packId: '0', habitat: 'pasture' },
    });
    expect(fisher.ai).toMatchObject({
      kind: 'fishing_cycle', castTicks: 20, reelTicks: 20, barkChanceOneIn: 5,
      waitTicks: { minimum: 500, maximum: 900, step: 20 },
      restTicks: { minimum: 300, maximum: 600, step: 20 },
      initialRestTicks: { minimum: 120, maximum: 240, step: 20 },
    });
    expect(fisher.ai.barks).toHaveLength(8);
  });

  it('validates merchant frame references by authored surface, including renamed frames', () => {
    const all = bootstrapContentDefinitions();
    const dialogue = bootstrapDialogueDefinitions().find((entry) => entry.nodes.some((node) => node.mode === 'shop'))!;
    const frame = all.find((entry) => entry.kind === 'frame' && entry.presentation?.surface === 'merchant')!;
    const authored = parseDialogueDefinition({
      ...dialogue,
      nodes: dialogue.nodes.map((node) => node.mode === 'shop'
        ? { ...node, frameId: 'frame:night_market' } : node),
    });
    if (frame.kind !== 'frame') throw new Error('merchant frame missing');
    const renamed = { ...frame, id: 'frame:night_market' as const };
    const rest = all.filter((entry) => entry.id !== dialogue.id);
    expect(validateContentDefinitions([...rest, authored, renamed]).errors).toEqual([]);
    expect(validateContentDefinitions([...rest, authored]).errors).toContainEqual(expect.objectContaining({
      definitionId: dialogue.id, code: 'unresolved_reference',
    }));
    const wrongSurface = parseDialogueDefinition({
      ...authored,
      nodes: authored.nodes.map((node) => node.mode === 'shop'
        ? { ...node, frameId: 'frame:chest' } : node),
    });
    expect(validateContentDefinitions([...rest, wrongSurface]).errors).toContainEqual(expect.objectContaining({
      definitionId: dialogue.id, code: 'invalid_dialogue_graph',
    }));
  });

  it('materializes Marlow, Bob, and Fin plus all legacy dialogue and quest ids', () => {
    expect(bootstrapNpcDefinitions().filter((npc) => npc.spawnPolicy !== 'dynamic' && !npc.id.startsWith('npc:willow_') && npc.outfit === undefined && npc.child !== true)
      .map(({ id, runtimeId }) => [id, runtimeId])).toEqual([
      ['npc:horse', '1'], ['npc:marlow', '2'], ['npc:farmer_bob', '3'], ['npc:fisherman_fin', '7'],
      ['npc:delve_quartermaster', '4294966920'],
    ]);
    // The people of the roads, of the town law, and of the houses the families live in: their ids are kept in the world, so they never change.
    expect(bootstrapNpcDefinitions().filter((npc) => npc.outfit !== undefined).map(({ id, runtimeId }) => `${id.slice(4)} ${runtimeId}`).sort()).toEqual([
      'ashguard_brigida 4294966653', 'ashguard_garci 4294966651', 'ashguard_judocus 4294966650', 'ashguard_polonia 4294966654', 'ashguard_toribio 4294966652',
      'bakery_baker 4294966862', 'bakery_old_baker 4294966861', 'bakery_old_cook 4294966860', 'bakery_seller 4294966863',
      'camp_cook 4294966811', 'camp_guard 4294966812', 'camp_smith 4294966803', 'cartographer 4294966808',
      'cottage_gardener 4294966865', 'cottage_seamstress 4294966866', 'cottage_weigher 4294966867',
      'ferryman 4294966800', 'furnisher_father 4294966873', 'guard_captain 4294966814', 'hut_net_mender 4294966868', 'hut_son 4294966869',
      'lodge_anka 4294966642', 'lodge_fedorko 4294966643', 'lodge_senko 4294966640', 'lodge_todda 4294966641',
      'marsh_herbalist 4294966805', 'mountain_guide 4294966801',
      'pass_keeper 4294966806', 'pedlar 4294966804', 'post_archer 4294966813', 'quay_night_buyer 4294966903', 'school_teacher 4294966864', 'shepherd 4294966807',
      'stable_keeper 4294966809', 'tower_garden 4294966662', 'tower_gate 4294966660', 'tower_library 4294966663',
      'tower_observatory 4294966664', 'tower_yard 4294966661', 'town_guard_east 4294966815', 'town_guard_west 4294966816', 'trapper 4294966802',
      'willow_councillor 4294966870', 'willow_midwife 4294966871', 'willow_rope_maker 4294966872',
      'wreck_salvager 4294966810',
      'yarrow_barn 4294966950', 'yarrow_cook 4294966954', 'yarrow_general_store 4294966951', 'yarrow_picker 4294966952', 'yarrow_porter 4294966955', 'yarrow_sorter 4294966953',
    ]);
    // The children: the same holds for them.
    expect(bootstrapNpcDefinitions().filter((npc) => npc.child === true).map(({ id, runtimeId }) => `${id.slice(4)} ${runtimeId}`).sort()).toEqual([
      'child_amye 4294966700', 'child_dewens 4294966707', 'child_fransois 4294966708',
      'child_gerhardus 4294966701', 'child_hilbrand 4294966704', 'child_pauwel 4294966705',
      'child_salome 4294966706', 'child_shadrack 4294966703', 'child_thieleman 4294966709',
      'child_tiberia 4294966702',
    ]);
    // The grown-ups of the bakery and the school: their ids are kept in the world, so they never change.
    expect(bootstrapNpcDefinitions().filter((npc) => /^npc:(?:bakery|school)_/u.test(npc.id)).map(({ id, runtimeId }) => [id, runtimeId])).toEqual([
      ['npc:bakery_old_cook', '4294966860'], ['npc:bakery_old_baker', '4294966861'], ['npc:bakery_baker', '4294966862'], ['npc:bakery_seller', '4294966863'], ['npc:school_teacher', '4294966864'],
    ]);
    expect(bootstrapDialogueDefinitions().map(({ id }) => id).sort()).toEqual(
      Object.keys(DIALOGUE_DEFINITIONS).map((id) => `dialogue:${id}`).sort(),
    );
    expect(bootstrapQuestDefinitions().map(({ id }) => id).sort()).toEqual(
      Object.keys(QUEST_DEFINITIONS).map((id) => `quest:${id}`).sort(),
    );
  });

  it('validates all cross references and rejects dangling dialogue nodes', () => {
    expect(validateContentDefinitions(bootstrapContentDefinitions()).valid).toBe(true);
    const dialogue = bootstrapDialogueDefinitions()[0]!;
    const invalid = { ...dialogue, initialNodeId: 'missing' };
    const definitions = bootstrapContentDefinitions().map((definition) => definition.id === dialogue.id ? invalid : definition);
    expect(validateContentDefinitions(definitions).errors).toContainEqual(expect.objectContaining({
      code: 'invalid_dialogue_graph', definitionId: dialogue.id, path: 'initialNodeId',
    }));
  });

  it('rejects duplicate runtime ids and cyclic quest prerequisites', () => {
    const [firstNpc, secondNpc] = bootstrapNpcDefinitions();
    const duplicateRuntime = bootstrapContentDefinitions().map((definition) => (
      definition.id === secondNpc!.id ? { ...secondNpc!, runtimeId: firstNpc!.runtimeId } : definition
    ));
    expect(validateContentDefinitions(duplicateRuntime).errors).toContainEqual(expect.objectContaining({
      path: 'runtimeId',
    }));

    const [firstQuest, secondQuest] = bootstrapQuestDefinitions();
    const cyclic = bootstrapContentDefinitions().map((definition) => {
      if (definition.id === firstQuest!.id) return { ...firstQuest!, prerequisites: [secondQuest!.id] };
      if (definition.id === secondQuest!.id) return { ...secondQuest!, prerequisites: [firstQuest!.id] };
      return definition;
    });
    expect(validateContentDefinitions(cyclic).errors).toContainEqual(expect.objectContaining({
      code: 'cyclic_quest_prerequisite',
    }));
  });

  it('requires every fixed starter horse projection and mount tuning field', () => {
    const horse = bootstrapNpcDefinitions().find((definition) => definition.runtimeId === '1')!;
    expect(horse).toMatchObject({
      id: 'npc:horse', runtimeId: '1', runtimeKind: 'horse', displayName: 'Nados Mum',
      home: { spaceId: 0, tileX: 372, tileY: 370 }, facing: 'down', health: 140,
      wildlifeProfile: { species: 'horse', variant: 0, packId: '0', habitat: 'pasture' },
      mount: {
        adapter: 'horse', reachFixed: 512, dismountDistanceFixed: 288,
        jump: { maximumBlockedTiles: 3, maximumApproachTiles: 1, durationTicks: 10 },
        wander: {
          radiusFixed: 768, speedFixed: 8, decisionMinimumTicks: 30,
          decisionJitterTicks: 71, blockedRetryTicks: 8,
        },
      },
    });
    expect(horse.spawnPolicy).toBeUndefined();

    const mount = horse.mount;
    if (mount?.adapter !== 'horse') throw new Error('starter horse mount fixture missing');
    expect(() => parseNpcDefinition({ ...horse, wildlifeProfile: undefined }))
      .toThrow(/authored wildlife profile/u);
    expect(() => parseNpcDefinition({ ...horse, mount: { ...mount, reachFixed: undefined } }))
      .toThrow(/reachFixed/u);
    expect(() => parseNpcDefinition({ ...horse, mount: { ...mount, dismountDistanceFixed: undefined } }))
      .toThrow(/dismountDistanceFixed/u);
    expect(() => parseNpcDefinition({ ...horse, mount: { ...mount, jump: undefined } }))
      .toThrow(/\.mount\.jump/u);
    expect(() => parseNpcDefinition({ ...horse, mount: { ...mount, wander: undefined } }))
      .toThrow(/\.mount\.wander/u);
    expect(() => parseNpcDefinition({
      ...horse,
      mount: { ...mount, jump: { ...mount.jump, maximumBlockedTiles: 65 } },
    })).toThrow(/maximumBlockedTiles/);
  });

  it('requires authored boat interaction reach', () => {
    const boat = bootstrapNpcDefinitions().find((definition) => definition.id === 'npc:boat')!;
    expect(boat.mount).toEqual({ adapter: 'boat', reachFixed: 768, traversalAbilities: ['boat'],
      replacesAbilities: ['walk', 'boat', 'swim', 'fly', 'water_walk'] });
    expect(() => parseNpcDefinition({ ...boat, mount: { adapter: 'boat' } }))
      .toThrow(/reachFixed/u);
    expect(parseNpcDefinition({ ...boat, mount: { adapter: 'boat', reachFixed: 313 } }).mount)
      .toEqual({ adapter: 'boat', reachFixed: 313 });
    expect(() => parseNpcDefinition({ ...boat, mount: { adapter: 'boat', reachFixed: 0 } }))
      .toThrow(/reachFixed/);
  });

  it('validates the unique fixed horse capability without depending on definition id', () => {
    const all = bootstrapContentDefinitions();
    const horse = all.find((definition) => definition.kind === 'npc' && definition.runtimeId === '1')!;
    if (horse.kind !== 'npc') throw new Error('starter horse fixture missing');
    const renamed = { ...horse, id: 'npc:island_starter' as const };
    const renamedPack = all.map((definition) => definition.id === horse.id ? renamed : definition);
    expect(validateContentDefinitions(renamedPack).errors).toEqual([]);
    const invalidProfile = {
      ...renamed,
      wildlifeProfile: { ...renamed.wildlifeProfile!, species: 'missing_horse' },
    };
    expect(validateContentDefinitions(renamedPack.map((definition) => (
      definition.id === renamed.id ? invalidProfile : definition
    ))).errors).toContainEqual(expect.objectContaining({
      definitionId: renamed.id, path: 'wildlifeProfile.species', code: 'unresolved_reference',
    }));
    const duplicate = {
      ...renamed,
      id: 'npc:second_fixed_horse' as const,
      runtimeId: '99',
      runtimeKind: 'second_fixed_horse',
    };
    expect(validateContentDefinitions([...renamedPack, duplicate]).errors).toContainEqual(expect.objectContaining({
      definitionId: duplicate.id,
      path: 'mount',
      code: 'ambiguous_interaction',
    }));
  });

  it('bounds NPC commerce and validates authored offer references and unique order ownership', () => {
    const all=bootstrapContentDefinitions(),archivist=bootstrapNpcDefinitions().find(npc=>npc.id==='npc:willow_archivist')!;
    expect(archivist.commerce?.recipeExchange).toMatchObject({payment:{item:'item:guardian_seal',count:3}});
    expect(()=>parseNpcDefinition({...archivist,commerce:{recipeExchange:{
      ...archivist.commerce!.recipeExchange!,payment:{item:'item:guardian_seal',count:65_536},
    }}})).toThrow(/bounded payment quantity/);
    expect(()=>parseNpcDefinition({...archivist,commerce:{villageOrders:[{
      id:'Not stable',title:'Invalid',item:'item:carrot',quantity:1,bonusBronze:0,sortOrder:0,
    }]}})).toThrow(/stable order id/);

    const dangling=parseNpcDefinition({...archivist,id:'npc:exchange_curator',runtimeId:'99003',commerce:{recipeExchange:{
      payment:{item:'item:missing_token',count:2},recipes:['recipe:missing_pattern'],
    }}});
    const danglingReport=validateContentDefinitions([...all,dangling]);
    expect(danglingReport.errors).toEqual(expect.arrayContaining([
      expect.objectContaining({definitionId:dangling.id,code:'unresolved_reference'}),
      expect.objectContaining({definitionId:dangling.id,path:'commerce.recipeExchange.recipes[0]',code:'unresolved_reference'}),
    ]));

    const storekeeper=bootstrapNpcDefinitions().find(npc=>npc.id==='npc:willow_storekeeper')!;
    const duplicate=parseNpcDefinition({...storekeeper,id:'npc:second_buyer',runtimeId:'99004'});
    expect(validateContentDefinitions([...all,duplicate]).errors).toContainEqual(expect.objectContaining({
      definitionId:duplicate.id,path:'commerce.villageOrders',code:'ambiguous_interaction',
    }));
  });

  it('bounds authored fishing-cycle timings and bark policy', () => {
    const fin = bootstrapNpcDefinitions().find((npc) => npc.id === 'npc:fisherman_fin')!;
    if (fin.ai.kind !== 'fishing_cycle') throw new Error('authored fishing fixture missing');
    expect(fin.ai).toMatchObject({
      castTicks: 20,
      waitTicks: { minimum: 500, maximum: 900, step: 20 },
      reelTicks: 20,
      restTicks: { minimum: 300, maximum: 600 },
      barkChanceOneIn: 5,
    });
    const renamed = parseNpcDefinition({
      ...fin,
      id: 'npc:harbour_angler',
      runtimeId: '99005',
      ai: {
        ...fin.ai,
        castTicks: 37,
        barkChanceOneIn: 1,
        barks: ['The harbour is calm today.'],
      },
    });
    expect(renamed.ai).toMatchObject({
      kind: 'fishing_cycle', castTicks: 37, barkChanceOneIn: 1,
      barks: ['The harbour is calm today.'],
    });
    expect(() => parseNpcDefinition({
      ...fin, ai: { ...fin.ai, waitTicks: { minimum: 901, maximum: 900, step: 20 } },
    })).toThrow(/minimum exceeds maximum/);
    expect(() => parseNpcDefinition({
      ...fin, ai: { ...fin.ai, reelTicks: 72_001 },
    })).toThrow(/bounded phase duration/);
    expect(() => parseNpcDefinition({
      ...fin, ai: { ...fin.ai, barks: Array.from({ length: 65 }, () => 'Too many fish stories.') },
    })).toThrow(/exceeds 64 barks/);

    expect(parseNpcDefinition({ ...fin, ai: { kind: 'fishing_cycle' } })).toMatchObject({
      legacyCompatibility: true,
      ai: {
        kind: 'fishing_cycle', castTicks: 20,
        waitTicks: { minimum: 500, maximum: 900, step: 20 },
      },
    });
  });

  it('validates renamed NPC, quest resource, and landmark surface metadata semantically', () => {
    const sourceNpc = bootstrapNpcDefinitions()[0]!;
    const npc = parseNpcDefinition({
      ...sourceNpc,
      id: 'npc:harbour_keeper',
      runtimeId: '99',
      runtimeKind: 'harbour_master',
      initialDecisionDelayTicks: 61,
      questGiver: [],
      protectedPack: { packId: '99001', response: 'Mind the geese!', durationTicks: 75 },
    });
    const sourceSpace = bootstrapContentDefinitions().find(({ id }) => id === 'space:marlow_tent')!;
    expect(sourceSpace.kind).toBe('space');
    if (sourceSpace.kind !== 'space') throw new Error('space fixture missing');
    const space = {
      ...sourceSpace,
      id: 'space:harbour_hut' as const,
      spaceId: 61_000,
      name: 'harbour_hut',
      surfaces: [{
        id: '4990000100', kind: 'writing_desk', tileX: 5, tileY: 4,
        capacity: 2, footprint: [-1, 0, 1, 0] as const,
      }],
    };
    const sourceResourceQuest = bootstrapQuestDefinitions()
      .find((definition) => definition.id === 'quest:fisherman_first_catch')!;
    const resourceQuest = parseQuestDefinition({
      ...sourceResourceQuest,
      id: 'quest:harbour_lesson',
      giver: npc.id,
      stages: sourceResourceQuest.stages.map((stage) => ({ ...stage, goals: stage.goals.map((goal) => goal.kind !== 'statistic' ? goal
        : { ...goal, ownResource: { ...goal.ownResource!, resourceId: '2990000100', spaceId: space.spaceId, tileX: 8, tileY: 7 } }) })),
    });
    const sourceSurfaceQuest = bootstrapQuestDefinitions()
      .find((definition) => definition.id === 'quest:marlow_important_book')!;
    const onDesk = (surfaceId: string) => sourceSurfaceQuest.onStart!.map((effect) => effect.kind === 'placeSurfaceItem' ? { ...effect, surfaceId, slot: 1 } : effect);
    const surfaceQuest = parseQuestDefinition({
      ...sourceSurfaceQuest,
      id: 'quest:archive_errand',
      giver: npc.id,
      onStart: onDesk(space.surfaces[0]!.id),
    });
    const report = validateContentDefinitions([
      ...bootstrapContentDefinitions(), npc, space, resourceQuest, surfaceQuest,
    ]);
    expect(report.errors).toEqual([]);
    expect(resourceQuest.stages[0]!.goals[0]).toMatchObject({ ownResource: { resourceId: '2990000100' } });
    expect(surfaceQuest.onStart).toMatchObject([{ surfaceId: '4990000100' }]);

    const dangling = { ...surfaceQuest, onStart: onDesk('4999999999') };
    expect(validateContentDefinitions([
      ...bootstrapContentDefinitions(), npc, space, resourceQuest, dangling,
    ]).errors).toContainEqual(expect.objectContaining({
      definitionId: surfaceQuest.id,
      path: 'onStart[0].surfaceId',
      code: 'unresolved_reference',
    }));
  });
});
