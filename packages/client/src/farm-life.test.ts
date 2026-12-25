import { bootstrapContentRegistry, TILE_SIZE_FIXED } from '@orchard/sim';
import { describe, expect, it, vi } from 'vitest';
import { drawFriendHeart, farmLifeInteractions, type FarmLifeView } from './farm-life.js';

const registry = bootstrapContentRegistry();
const middle = 5.5 * TILE_SIZE_FIXED;
const species: Record<string, string> = { 1: 'sheep', 2: 'cow', 3: 'horse' };
const animal = (id: bigint, x: number) => ({ id, x: middle + x, y: middle, spaceId: 0, health: 5 });

function offers(skillRanks: Record<string, number>, view: Partial<FarmLifeView> = {}) {
  const actions = { gatherHoneycomb: vi.fn(), tendAnimal: vi.fn(), notReady: vi.fn(), treadFruit: vi.fn() };
  const list = farmLifeInteractions({ registry, skillRanks, authorityTick: 10_000n, spaceId: 0,
    player: { x: middle, y: middle, facing: 'right' }, npcs: [], speciesOf: id => species[String(id)], placeables: [], hives: [], friends: [], produce: [],
    ...view }, actions);
  return { prompts: list.map(({ prompt }) => prompt), use: (index = 0) => list[index]!.activate(), actions };
}

describe('farm life prompts', () => {
  const hives = [{ id: 1n, tileX: 6, tileY: 5, spaceId: 0, honey: 60 }];
  const placeables = [{ id: 9n, kind: 'beehive', definitionId: 'object:beehive', tileX: 5, tileY: 6, spaceId: 0, processStartTick: 9_000n }];
  const npcs = [animal(1n, 100), animal(2n, -100), animal(3n, 50)];

  it('offers nothing to a player without the skills', () => {
    expect(offers({}, { hives, placeables, npcs }).prompts).toEqual([]);
  });
  it('names the honeycomb a hive holds, and says when it holds none', () => {
    const both = offers({ beekeeping: 1 }, { hives, placeables });
    expect(both.prompts).toEqual(['[E] Gather 2 honeycomb', '[E] Look at the hive']);
    both.use(0); expect(both.actions.gatherHoneycomb).toHaveBeenCalledWith(false, 1n, 'Gathered 2 honeycomb');
    both.use(1); expect(both.actions.notReady).toHaveBeenCalledOnce();
    expect(offers({ beekeeping: 1 }, { hives: [{ ...hives[0]!, tileX: 12 }] }).prompts).toEqual([]);
  });
  it('offers the crystals of a bed to anyone', () => {
    const bed = { id: 7n, kind: 'crystal_bed', definitionId: 'object:crystal_bed', tileX: 5, tileY: 6, spaceId: 0, processStartTick: 1_000n };
    const grown = offers({}, { placeables: [bed] });
    expect(grown.prompts).toEqual(['[E] Gather 5 crystal shards']);
    grown.use(); expect(grown.actions.gatherHoneycomb).toHaveBeenCalledWith(true, 7n, 'Gathered 5 crystal shards');
    expect(offers({}, { placeables: [{ ...bed, processStartTick: 8_000n }] }).prompts).toEqual(['[E] Gather 1 crystal shard']);
    const empty = offers({}, { placeables: [{ ...bed, processStartTick: 9_999n }] });
    expect(empty.prompts).toEqual(['[E] Look at the crystals']); empty.use(); expect(empty.actions.notReady).toHaveBeenCalledOnce();
  });
  it('treads the fruit in the hand, inside the tub', () => {
    const tub = { id: 8n, kind: 'treading_tub', definitionId: 'object:treading_tub', tileX: 5, tileY: 5, spaceId: 0 };
    const held = { itemKind: 'grape', quantity: 9 }, full = offers({}, { placeables: [tub], held });
    expect(full.prompts).toEqual(['[E] Tread 3 grapes']);
    full.use(); expect(full.actions.treadFruit).toHaveBeenCalledWith(8n, expect.stringMatching(/^Trodden: 3 .*, 3 pomace$/u));
    expect(offers({}, { placeables: [tub], held: { itemKind: 'axe', quantity: 1 } }).prompts).toEqual(['[E] Tread fruit']);
    const beside = offers({}, { placeables: [{ ...tub, tileX: 6 }], held });
    expect(beside.prompts).toEqual(['[E] Look at the treading tub']); beside.use(); expect(beside.actions.treadFruit).not.toHaveBeenCalled();
  });
  it('offers wool first, then friendship, for farm animals only', () => {
    const skills = { herd_keeper: 1, animal_friend: 1 };
    expect(offers(skills, { npcs }).prompts).toEqual(['[E] Gather wool from the sheep', '[E] Make friends with the cow']);
    const gathered = offers(skills, { npcs, produce: [{ npcId: 1n, readyTick: 20_000n }] });
    expect(gathered.prompts[0]).toBe('[E] Make friends with the sheep');
    gathered.use(); expect(gathered.actions.tendAnimal).toHaveBeenCalledWith(1n, 'The sheep follows you');
  });
  it('sends a friend home only when the player faces it', () => {
    const friends = [{ npcId: 1n, untilTick: 12_000n }, { npcId: 2n, untilTick: 12_000n }];
    expect(offers({ animal_friend: 2 }, { npcs, friends }).prompts).toEqual(['[E] Send the sheep home']);
    expect(offers({ animal_friend: 2 }, { npcs: [npcs[1]!], friends: [{ npcId: 2n, untilTick: 9_999n }] }).prompts)
      .toEqual(['[E] Make friends with the cow']);
  });
  it('draws the heart on whole pixels', () => {
    const fillRect = vi.fn();
    drawFriendHeart({ fillRect, fillStyle: '' } as unknown as CanvasRenderingContext2D, 10.4, 20.6, 2);
    expect(fillRect.mock.calls.length).toBeGreaterThan(20);
    expect(fillRect.mock.calls.flat().every(Number.isInteger)).toBe(true);
  });
});
