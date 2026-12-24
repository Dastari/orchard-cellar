import { expect, it } from 'vitest';
import { UI_MACHINE_SAMPLES } from '../../lab/machine-samples.js';
import { uiStationModel } from './stations.js';

const bench = UI_MACHINE_SAMPLES['workbench']!['ready']!().facts!;
const lines = (model: ReturnType<typeof uiStationModel>) => model.cards.find(card => card.title === 'It needs')!.parts
  .flatMap(part => part.kind === 'need' ? [[part.itemKind, part.have, part.need]] : []);

it('says how much of each thing one piece takes, also when a whole stack lies in one place', () => {
  const laid = uiStationModel({ ...bench, carried: () => 0, benchStack: index => index === 0 ? { itemKind: 'wheat', quantity: 3 } : null, name: kind => kind === 'flour' ? 'Flour' : 'Wheat',
    bench: { recipes: [], selected: null, pattern: [], output: { itemKind: 'flour', quantity: 1 }, needs: [{ itemKind: 'wheat', quantity: 2 }] } });
  expect(lines(laid)).toEqual([['wheat', 3, 2]]); expect(laid.status.title).toBe('Ready to make flour');
});
it('counts the places of the pattern when nobody says what the recipe takes', () => {
  const laid = uiStationModel({ ...bench, carried: () => 0, benchStack: index => index < 2 ? { itemKind: 'plank', quantity: 1 } : null, name: () => 'Wooden Planks',
    bench: { recipes: [], selected: null, pattern: [], output: null } });
  expect(lines(laid)).toEqual([['plank', 2, 2]]);
});
it('shows the first-piece bonus on the workbench and hides experience for non-trade recipes', () => {
  const pairs = (model: ReturnType<typeof uiStationModel>) => model.cards.find(card => card.title === 'Recipes')!.parts
    .flatMap(part => part.kind === 'pair' ? [[part.name, part.value]] : []);
  const first = uiStationModel({ ...bench, bench: { recipes: [], selected: null, pattern: [], output: { itemKind: 'leather_cap', quantity: 1 }, experience: 125, firstBonus: 100, firstFactor: 5 } });
  expect(pairs(first)).toContainEqual(['First piece', '+125 (×5)']);
  const repeat = uiStationModel({ ...bench, bench: { recipes: [], selected: null, pattern: [], output: { itemKind: 'leather_cap', quantity: 1 }, experience: 25 } });
  expect(pairs(repeat)).toContainEqual(['Experience', '+25']);
  const plain = uiStationModel({ ...bench, bench: { recipes: [], selected: null, pattern: [], output: { itemKind: 'plank', quantity: 4 }, experience: 0 } });
  expect(pairs(plain).map(([name]) => name)).not.toContain('Experience');
  expect(pairs(plain).map(([name]) => name)).not.toContain('First piece');
});
