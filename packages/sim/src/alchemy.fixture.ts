/** A lore for tests, with plants that do not exist. Its pairs mean nothing in the game. */
export const TEST_LORE = {
  traits: {
    'test_leaf:ground': { property: 'cool', grain: { from: 250, to: 500 } },
    'test_leaf:heated': { property: 'biting', heat: { from: 500, to: 750 }, turns: 3 },
    'test_root:ground': { property: 'warm', grain: { from: 500, to: 750 } },
    'test_root:heated': { property: 'lively', heat: { from: 750, to: 1000 }, turns: 5 },
    'test_root:distilled': { property: 'numbing', grain: { from: 500, to: 750 }, heart: { from: 333, to: 667 } },
    'test_slime:heated': { property: 'bright', heat: { from: 250, to: 500 }, turns: 2 },
  },
  mixtures: [
    { id: 'test_draught', pair: ['biting', 'cool'], bases: ['water'], outputs: ['test_small', 'test_middle', 'test_large'], fine: [{ itemKind: 'test_fine', quantity: 1 }], hand: 'healing', track: 'magic', experience: 8, first: true },
    { id: 'test_drops', pair: ['numbing', 'biting'], bases: ['water'], outputs: ['test_drops'], hand: 'healing', track: 'magic', experience: 12 },
    { id: 'test_flask', pair: ['warm', 'bright'], bases: ['sunflower_oil'], outputs: ['test_flask'], hand: 'blades', track: 'combat', experience: 14 },
  ],
  oilGoods: ['test_root', 'test_slime'],
};
export const TEST_PRICES: Readonly<Record<string, number>> = { test_leaf: 5, test_root: 3, test_slime: 4, test_small: 24, test_middle: 48, test_large: 70, test_fine: 80, test_drops: 20, test_flask: 60, glass_tube: 2, sunflower_oil: 5 };
