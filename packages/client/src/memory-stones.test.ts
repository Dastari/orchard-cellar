import { bootstrapContentRegistry, MEMORY, TRAVEL } from '@orchard/sim';
import { lodestoneNetwork } from '@orchard/sim/travel';
import type { MemoryMark } from '@orchard/sim/memory-stones';
import { expect, it } from 'vitest';
import { essenceIn, heldStones, markModel, recallModel, stoneNote, tendedStones, type CarriedItem } from './memory-stones.js';

const network = lodestoneNetwork(bootstrapContentRegistry())!, ash = network.byId.get('ash')!;
const marks = [{ number: 41, spaceId: network.spaceId, tileX: ash.tileX + 30, tileY: ash.tileY, look: 'ash', journeys: 1 }, { number: 42, spaceId: network.spaceId, tileX: ash.tileX, tileY: ash.tileY + 2, look: 'ash', journeys: 0 }] as unknown as MemoryMark[];
const cell = (itemKind: string, index: number, durability?: number, container = 'backpack'): CarriedItem => ({ itemKind, index, container, quantity: 1, ...(durability === undefined ? {} : { durability }) });
const bag = [cell('memory_stone', 0, 6, 'hotbar'), cell('memory_stone_ash', 1, 41), cell('memory_stone_worn', 2, 42), cell('memory_stone_home', 3, 999), cell('memory_stone', 1, 10, 'equipment'), { itemKind: 'arcane_essence', quantity: 3 }, { itemKind: 'ember_essence', quantity: 2 }];
const stones = heldStones(network, bag, marks);

it('reads the stones in the bag: empty, marked, used up and somebody else’s', () => {
  expect(stones.map(({ cell: at, marked, number, journeys, look }) => [at, marked, number, journeys, look])).toEqual([['hotbar:0', false, 0, 6, null], ['backpack:1', true, 41, 1, 'ash'], ['backpack:2', true, 42, 0, 'ash'], ['backpack:3', true, 0, 0, null]]);
  expect(stones[1]!.tiles).toBeGreaterThan(20); expect(essenceIn(bag)).toBe(5); expect(MEMORY.marks).toBeGreaterThan(1);
});
it('asks into which stone the place goes, and says what is forgotten', () => {
  const { rows, warns, notice } = markModel(stones, 5); expect(warns).toBe(false); expect(notice).toMatch(/forgotten/u);
  expect(rows.map(row => [row.id, row.action ?? 'Mark', row.shut, row.note])).toEqual([['hotbar:0', 'Mark', false, '6 journeys left'], ['backpack:1', 'Replace', false, '1 journey left'], ['backpack:2', 'Replace', false, 'No journeys left'], ['backpack:3', 'Mark', true, 'Wipe it at a lodestone first']]);
  expect(markModel([], 5)).toMatchObject({ warns: true, rows: [], notice: 'You carry no memory stone. Make one at a workbench from stone and Essence.' });
});
it('offers only the ways that are open, and says why the others are not', () => {
  const open = recallModel(stones, 5, null); expect(open).toMatchObject({ warns: false, title: 'Recall' }); expect(open.rows.map(row => [row.id, row.shut])).toEqual([['41', false], ['42', true], ['0', true]]); expect(open.rows[0]!.note).toMatch(/^\d+ tiles away from it\. 1 journey left$/u);
  expect(recallModel(stones, 0, null)).toMatchObject({ warns: true, notice: `A Recall needs ${TRAVEL.recall.essence} Essence.` }); const barred = recallModel(stones, 5, 'Not in a fight. Wait 3 seconds.'); expect(barred.notice).toBe('Not in a fight. Wait 3 seconds.'); expect(barred.rows.every(row => row.shut)).toBe(true);
  expect(recallModel(stones.slice(0, 1), 5, null).notice).toBe('Your stones are empty. Cast Mark where you want to come back to.');
});
it('fills what is not full and wipes what is marked', () => {
  expect(tendedStones(stones, 5).map(({ id, fill, wipe }) => [id, fill?.shut ?? null, wipe])).toEqual([['hotbar:0', false, false], ['backpack:1', false, true], ['backpack:2', false, true], ['backpack:3', null, true]]); expect(tendedStones(stones, 4)[0]!.fill).toEqual({ price: TRAVEL.refillEssence, shut: true });
});
it('says on the label where a stone leads and how often', () => {
  const say = (kind: string, durability?: number): string | null => stoneNote(kind, durability, network, marks);
  expect(say('memory_stone', 10)).toBe('Cast Mark to put a place in it\n10 of 10 journeys'); expect(say('memory_stone_ash', 41)).toMatch(/, \d+ tiles\n1 of 10 journeys$/u); expect(say('memory_stone_worn', 42)).toMatch(/0 of 10 journeys\. Fill it at a lodestone: 5 Essence$/u); expect(say('memory_stone_home', 7)).toMatch(/^Somebody else marked it/u); expect(say('axe', 3)).toBeNull();
});
