import { describe, expect, it } from 'vitest';
import { farmActionPrompt, type FarmActionPromptState } from './farm-action-prompt.js';

const BASE: FarmActionPromptState = {
  targeted: true,
  selectedTool: 'water',
  seedSelected: false,
  treeSeedSelected: false,
  soilExists: true,
  soilWatered: false,
  cropName: null,
  cropMature: false,
  cropWatered: false,
};

describe('farm action prompt', () => {
  it('offers to water a dry planted crop when the watering can is selected', () => {
    expect(farmActionPrompt({ ...BASE, cropName: 'Strawberry' })).toBe('[F] WATER STRAWBERRY');
  });

  it('reports the selected crop as already watered from its current soil window', () => {
    expect(farmActionPrompt({
      ...BASE,
      cropName: 'Strawberry',
      soilWatered: true,
      cropWatered: true,
    })).toBe('STRAWBERRY ALREADY WATERED');
  });

  it('retains passive crop status when no farm tool action takes priority', () => {
    expect(farmActionPrompt({
      ...BASE,
      selectedTool: null,
      cropName: 'Strawberry',
    })).toBe('STRAWBERRY NEEDS WATER');
  });

  it('uses the inventory interaction key for mature crop harvesting', () => {
    expect(farmActionPrompt({
      ...BASE,
      selectedTool: null,
      cropName: 'Strawberry',
      cropMature: true,
      cropWatered: true,
    })).toBe('[E] HARVEST STRAWBERRY');
  });

  it('offers to dig up a crop at any growth stage when the hoe is selected', () => {
    const crop = { ...BASE, selectedTool: 'cultivate' as const, cropName: 'Strawberry' };
    expect(farmActionPrompt({ ...crop, cropMature: false })).toBe('[F] DIG UP STRAWBERRY');
    expect(farmActionPrompt({ ...crop, cropMature: true })).toBe('[F] DIG UP STRAWBERRY');
  });
});


it('offers tree-seed planting on grass and soil while crop seeds still need tilling', () => {
  const seed = { ...BASE, selectedTool: null, seedSelected: true };
  for (const soilExists of [false, true]) {
    expect(farmActionPrompt({ ...seed, treeSeedSelected: true, soilExists })).toBe('[F] PLANT TREE SEED');
  }
  expect(farmActionPrompt({ ...seed, soilExists: false })).toBe('TILL SOIL BEFORE PLANTING');
  expect(farmActionPrompt({ ...seed, soilExists: true })).toBe('[F] PLANT SEEDS');
});

it('explains compost treatment and refuses misleading repeat prompts', () => {
  const compost = { ...BASE, selectedTool: null, compostSelected: true, cropName: 'Strawberry' };
  expect(farmActionPrompt(compost)).toBe('[F] COMPOST STRAWBERRY (+25% GROWTH, ONCE PER PLANTING)');
  expect(farmActionPrompt({ ...compost, cropComposted: true })).toBe('STRAWBERRY ALREADY COMPOSTED');
  expect(farmActionPrompt({ ...compost, cropMature: true })).toBe('[E] HARVEST STRAWBERRY');
  expect(farmActionPrompt({ ...compost, cropName: null })).toBe('TARGET A GROWING CROP');
});

describe('shovel prompt', () => {
  const state = {
    targeted: true, selectedTool: 'dig', seedSelected: false, treeSeedSelected: false,
    soilExists: false, soilWatered: false, cropName: null, cropMature: false, cropWatered: false,
  } as const;
  it('names what the ground holds and stays quiet elsewhere', () => {
    expect(farmActionPrompt({ ...state, digGround: 'sand' })).toBe('[F] DIG SAND');
    expect(farmActionPrompt({ ...state, digGround: 'clay' })).toBe('[F] DIG CLAY');
    expect(farmActionPrompt({ ...state, digGround: null })).toBeNull();
  });
});
