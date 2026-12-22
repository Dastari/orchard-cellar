import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { parseProgressionDefinition } from './content/progression-definition.js';
import { compileEquipmentLoadout } from './equipment-loadout.js';
import {
  caveWhispererTarget, discoverRegion, discoveryExperience, discoveryRegionAt, explorerSkillEffects, keenSensesEntrances,
  nightEyesLight, pathfinderSpeedPermille, pocketedBagCapacity, spaceEntrances, type ExplorerEntrance,
} from './explorer-skills.js';
import { resolveModifierTarget, type StatTarget } from './modifiers.js';
import { BOOTSTRAP_PROGRESSION, activityExperience } from './progression.js';

const registry = bootstrapContentRegistry();
const stat = (ranks: Record<string, number>, target: StatTarget, base: number) => resolveModifierTarget(target, base,
  compileEquipmentLoadout({ registry, inventory: [], selectedSlot: 0, trainedRanks: ranks, context: 'global' }).modifiers);
const effects = (id: string, rank: number) => explorerSkillEffects(registry, rank === 0 ? {} : { [id]: rank });

describe('explorer skills', () => {
  it('Trailblazer raises running speed by 2% per rank', () => {
    expect([0, 1, 5].map(rank => stat({ trailblazer: rank }, 'sprintSpeed', 1500))).toEqual([1500, 1530, 1650]);
  });
  it('Second Wind regains Vigour 8% faster per rank', () => {
    expect([0, 1, 3].map(rank => stat({ second_wind: rank }, 'vigourRegen', 1000))).toEqual([1000, 1080, 1240]);
  });
  it('Horizon Chaser cuts the Vigour that running uses by 20%', () => {
    expect([0, 1].map(rank => stat({ horizon_chaser: rank }, 'sprintVigourCost', 1000))).toEqual([1000, 800]);
  });
  it('Pathfinder walks and runs 5% faster per rank on dirt and paving only', () => {
    const at = (rank: number, biome: string | undefined, speed = 1000) => pathfinderSpeedPermille(speed, effects('pathfinder', rank).pathfinder, biome);
    expect([0, 1, 3].map(rank => at(rank, 'dirt_terrace'))).toEqual([1000, 1050, 1150]);
    expect([0, 1, 3].map(rank => at(rank, 'paving', 1250))).toEqual([1250, 1312, 1437]);
    expect([at(3, 'plains'), at(3, undefined)]).toEqual([1000, 1000]);
  });
  it('Deep Pockets adds 2 slots per rank to any bag and none untrained', () => {
    const at = (rank: number, bag: number) => pocketedBagCapacity(bag, effects('deep_pockets', rank).deepPockets);
    expect([0, 1, 4].map(rank => at(rank, 20))).toEqual([20, 22, 28]);
    expect([0, 1, 4].map(rank => at(rank, 8))).toEqual([8, 10, 16]);
    // A small bag still opens the base 8 before the pockets count.
    expect(at(1, 6)).toBe(10);
  });
  it('Night Eyes removes 12% of the darkness per rank and leaves full light alone', () => {
    const night = { r: 55, g: 65, b: 105 };
    const at = (rank: number) => nightEyesLight(night, effects('night_eyes', rank).nightEyes);
    expect(at(0)).toEqual(night);
    expect(at(1)).toEqual({ r: 79, g: 88, b: 123 });
    expect(at(3)).toEqual({ r: 127, g: 133, b: 159 });
    expect(nightEyesLight({ r: 255, g: 255, b: 255 }, 3)).toEqual({ r: 255, g: 255, b: 255 });
  });
  it('Keen Senses finds entrances 20 tiles farther per rank', () => {
    const entrances: ExplorerEntrance[] = [10, 20, 40, 60, 61].map(tileX => ({ tileX, tileY: 0, leads: 'building' }));
    const at = (rank: number) => keenSensesEntrances(entrances, effects('keen_senses', rank).keenSenses, 0, 0).length;
    expect([0, 1, 2, 3].map(at)).toEqual([0, 2, 3, 4]);
  });
  it('knows the authored entrances of the island and the live ones made in play', () => {
    const live = [
      { kind: 'homestead_enter:Hazel', fromSpace: 0, fromTileX: 5, fromTileY: 6 },
      { kind: 'cellar_enter:Hazel', fromSpace: 9, fromTileX: 1, fromTileY: 1 },
      { kind: 'cellar_exit:Hazel', fromSpace: 10, fromTileX: 2, fromTileY: 2 },
      { kind: 'debug_door', fromSpace: 0, fromTileX: 7, fromTileY: 7 },
    ];
    const island = spaceEntrances(registry, 0, live);
    expect(island.filter(entrance => entrance.leads === 'underground')).toEqual([{ tileX: 481, tileY: 416, leads: 'underground' }]);
    expect(island).toContainEqual({ tileX: 5, tileY: 6, leads: 'building' });
    expect(island.some(entrance => entrance.tileX === 7)).toBe(false);
    expect(spaceEntrances(registry, 9, live)).toEqual([{ tileX: 1, tileY: 1, leads: 'underground' }]);
    expect(spaceEntrances(registry, 10, live)).toEqual([{ tileX: 2, tileY: 2, leads: 'outside' }]);
  });
  it('Cave Whisperer points to the nearest cave outdoors and the nearest way out elsewhere', () => {
    const entrances: ExplorerEntrance[] = [
      { tileX: 3, tileY: 0, leads: 'building' }, { tileX: 50, tileY: 0, leads: 'underground' },
      { tileX: 90, tileY: 0, leads: 'underground' }, { tileX: 9, tileY: 0, leads: 'outside' },
    ];
    const at = (rank: number, outdoors: boolean, tileX = 0) =>
      caveWhispererTarget(entrances, effects('cave_whisperer', rank).caveWhisperer, outdoors, tileX, 0);
    expect(at(0, true)).toBeNull();
    expect(at(1, true)).toBe(entrances[1]);
    expect(at(1, true, 80)).toBe(entrances[2]);
    expect(at(1, false)).toBe(entrances[3]);
    expect(at(1, true, 400)).toBeNull();
  });
  it('Field Notes makes each new region worth 20% more per rank', () => {
    const base = activityExperience(BOOTSTRAP_PROGRESSION, 'discover_region');
    expect([0, 1, 3].map(rank => discoveryExperience(base, effects('field_notes', rank).fieldNotes))).toEqual([10n, 12n, 16n]);
  });
  it('counts each region of the island once', () => {
    expect([discoveryRegionAt(0, 0), discoveryRegionAt(31, 31), discoveryRegionAt(32, 0), discoveryRegionAt(0, 32), discoveryRegionAt(831, 831)])
      .toEqual([0, 0, 1, 26, 675]);
    expect([discoveryRegionAt(-1, 0), discoveryRegionAt(832, 0)]).toEqual([null, null]);
    const first = discoverRegion(undefined, 675)!;
    expect(first).toHaveLength(85);
    expect(discoverRegion(first, 675)).toBeNull();
    const second = discoverRegion(first, 0)!;
    expect([discoverRegion(second, 0), discoverRegion(second, 675)]).toEqual([null, null]);
  });
  it('reads progression rows stored before discoveries earned experience', () => {
    const { discover_region: _region, gather_honeycomb: _honeycomb, animal_produce: _produce, ...awards } = BOOTSTRAP_PROGRESSION.awards;
    expect(parseProgressionDefinition({ ...BOOTSTRAP_PROGRESSION, awards }).awards).toEqual(BOOTSTRAP_PROGRESSION.awards);
    const { fish_catch: _fish, ...broken } = BOOTSTRAP_PROGRESSION.awards;
    expect(() => parseProgressionDefinition({ ...BOOTSTRAP_PROGRESSION, awards: broken })).toThrow();
  });
});
