import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import { farmLivestock, newFarmAnimal } from '@orchard/sim/livestock';
import { TILE_SIZE_FIXED } from '@orchard/sim/state';
import { AUTHORITY_TICKS_PER_DAY } from '@orchard/sim/time';
import { describe, expect, it } from 'vitest';
import { animalMood, eggsByNest, farmAnimalPicture, farmYardInteractions, nestLook, rackLook, type FarmAnimal, type FarmYardView } from './farm-animals.js';

const registry = bootstrapContentRegistry(), rules = farmLivestock(registry)!, day = (count: number) => BigInt(count * AUTHORITY_TICKS_PER_DAY);
const animal = (species: string, change: Partial<FarmAnimal> = {}): FarmAnimal => ({ npcId: 5n, homeId: 1n, species, variant: 0, ...newFarmAnimal(rules, 0), ...change });
const barn = [...registry.objects.values()].find((one) => one.components.farming?.stable?.kind === 'barn')!.id;
const placed = (id: bigint, definitionId: string, stateJson = '{}') => ({ id, kind: definitionId.slice(7), definitionId, tileX: 5, tileY: 5, spaceId: 10, stateJson });
function look(change: Partial<FarmYardView>) {
  const done: string[] = [], act = (name: string) => (id: bigint, success: string) => { done.push(`${name} ${id}: ${success}`); };
  const at = { x: Math.floor(5.5 * TILE_SIZE_FIXED), y: Math.floor(5.5 * TILE_SIZE_FIXED) };
  const offers = farmYardInteractions({ registry, animalTick: day(9), spaceId: 10, player: at, animals: [], walkerOf: () => ({ ...at, spaceId: 10, wanderDirection: 'graze' }), placeables: [], held: null, ...change },
    { house: act('house'), care: act('care'), eggs: act('eggs'), fill: act('fill'), say: (message) => { done.push(message); } });
  for (const offer of offers) offer.activate();
  return { prompts: offers.map(({ prompt }) => prompt), done };
}

describe('the animals of a farm on the screen', () => {
  it('show their age and their coat, each in its own colour', () => {
    const grey = animal('sheep', { variant: 8 });
    expect(farmAnimalPicture(registry, grey, day(1))).toEqual({ species: 'sheep', variant: 1, family: 'farm_sheep_young' });
    expect(farmAnimalPicture(registry, grey, day(4))).toEqual({ species: 'sheep', variant: 8 });
    expect(farmAnimalPicture(registry, { ...grey, givenDay: 9 }, day(9))).toMatchObject({ family: 'farm_sheep_shorn', variant: 1 }); expect(farmAnimalPicture(registry, { ...grey, givenDay: 9 }, day(10))).toMatchObject({ family: 'farm_sheep_half' });
    expect(farmAnimalPicture(registry, animal('wolf'), day(1))).toBeNull();
  });
  it('fill racks and nests as far as they are full', () => {
    expect([0, 1, 8, 9, 16, 17, 24].map((hay) => rackLook(hay, 24))).toEqual(['base', 'some', 'some', 'half', 'half', 'full', 'full']); expect([0, 1, 2, 3, 6].map(nestLook)).toEqual(['base', 'one', 'two', 'many', 'many']);
    const hens = [7n, 6n, 5n].map((npcId) => animal('chicken', { npcId }));
    expect(eggsByNest(registry, hens, [placed(9n, 'object:nest_box'), placed(8n, 'object:nest_box')], day(3))).toEqual(new Map([[8n, 4], [9n, 2]]));
  });
});

describe('E in the yard', () => {
  it('shears with shears, else strokes, else says what is missing', () => {
    expect(look({ animals: [animal('sheep')], held: { itemKind: 'sheep_shears', quantity: 1 } })).toEqual({ prompts: ['[E] Shear the sheep'], done: ['care 5: The sheep gave fleece'] });
    expect(look({ animals: [animal('sheep')] }).prompts).toEqual(['[E] Stroke the sheep']); expect(look({ animals: [animal('sheep', { strokedDay: 9 })] })).toMatchObject({ prompts: ['[E] The sheep is ready'], done: [expect.stringContaining('sheep shears')] });
    expect(look({ animals: [animal('cow', { strokedDay: 9, givenDay: 9 })] }).prompts).toEqual([]); expect(look({ animals: [animal('cow')], animalTick: day(1) }).prompts).toEqual(['[E] Stroke the calf']);
  });
  it('offers nothing for an animal that is in, or on another farm', () => {
    const at = { x: Math.floor(5.5 * TILE_SIZE_FIXED), y: Math.floor(5.5 * TILE_SIZE_FIXED) };
    for (const walker of [{ ...at, spaceId: 10, wanderDirection: 'inside_barn' }, { ...at, spaceId: 11, wanderDirection: 'graze' }, undefined]) expect(look({ animals: [animal('sheep')], walkerOf: () => walker }).prompts).toEqual([]);
  });
  it('fills the rack, gathers eggs, and tells how much there is', () => {
    expect(look({ placeables: [placed(3n, 'object:hay_rack', '{"hay":20}')], held: { itemKind: 'hay', quantity: 9 } })).toEqual({ prompts: ['[E] Fill the rack'], done: ['fill 3: 4 hay in the rack'] });
    expect(look({ placeables: [placed(3n, 'object:hay_rack', '{"hay":20}')] }).done[0]).toContain('20 of 24');
    expect(look({ placeables: [placed(4n, 'object:nest_box')], animals: [animal('chicken', { strokedDay: 9, givenDay: 8 })], walkerOf: () => undefined }).prompts).toEqual(['[E] Gather 1 egg']);
  });
  it('shows a young one its home, and says when it is the wrong one or full', () => {
    const { door, near } = (() => { const [home] = [placed(1n, barn)]; return { door: home!, near: registry.objects.get(barn)!.components.placement!.footprint! }; })();
    const player = { x: Math.floor((door.tileX + near[0]!.length / 2) * TILE_SIZE_FIXED), y: Math.floor((door.tileY + near.length + .5) * TILE_SIZE_FIXED) };
    const with_ = (itemKind: string, animals: readonly FarmAnimal[] = []) => look({ player, placeables: [door], held: { itemKind, quantity: 1 }, animals, walkerOf: () => undefined });
    expect(with_('lamb')).toEqual({ prompts: ['[E] Bring the lamb home'], done: ['house 1: The lamb has a home. It is grown in about 2.5 hours.'] }); expect(with_('chick').done).toEqual(['A chick lives in a coop.']);
    expect(with_('lamb', Array.from({ length: 6 }, (_, i) => animal('cow', { npcId: BigInt(i) }))).done).toEqual(['The barn is full.']); expect(with_('axe').prompts).toEqual([]);
  });
  it('tells the mood in words', () => {
    expect(animalMood(registry, 'cow', animal('cow', { hungry: true }))).toContain('hungry'); expect(animalMood(registry, 'cow', animal('cow', { care: rules.leastCare }))).toContain('shy');
    expect(animalMood(registry, 'cow', animal('cow', { care: 100 }))).toContain('happy'); expect(animalMood(registry, 'cow', animal('cow'))).toContain('content');
  });
});
