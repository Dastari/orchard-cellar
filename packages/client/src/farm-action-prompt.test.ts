import { describe, expect, it } from 'vitest';
import { farmActionPrompt, type FarmActionPromptState } from './farm-action-prompt.js';

const BASE: FarmActionPromptState = {
  targeted: true,
  selectedTool: 'water',
  seedSelected: false,
  treePlanting: null,
  soilExists: true,
  soilWatered: false,
  cropName: null,
  cropMature: false,
  cropWatered: false,
};

describe('farm action prompt', () => {
  it('offers to water a dry planted crop when the watering can is selected', () => {
    expect(farmActionPrompt({ ...BASE, cropName: 'Strawberry' })).toBe('[F] Water Strawberry');
  });

  it('reports the selected crop as already watered from its current soil window', () => {
    expect(farmActionPrompt({
      ...BASE,
      cropName: 'Strawberry',
      soilWatered: true,
      cropWatered: true,
    })).toBe('Strawberry already watered');
  });

  it('offers straw for a bed, and says when it is not needed', () => {
    const straw = { ...BASE, selectedTool: null, strawSelected: true, cropName: 'Tomato', cropWatered: true } as const;
    expect(farmActionPrompt(straw)).toBe('[F] Cover Tomato with straw (grows at half speed in winter)');
    expect(farmActionPrompt({ ...straw, strawRefusal: 'bed_already_covered' })).toBe('Tomato already lies under straw');
    expect(farmActionPrompt({ ...straw, strawRefusal: 'crop_needs_no_straw' })).toBe('Tomato needs no straw here');
    expect(farmActionPrompt({ ...straw, cropMature: true })).toBe('[E] Harvest Tomato');
    expect(farmActionPrompt({ ...straw, cropName: null })).toBe('Target a growing crop');
    const empty = { ...straw, strawSelected: false } as const;
    expect(farmActionPrompt({ ...empty, cropWinter: 'waits' })).toBe('Tomato waits for spring. Straw over the bed keeps it growing');
    expect(farmActionPrompt({ ...empty, cropWinter: 'straw' })).toBe('Tomato growing slowly under straw');
  });

  it('says where a herb wants to stand, and why a night crop waits', () => {
    const seed = { ...BASE, selectedTool: null, seedSelected: true };
    expect(farmActionPrompt({ ...seed, seedRefusal: 'crop_needs_darkness' })).toBe('Plant this in your cellar, without light');
    expect(farmActionPrompt({ ...seed, seedRefusal: 'crop_needs_daylight', underground: true })).toBe('This needs daylight');
    expect(farmActionPrompt({ ...seed, seedRefusal: null })).toBe('[F] Plant seeds');
    expect(farmActionPrompt({ ...BASE, selectedTool: null, cropName: 'Moonwort', cropWatered: true, cropAsleep: true })).toBe('Moonwort grows only at night');
    expect(farmActionPrompt({ ...BASE, selectedTool: 'cultivate', underground: true })).toBe('[F] Level the soil');
  });

  it('retains passive crop status when no farm tool action takes priority', () => {
    expect(farmActionPrompt({
      ...BASE,
      selectedTool: null,
      cropName: 'Strawberry',
    })).toBe('Strawberry needs water');
  });

  it('uses the inventory interaction key for mature crop harvesting', () => {
    expect(farmActionPrompt({
      ...BASE,
      selectedTool: null,
      cropName: 'Strawberry',
      cropMature: true,
      cropWatered: true,
    })).toBe('[E] Harvest Strawberry');
  });

  it('offers to dig up a crop at any growth stage when the hoe is selected', () => {
    const crop = { ...BASE, selectedTool: 'cultivate' as const, cropName: 'Strawberry' };
    expect(farmActionPrompt({ ...crop, cropMature: false })).toBe('[F] Dig up Strawberry');
    expect(farmActionPrompt({ ...crop, cropMature: true })).toBe('[F] Dig up Strawberry');
  });
});


it('offers tree-seed planting on grass and soil while crop seeds still need tilling', () => {
  const seed = { ...BASE, selectedTool: null, seedSelected: true };
  for (const soilExists of [false, true]) {
    expect(farmActionPrompt({ ...seed, treePlanting: '[F] Plant tree seed', soilExists })).toBe('[F] Plant tree seed');
  }
  expect(farmActionPrompt({ ...seed, soilExists: false })).toBe('Till soil before planting');
  expect(farmActionPrompt({ ...seed, soilExists: true })).toBe('[F] Plant seeds');
});

it('explains compost treatment and refuses misleading repeat prompts', () => {
  const compost = { ...BASE, selectedTool: null, compostSelected: true, cropName: 'Strawberry' };
  expect(farmActionPrompt(compost)).toBe('[F] Compost Strawberry (+25% growth, once per planting)');
  expect(farmActionPrompt({ ...compost, cropComposted: true })).toBe('Strawberry already composted');
  expect(farmActionPrompt({ ...compost, cropMature: true })).toBe('[E] Harvest Strawberry');
  expect(farmActionPrompt({ ...compost, cropName: null })).toBe('Target a growing crop');
});

it('asks for a step closer when the tool does not reach, as the key would do nothing', () => {
  const far = { ...BASE, cropName: 'Strawberry', outOfReach: true };
  expect(farmActionPrompt(far)).toBe('Step closer to water Strawberry');
  expect(farmActionPrompt({ ...far, selectedTool: 'cultivate', cropName: null })).toBe('Step closer to restore grass');
  expect(farmActionPrompt({ ...far, soilWatered: true })).toBe('Strawberry already watered');
});

describe('shovel prompt', () => {
  const state = {
    targeted: true, selectedTool: 'dig', seedSelected: false, treePlanting: null,
    soilExists: false, soilWatered: false, cropName: null, cropMature: false, cropWatered: false,
  } as const;
  it('names what the ground holds and stays quiet elsewhere', () => {
    expect(farmActionPrompt({ ...state, digGround: 'sand' })).toBe('[F] Dig sand');
    expect(farmActionPrompt({ ...state, digGround: 'clay' })).toBe('[F] Dig clay');
    expect(farmActionPrompt({ ...state, digGround: null })).toBeNull();
  });
});
