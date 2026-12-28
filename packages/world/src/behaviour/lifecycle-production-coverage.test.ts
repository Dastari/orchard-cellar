import { readFileSync } from 'node:fs';
import { AUTHORED_ITEM_LIFECYCLE_REGISTRATIONS } from '@orchard/lifecycle-authoring/generated';
import {
  LIFECYCLE_EVENT_TYPES,
  bootstrapContentRows,
  buildContentRegistry,
  createHandlerRegistry,
  frameActionHandlerRegistrations,
  registerLootHandlers,
  registerNpcHandlers,
  registerPlaceableHandlers,
  registerProcessorHandlers,
  type LifecycleEventType,
} from '@orchard/sim';
import { describe, expect, it } from 'vitest';

import type { CachedContentRegistry } from '../content/cache.js';
import { objectGraphRegistryForContent } from '../content/object-runtime.js';

const worldSource = readFileSync(new URL('../index.ts', import.meta.url), 'utf8');
const questSource = readFileSync(new URL('../quest-runs.ts', import.meta.url), 'utf8');
const selectedSource = readFileSync(new URL('./use-selected.ts', import.meta.url), 'utf8');
const interactionSource = readFileSync(new URL('./interact-entity.ts', import.meta.url), 'utf8');
const timerSource = readFileSync(new URL('./entity-timer.ts', import.meta.url), 'utf8');

interface RaiseCoverage {
  readonly registrations: number;
  readonly production: 'raised' | 'registered_only' | 'not_registered';
}

function productionRegistry() {
  const built = buildContentRegistry(bootstrapContentRows());
  expect(built.report.valid).toBe(true);
  const content: CachedContentRegistry = {
    key: 'lifecycle-production-coverage',
    revision: 10n,
    contentHash: built.registry.contentHash,
    registry: built.registry,
  };
  const compiled = registerNpcHandlers(
    [...built.registry.npcs.values()],
    built.registry.dialogues,
    registerProcessorHandlers(built.registry.objects.values(), registerPlaceableHandlers(
      registerLootHandlers(createHandlerRegistry(AUTHORED_ITEM_LIFECYCLE_REGISTRATIONS)),
    )),
  );
  return objectGraphRegistryForContent(createHandlerRegistry([
    ...compiled.registrations, ...frameActionHandlerRegistrations(built.registry.frames.values()),
  ]), content, 1);
}

const expectedProduction: Readonly<Record<LifecycleEventType, RaiseCoverage['production']>> = {
  use: 'raised',
  frameAction: 'raised',
  secondary: 'raised',
  equipmentUse: 'raised',
  worldItemUse: 'raised',
  useWith: 'raised',
  useAt: 'raised',
  aimedUse: 'raised',
  place: 'raised',
  pickup: 'raised',
  break: 'raised',
  slotChanged: 'raised',
  processComplete: 'raised',
  timer: 'raised',
  walkOnto: 'raised',
  enterSpace: 'raised',
  leaveSpace: 'raised',
  spawn: 'raised',
  despawn: 'raised',
  tick: 'raised',
  dialogueChoice: 'raised',
  questState: 'raised',
  statistic: 'raised',
  stateEnter: 'raised', stateExit: 'raised', transition: 'raised', questObjective: 'raised',
};

describe('lifecycle registration versus production raise coverage', () => {
  it('records every event as live, registered-only, or absent without hiding dead registrations', () => {
    const registry = productionRegistry();
    const matrix = Object.fromEntries(LIFECYCLE_EVENT_TYPES.map((eventType) => {
      const registrations = registry.registrations.filter(
        (registration) => registration.eventType === eventType,
      ).length;
      return [eventType, {
        registrations,
        production: expectedProduction[eventType],
      } satisfies RaiseCoverage];
    })) as Record<LifecycleEventType, RaiseCoverage>;

    expect(matrix).toEqual({
      // Furniture, memorial and three streetlamp mode branches add use handlers.
      // The anvil's trade bench adds one, the crucible two, the sawbench, mortar, cauldron, bread oven, bookbinding bench, apprentice's press and saddler's bench one each, the wild herbs three, the garden gate two, the new pieces of the houses two, the three wheels of the old drains two each.
      use: { registrations: 146, production: 'raised' },
      // Three process-job callbacks plus the authored container-seal command.
      frameAction: { registrations: 4, production: 'raised' },
      // Nineteen trade books, four kinds of drawing, a hundred and sixty-six plan graphs, three dusts that tint, fifteen wines to drink, fifteen dishes and fruits to eat or drink, cooking-range light/put_out, potion and leaflet graphs.
      secondary: { registrations: 464, production: 'raised' },
      equipmentUse: { registrations: 4, production: 'raised' },
      worldItemUse: { registrations: 4, production: 'raised' },
      useWith: { registrations: 178, production: 'raised' },
      useAt: { registrations: 11, production: 'raised' },
      aimedUse: { registrations: 31, production: 'raised' },
      place: { registrations: 136, production: 'raised' },
      // Empty-container item pickup is compiled from the active carry component.
      pickup: { registrations: 3, production: 'raised' },
      // Authored object graphs plus the active resource-definition loot bridge.
      break: { registrations: 36, production: 'raised' },
      slotChanged: { registrations: 6, production: 'raised' },
      processComplete: { registrations: 0, production: 'raised' },
      timer: { registrations: 6, production: 'raised' },
      walkOnto: { registrations: 0, production: 'raised' },
      enterSpace: { registrations: 0, production: 'raised' },
      leaveSpace: { registrations: 0, production: 'raised' },
      // NPC 1 is now the authored fixed starter horse and owns a spawn
      // registration; generated wild horses still resolve the mount by kind.
      // Two guards and the buyer of the night have come to the village.
      spawn: { registrations: 80, production: 'raised' },
      despawn: { registrations: 0, production: 'raised' },
      tick: { registrations: 1, production: 'raised' },
      // The children, six fruit workers and four lodge residents can be spoken to.
      dialogueChoice: { registrations: 77, production: 'raised' },
      questState: { registrations: 0, production: 'raised' },
      statistic: { registrations: 0, production: 'raised' },
      stateEnter: { registrations: 0, production: 'raised' },
      stateExit: { registrations: 0, production: 'raised' },
      transition: { registrations: 0, production: 'raised' },
      questObjective: { registrations: 0, production: 'raised' },
    });
  });

  it('anchors raised status to the production dispatch sites', () => {
    for (const marker of [
      "type: 'secondary'", "type: 'equipmentUse'", "type: 'useWith'",
      "type: 'useAt'", "type: 'aimedUse'", "type: 'place'",
    ]) expect(selectedSource, marker).toContain(marker);
    for (const marker of [
      "type: 'use'", "type: 'worldItemUse'", "type: 'pickup'", "type: 'break'",
    ]) expect(interactionSource, marker).toContain(marker);
    expect(timerSource).toContain("type: 'timer'");
    for (const marker of [
      "type: 'frameAction'", "type: 'slotChanged'", "type: 'processComplete'", "type: 'spawn'", "type: 'tick'", "type: 'dialogueChoice'",
      "type: 'statistic'", "type: 'walkOnto'", "type: 'enterSpace'",
      "type: 'leaveSpace'", "type: 'despawn'",
    ]) expect(worldSource, marker).toContain(marker);
    expect(questSource).toContain("type: 'questState'");
    expect(worldSource).toContain('raisePlaceableSlotChangedEvent(');
    expect(worldSource).toContain('raiseProcessorProcessCompleteEvent(');
    expect(worldSource).toContain('authoredNpcSpawnLifecyclePlan(');
    expect(worldSource).toContain('raiseAuthoredNpcTickEvent(');
    expect(worldSource).toContain('raiseDialogueChoiceEvent(');
    expect(worldSource).toContain('raisePlayerWalkOntoEvent(');
    expect(worldSource).toContain('raiseEntityDespawnEvent(');
  });

  it('lets dialogue lifecycle effects own quest mutation without applying it twice', () => {
    const start = worldSource.indexOf('export const chooseDialogueOption = spacetimedb.reducer');
    const end = worldSource.indexOf('export const closeNpcDialogue =', start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const reducer = worldSource.slice(start, end);
    expect(reducer).toContain('raiseDialogueChoiceEvent(ctx, active.npcId, active.nodeId, choiceId)');
    expect(reducer).not.toContain('acceptQuest(');
    expect(reducer).not.toContain('turnInQuest(');
  });
});


it('identifies every additional furniture, plan and gathering registration',()=>{
  const registry=productionRegistry();
  const ids=(event:LifecycleEventType)=>registry.registrations.filter(r=>r.eventType===event).map(r=>r.id);
  expect(ids('use').filter(id=>id.startsWith('object:furniture_'))).toEqual(["object:furniture_bakery_great_oven.data_graph.open", "object:furniture_delve_amber_lamp.data_graph.toggle", "object:furniture_delve_dune_lamp.data_graph.toggle", "object:furniture_delve_rime_lamp.data_graph.toggle", "object:furniture_delve_spore_lamp.data_graph.toggle", "object:furniture_old_drains_lantern.data_graph.toggle", "object:furniture_old_drains_niche.data_graph.toggle", "object:furniture_old_house_barrel.data_graph.open", "object:furniture_old_house_bedside.data_graph.toggle", "object:furniture_old_house_bookcase.data_graph.open", "object:furniture_old_house_bookcase_narrow.data_graph.open", "object:furniture_old_house_candle_shelf.data_graph.toggle", "object:furniture_old_house_chest.data_graph.open", "object:furniture_old_house_council_table.data_graph.toggle", "object:furniture_old_house_dressing_table.data_graph.toggle", "object:furniture_old_house_fireplace.data_graph.toggle", "object:furniture_old_house_great_hearth.data_graph.toggle", "object:furniture_old_house_ice_chest.data_graph.open", "object:furniture_old_house_label_drawers.data_graph.open", "object:furniture_old_house_lamp_shelf.data_graph.toggle", "object:furniture_old_house_linen_shelf.data_graph.open", "object:furniture_old_house_long_table.data_graph.toggle", "object:furniture_old_house_long_table_side.data_graph.toggle", "object:furniture_old_house_pantry_shelf.data_graph.open", "object:furniture_old_house_paper_shelf.data_graph.open", "object:furniture_old_house_piano.data_graph.toggle", "object:furniture_old_house_plate_dresser.data_graph.open", "object:furniture_old_house_range.data_graph.toggle", "object:furniture_old_house_silver_case.data_graph.open", "object:furniture_old_house_small_table.data_graph.toggle", "object:furniture_old_house_trunk.data_graph.open", "object:furniture_old_house_wardrobe.data_graph.open", "object:furniture_old_house_writing_desk.data_graph.toggle", "object:furniture_ropewalk_wheel.data_graph.open", "object:furniture_rustic_bookshelf.data_graph.open", "object:furniture_rustic_chest.data_graph.open", "object:furniture_rustic_cooking_range.data_graph.open", "object:furniture_rustic_cupboard.data_graph.open", "object:furniture_rustic_hearth.data_graph.toggle", "object:furniture_rustic_parlour_stove.data_graph.toggle", "object:furniture_rustic_standing_lamp.data_graph.toggle", "object:furniture_school_bell_rope.data_graph.ring", "object:furniture_sunken_court_candle_stone.data_graph.toggle", "object:furniture_sunken_court_candlestick.data_graph.toggle", "object:furniture_sunken_court_floor_lamp.data_graph.toggle", "object:furniture_tide_galley_stove.data_graph.open", "object:furniture_tower_black_candles.data_graph.toggle", "object:furniture_tower_bookcase.data_graph.open", "object:furniture_tower_bookcase_narrow.data_graph.open", "object:furniture_tower_bottle_case.data_graph.open", "object:furniture_tower_brazier.data_graph.toggle", "object:furniture_tower_candelabrum.data_graph.toggle", "object:furniture_tower_desk_lamp.data_graph.toggle", "object:furniture_tower_rune_lamp.data_graph.toggle", "object:furniture_tower_sconce.data_graph.toggle", "object:furniture_tower_scroll_rack.data_graph.open", "object:furniture_tower_skull_candles.data_graph.toggle", "object:furniture_tower_specimen_jars.data_graph.open", "object:furniture_townhouse_bookcase.data_graph.open", "object:furniture_townhouse_cabinet.data_graph.open", "object:furniture_townhouse_floor_lamp.data_graph.toggle", "object:furniture_townhouse_table_candle.data_graph.toggle", "object:furniture_townhouse_table_lamp.data_graph.toggle", "object:furniture_townhouse_wardrobe.data_graph.open", "object:furniture_wood_lodge_floor_lamp.data_graph.toggle", "object:furniture_wood_lodge_hearth.data_graph.toggle", "object:furniture_wood_lodge_table_lamp.data_graph.toggle", "object:furniture_wood_lodge_wall_lamp.data_graph.toggle"]);
  expect(ids('secondary').filter(id=>id.startsWith('object:furniture_'))).toEqual(["object:furniture_rustic_cooking_range.data_graph.light", "object:furniture_rustic_cooking_range.data_graph.put_out"]);
  expect(ids('break').filter(id=>["loot.break.resource.ore_cinder", "loot.break.resource.ore_emberglass", "loot.break.resource.rock_basalt", "loot.break.resource.tree_ashwood"].includes(id))).toEqual(["loot.break.resource.ore_cinder", "loot.break.resource.ore_emberglass", "loot.break.resource.rock_basalt", "loot.break.resource.tree_ashwood"]);
  const owners=JSON.parse(readFileSync(new URL('../../../lifecycle-authoring/audit/reviewed-item-action-owners.json',import.meta.url),'utf8')) as {dataGraph:{itemIds:string[]}};
  expect(ids('secondary').filter(id=>/((?:_plans?|:trade_book_\w+|:drawing_\w+|_leaflet|:clear_waters_book|:herbalist_notes)\.data_graph\.read|_potion_(?:minor|standard|greater)\.data_graph\.drink|_dust\.data_graph\.\w+|_wine\.data_graph\.drink|:(?:hearty_stew|bread|(?:meat|vegetable|fish)_pie|fruit_tart|golden_grape|white_grape|milk|cheese|omelette|cranberry|cranberry_rice|date|date_cake|prickly_pear|saffron_rice|wild_berries|(?:wild|red|purple|blue)_mushroom)\.data_graph\.eat|:valerian_tea\.data_graph\.drink)$/u.test(id)).map(id=>id.replace(/\.\w+$/u,'.read')).sort()).toEqual(owners.dataGraph.itemIds.map(id=>`${id}.data_graph.read`).sort());
});
