import { bootstrapContentRegistry, EQUIPMENT_SLOTS } from '@orchard/sim';
import { useDyes, wornItemLook } from '@orchard/ui/wardrobe';
import { localWardrobe } from '@orchard/ui/wardrobe/testing';
import { beforeAll, expect, it } from 'vitest';
import { dyeModel, isDyeVats, triedGear, type DyeView } from './dye-vats.js';

const registry = bootstrapContentRegistry(), at = (slot: string): number => EQUIPMENT_SLOTS.find(({ id }) => id === slot)!.index;
const view = (more: Partial<DyeView> = {}): DyeView => ({ registry, worn: [{ index: at('body'), itemKind: 'oilskin_coat' }, { index: at('head'), itemKind: 'bulwark_helm' }], visibleGear: 'oilskin_coat,bulwark_helm', held: () => 0, ...more });
beforeAll(() => { useDyes(registry.dyes); });

it('offers for each worn piece only the parts of cloth and leather, with what they cost and what is missing', async () => {
  const { pieces, colours } = (await localWardrobe()).wardrobe!, held = (item: string): number => item === 'red_dye' ? 1 : 0;
  const body = dyeModel(view({ held }), pieces, colours).pieces.find(({ slot }) => slot === 'body')!; expect(body.name).toBe('Oilskin Coat');
  const look = wornItemLook('oilskin_coat')![1], made = (look.way ?? (pieces as Record<string, { way?: string }>)[look.piece]!.way)!.split('/');
  expect(body.parts.map(({ part }) => part)).toEqual((['main', 'trim', 'accent', 'lining'] as const).filter((_, index) => /^(cloth|leather)\./.test(made[index]!)));
  const red = body.parts.flatMap(({ colours: all }) => all).find(({ dye }) => dye === 'red')!; expect([red.cost, red.lacks]).toEqual(['2 Red Dye', '1 Red Dye']);
  // Metal takes no dye: of a helm only its cloth or leather is offered, and nothing of a watch.
  for (const { parts } of dyeModel(view(), pieces, colours).pieces) expect(parts.length).toBeGreaterThan(0);
  expect(dyeModel(view({ worn: [{ index: at('watch'), itemKind: 'brass_watch' }] }), pieces, colours).pieces).toEqual([]);
});
it('shows the dye that is on, and tries another without changing anything', async () => {
  const { pieces, colours } = (await localWardrobe()).wardrobe!, dyed = view({ visibleGear: 'oilskin_coat@red/-/-/-,bulwark_helm' });
  expect(dyeModel(dyed, pieces, colours).pieces.find(({ slot }) => slot === 'body')!.parts.find(({ part }) => part === 'main')!.dye).toBe('red');
  expect(triedGear(dyed, null)).toBe('oilskin_coat@red/-/-/-,bulwark_helm'); expect(triedGear(dyed, { slot: 'body', part: 'main', dye: 'blue' })).toBe('oilskin_coat@blue/-/-/-,bulwark_helm');
  expect(triedGear(dyed, { slot: 'body', part: 'main', dye: '-' })).toBe('oilskin_coat,bulwark_helm'); expect(triedGear(dyed, { slot: 'body', part: 'sleeve', dye: 'blue' })).toBe('oilskin_coat@red/-/-/-,bulwark_helm');
});
it('gives every chip colours a canvas understands, and each dye its own', async () => {
  const { pieces, colours } = (await localWardrobe()).wardrobe!;
  const [main] = dyeModel(view(), pieces, colours).pieces.find(({ slot }) => slot === 'body')!.parts;
  for (const ink of [main!.inks, ...main!.colours.map(({ inks }) => inks)].flat()) expect(ink).toMatch(/^#[0-9a-f]{6}$/i);
  expect(new Set(main!.colours.map(({ inks }) => inks[1])).size).toBe(main!.colours.length);
});
it('knows the vats from another station', () => {
  expect(isDyeVats(registry, { kind: 'dye_vats', definitionId: 'object:dye_vats' } as never)).toBe(true); expect(isDyeVats(registry, { kind: 'workbench', definitionId: 'object:workbench' } as never)).toBe(false); expect(isDyeVats(registry, null)).toBe(false);
});
