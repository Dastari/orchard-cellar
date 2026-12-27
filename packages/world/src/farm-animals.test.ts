import { existsSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import * as sim from '@orchard/sim';
import * as livestockRules from '@orchard/sim/livestock';
import { takesStars, writeLabel } from '@orchard/sim/stars';
vi.mock('spacetimedb/server', async () => ({ ...await import('spacetimedb'), SenderError: Error }));
import { tonicExtra } from './alchemy-goods.js';
import * as farmAnimals from './farm-animals.js';
import type { FarmAnimalRow } from './farm-animals.js';

const registry = sim.bootstrapContentRegistry(), rules = livestockRules.farmLivestock(registry)!, DAY = BigInt(sim.AUTHORITY_TICKS_PER_DAY);
const placed = (id: bigint, kind: string, tileX = 10, stateJson = '{}') => ({ id, kind, definitionId: `object:${kind}`, tileX, tileY: 10, spaceId: 10, stateJson, carriedBy: undefined as unknown });
const barnKind = [...registry.objects.values()].find((one) => one.components.farming?.stable?.kind === 'barn')!.id.slice(7);
const coopKind = [...registry.objects.values()].find((one) => one.components.farming?.stable?.kind === 'coop')!.id.slice(7);
const animal = (npcId: bigint, species: string, homeId: bigint, change: Partial<FarmAnimalRow> = {}): FarmAnimalRow =>
  ({ npcId, spaceId: 10, homeId, species, variant: 0, ...livestockRules.newFarmAnimal(rules, 0), ...change });

describe('homes for the animals of a farm', () => {
  it('take the right animal until they are full, and one farm holds only so many', () => {
    const homes = farmAnimals.animalHomes(registry, [placed(1n, barnKind), placed(2n, coopKind, 20), { ...placed(3n, barnKind, 30), carriedBy: 'somebody' }]);
    expect(homes.map(({ id, kind }) => [id, kind])).toEqual([[1n, 'barn'], [2n, 'coop']]);
    const [barn, coop] = homes as [typeof homes[number], typeof homes[number]];
    expect(farmAnimals.houseAnimal(registry, 'sheep', barn, [], 10, 5n, 3n * DAY, 1)).toMatchObject({ door: barn.door, animal: { npcId: 5n, homeId: 1n, species: 'sheep', variant: 8, bornDay: 3, care: rules.startCare } });
    expect(farmAnimals.houseAnimal(registry, 'sheep', coop, [], 10, 5n, 0n, 0)).toEqual({ refusal: 'animal_needs_other_home' });
    expect(farmAnimals.houseAnimal(registry, 'wolf', barn, [], 10, 5n, 0n, 0)).toEqual({ refusal: 'animal_needs_other_home' });
    const full = Array.from({ length: barn.room }, (_, i) => animal(BigInt(i), 'cow', 1n));
    expect(farmAnimals.houseAnimal(registry, 'sheep', barn, full, 10, 5n, 0n, 0)).toEqual({ refusal: 'animal_home_full' });
    const many = Array.from({ length: rules.mostAnimals }, (_, i) => animal(BigInt(i), 'cow', 77n));
    expect(farmAnimals.houseAnimal(registry, 'sheep', barn, many, 10, 5n, 0n, 0)).toEqual({ refusal: 'farm_full_of_animals' });
  });

  it('let nobody stand in the rain when one is taken down', () => {
    const homes = farmAnimals.animalHomes(registry, [placed(1n, barnKind), placed(2n, coopKind, 20), placed(3n, barnKind, 30)]), herd = [animal(5n, 'sheep', 1n), animal(6n, 'cow', 1n), animal(7n, 'cow', 3n)];
    expect(farmAnimals.movedOut(registry, homes, 1n, herd)!.map(({ npcId, homeId }) => [npcId, homeId])).toEqual([[5n, 3n], [6n, 3n]]);
    expect(farmAnimals.movedOut(registry, homes.filter(({ id }) => id !== 3n), 1n, herd)).toBeNull();
    const crowded = [...herd, ...Array.from({ length: homes[0]!.room - 2 }, (_, i) => animal(BigInt(20 + i), 'cow', 3n))];
    expect(farmAnimals.movedOut(registry, homes, 1n, crowded)).toBeNull(); expect(farmAnimals.movedOut(registry, homes, 2n, herd)).toEqual([]);
  });

  it('give numbers far from every other walker', () => {
    expect(farmAnimals.nextFarmAnimalId([])).toBe(farmAnimals.FARM_ANIMAL_FIRST_NPC_ID + 1n);
    expect(farmAnimals.nextFarmAnimalId([{ npcId: farmAnimals.FARM_ANIMAL_FIRST_NPC_ID + 9n }])).toBe(farmAnimals.FARM_ANIMAL_FIRST_NPC_ID + 10n);
  });
});

describe('hay and nests', () => {
  const WINTER = sim.DAYS_PER_SEASON * 3;
  it('empty the oldest rack first, only in winter, and write nothing twice a day', () => {
    const racks = [placed(8n, 'hay_rack', 10, '{"hay":10}'), placed(4n, 'hay_rack', 14, '{"hay":1}'), placed(9n, barnKind)], herd = [animal(5n, 'sheep', 9n, { settledDay: WINTER }), animal(6n, 'cow', 9n, { settledDay: WINTER })];
    const settled = farmAnimals.settledFarm(registry, herd, racks, BigInt(WINTER + 2) * DAY);
    expect(settled.racks.map((row) => [row.id, farmAnimals.hayIn(row)])).toEqual([[4n, 0], [8n, 7]]); expect(settled.animals).toHaveLength(2);
    expect(farmAnimals.settledFarm(registry, settled.animals, racks, BigInt(WINTER + 2) * DAY + 5n)).toEqual({ animals: [], racks: [] });
    expect(farmAnimals.settledFarm(registry, herd.map((row) => ({ ...row, settledDay: 0 })), racks, 2n * DAY).racks).toEqual([]);
    expect(farmAnimals.hayIn({ stateJson: 'broken' })).toBe(0);
  });
  it('fill the oldest nest with the oldest hens', () => {
    const hens = [7n, 5n, 6n].map((id) => animal(id, 'chicken', 2n)), nests = [placed(12n, 'nest_box'), placed(11n, 'nest_box')];
    const of = (id: bigint) => farmAnimals.hensOfNest(registry, [animal(1n, 'cow', 1n), ...hens], nests, id).map(({ npcId }) => npcId);
    expect(of(11n)).toEqual([5n, 6n]); expect(of(12n)).toEqual([7n]); expect(of(13n)).toEqual([]);
    expect(farmAnimals.eggsInNest(registry, hens, 3n * DAY)).toBe(6);
  });
});

// ---- the reducers themselves, with a small world round them
const source = ts.createSourceFile('index.ts', readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
function load(name: string, dependencies: Record<string, unknown>) {
  const node = source.statements.find((statement) => (ts.isFunctionDeclaration(statement) && statement.name?.text === name)
    || (ts.isVariableStatement(statement) && statement.declarationList.declarations.some((one) => one.name.getText(source) === name)))!;
  const code = ts.transpileModule(`${node.getText(source).replace('export const ', 'const ')}\nreturn ${name};`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(dependencies), code)(...Object.values(dependencies));
}
type Row = Record<string, unknown>;
function yard() {
  const state = { held: { itemKind: 'lamb', quantity: 1 } as Row & { itemKind: string; quantity: number }, tick: 0n, may: true, home: {} as object | null, goods: [] as Row[], worn: [] as string[], skill: 0, near: true };
  const animals = new Map<bigint, Row>(), walkers = new Map<bigint, Row>(), placeables = new Map<bigint, Row>([placed(1n, barnKind), placed(2n, coopKind, 20), placed(3n, 'hay_rack', 30), placed(4n, 'nest_box', 40)].map((row) => [row.id, row]));
  const table = (rows: Map<bigint, Row>, key: string) => ({ [key]: { find: (id: bigint) => rows.get(id) ?? null, update: (row: Row) => { rows.set(row[key] as bigint, row); } }, insert: (row: Row) => { rows.set(row[key] as bigint, row); }, iter: () => rows.values() });
  const tonics = new Map<bigint, Row>();
  const ctx = { sender: 'owner', db: { animal_tonic: table(tonics, 'npcId'), farm_animal: table(animals, 'npcId'), world_npc: table(walkers, 'id'), world_placeable: table(placeables, 'id'), player_survival: { identity: { find: () => ({ selectedSlot: 0 }) } }, world_clock: { id: { find: () => ({ authorityTick: state.tick }) } } } };
  const dependencies: Record<string, unknown> = {
    ...sim, ...livestockRules, ...farmAnimals, tonicExtra, takesStars, writeLabel, SenderError: Error, t: { u64: () => ({}) }, spacetimedb: { reducer: (_args: unknown, run: unknown) => run }, contentRegistry: () => registry,
    requireFarmHands: () => ({ position: { spaceId: 10, x: 0, y: 0 }, authorityTick: state.tick }), homesteadForSpace: () => state.home, requireWorldModificationAuthorized: () => { if (!state.may) throw new Error('homestead_owner_required'); },
    selectedInventorySlot: () => state.held, farmAnimalTick: () => state.tick, calendarLead: () => 0n, farmAnimalsIn: () => [...animals.values()], farmPlaceables: () => [...placeables.values()], chunkAt: () => 0,
    reachFarmTarget: () => { if (!state.near) throw new Error('out_of_range'); }, writeInventorySlot: (_ctx: unknown, row: typeof state.held) => { state.held = row; }, updateEquippedForIdentity: () => {}, updateWorldNpc: (_ctx: unknown, row: Row) => { walkers.set(row.id as bigint, row); },
    requirePersistentInventoryAvailable: () => {}, applyLootDropsBehaviour: (_ctx: unknown, goods: Row[]) => { state.goods.push(...goods); }, MINING_DROP_RESERVATION_TICKS: 0n, lootAuthorityDependencies: {}, recordPlayerStatistic: () => {},
    grantSkillExperience: () => { state.skill += 1; }, wearInventoryTool: (_ctx: unknown, row: typeof state.held) => { state.worn.push(row.itemKind); }, farmerOf: () => ({ farmingLevel: 1, herdKeeper: 0 }),
    authoredPlaceableDefinition: (_ctx: unknown, row: { definitionId: string }) => registry.objects.get(row.definitionId as never),
  };
  for (const name of ['settleFarmAnimalDays', 'requireFarmYard', 'placeFarmAnimal', 'giveAnimalGoods', 'keepFarmAnimals', 'houseFarmAnimal', 'careForFarmAnimal', 'gatherEggs', 'fillFeeder']) dependencies[name] = load(name, dependencies);
  const call = (name: string, args: Row) => (dependencies[name] as (ctx: unknown, args: Row) => void)(ctx, args);
  return { state, animals, walkers, placeables, tonics, call, keep: () => (dependencies.keepFarmAnimals as (ctx: unknown, spaceId: number) => void)(ctx, 10) };
}

describe('the yard', () => {
  it('brings a lamb home, shears it when it is grown, and shears it again when the coat is back', () => {
    const { state, animals, walkers, call } = yard(); call('houseFarmAnimal', { placeableId: 1n });
    const npcId = [...animals.keys()][0]!; expect(state.held).toMatchObject({ itemKind: 'empty', quantity: 0 }); expect(walkers.get(npcId)).toMatchObject({ kind: 'sheep', spaceId: 10 });
    state.held = { itemKind: 'sheep_shears', quantity: 1 }; call('careForFarmAnimal', { npcId });
    expect(state.goods).toEqual([]); expect(animals.get(npcId)).toMatchObject({ strokedDay: 0 }); expect(() => call('careForFarmAnimal', { npcId })).toThrow('animal_content');
    state.tick = 3n * DAY; call('careForFarmAnimal', { npcId });
    expect(state.goods).toMatchObject([{ itemKind: 'fleece' }]); expect(state.worn).toEqual(['sheep_shears']); expect(animals.get(npcId)).toMatchObject({ givenDay: 3 });
    call('careForFarmAnimal', { npcId }); expect(state.goods).toHaveLength(1); expect(() => call('careForFarmAnimal', { npcId })).toThrow('animal_content');
    state.held = { itemKind: 'axe', quantity: 1 }; state.tick = 5n * DAY; call('careForFarmAnimal', { npcId }); expect(() => call('careForFarmAnimal', { npcId })).toThrow('animal_tool_needed');
  });

  it('gathers all eggs of a nest at once and fills the rack up to its room', () => {
    const { state, animals, placeables, call } = yard();
    for (let chicks = 0; chicks < 2; chicks++) { state.held = { itemKind: 'chick', quantity: 1 }; call('houseFarmAnimal', { placeableId: 2n }); }
    expect(() => call('gatherEggs', { nestId: 4n })).toThrow('nest_empty');
    state.tick = 4n * DAY; call('gatherEggs', { nestId: 4n }); expect(state.goods.reduce((sum, row) => sum + Number(row.quantity), 0)).toBe(6); expect(() => call('gatherEggs', { nestId: 4n })).toThrow('nest_empty');
    expect([...animals.values()].every((row) => row.givenDay === 4)).toBe(true);
    state.held = { itemKind: 'hay', quantity: 30 }; call('fillFeeder', { placeableId: 3n });
    expect(state.held.quantity).toBe(6); expect(farmAnimals.hayIn(placeables.get(3n) as { stateJson: string })).toBe(24); expect(() => call('fillFeeder', { placeableId: 3n })).toThrow('hay_rack_full');
    state.held = { itemKind: 'stick', quantity: 1 }; expect(() => call('fillFeeder', { placeableId: 3n })).toThrow('select_hay'); expect(() => call('fillFeeder', { placeableId: 1n })).toThrow('target_not_ready');
  });

  it('adds one egg for the treated hen and spends no tonic on an empty nest', () => {
    const { state, animals, tonics, call } = yard();
    for (let i = 0; i < 2; i++) {
      state.held = { itemKind: 'chick', quantity: 1 };
      call('houseFarmAnimal', { placeableId: 2n });
    }
    const npcId = [...animals.keys()][0]!;
    tonics.set(npcId, { npcId, left: 3, nextMicros: 0n });
    expect(() => call('gatherEggs', { nestId: 4n })).toThrow('nest_empty');
    expect(tonics.get(npcId)?.left).toBe(3);
    state.tick = 4n * DAY;
    call('gatherEggs', { nestId: 4n });
    expect(state.goods.reduce((sum, row) => sum + Number(row.quantity), 0)).toBe(7);
    expect(tonics.get(npcId)?.left).toBe(2);
  });

  it('is for the people of the farm, near enough, and never for an animal behind its door', () => {
    const change: readonly (readonly [(state: ReturnType<typeof yard>['state']) => void, string])[] = [[(state) => { state.may = false; }, 'homestead_owner_required'], [(state) => { state.home = null; }, 'animals_live_on_farms'], [(state) => { state.near = false; }, 'out_of_range'], [(state) => { state.held = { itemKind: 'axe', quantity: 1 }; }, 'select_young_animal']];
    for (const [break_, error] of change) { const { state, animals, call } = yard(); break_(state); expect(() => call('houseFarmAnimal', { placeableId: 1n })).toThrow(error); expect(animals.size).toBe(0); }
    const { animals, walkers, call } = yard(); call('houseFarmAnimal', { placeableId: 1n }); const npcId = [...animals.keys()][0]!;
    walkers.set(npcId, { ...walkers.get(npcId)!, wanderDirection: 'inside_barn' }); expect(() => call('careForFarmAnimal', { npcId })).toThrow('target_not_ready');
  });

  it('stands an animal at its door again when its walker is gone', () => {
    const { animals, walkers, call, keep } = yard(); call('houseFarmAnimal', { placeableId: 1n }); const npcId = [...animals.keys()][0]!, before = walkers.get(npcId)!;
    walkers.clear(); keep(); expect(walkers.get(npcId)).toMatchObject({ kind: 'sheep', x: before.x, y: before.y });
  });
});

it('has a picture for every coat the shop can sell, young, shorn and half grown', () => {
  for (const [species, livestock] of ['sheep', 'cow', 'chicken'].map((name) => [name, registry.creatures.get(`creature:${name}`)!.livestock!] as const)) {
    const looks = livestock.coat === true ? ['young', 'shorn', 'half'] : ['young'];
    // A chick is yellow whatever hen it becomes.
    const coats = species === 'chicken' ? 1 : livestock.variants.length;
    for (const look of looks) for (let coat = 1; coat <= coats; coat += 1) {
      const name = `farm_${species}_${look}_0${coat}`;
      expect(existsSync(new URL(`../../assets/characters/${name}.sprite.json`, import.meta.url)), name).toBe(true);
    }
  }
});
