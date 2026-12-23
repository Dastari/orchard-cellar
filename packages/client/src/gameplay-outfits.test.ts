import { createCanvas, ImageData } from '@napi-rs/canvas';
import { bootstrapContentRegistry, type NpcContentDefinition } from '@orchard/sim';
import { lookSheets, outfitLook, wardrobeArt, type WardrobeLook } from '@orchard/ui/wardrobe';
import { wardrobeFetch } from '@orchard/ui/wardrobe/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { drawResidentPortrait, drawTuckedResident, drawWorldResident, npcLook } from './gameplay-residents.js';

const registry = bootstrapContentRegistry(), smith = registry.npcs.get('npc:willow_smith')!;
const outfit: NonNullable<NpcContentDefinition['outfit']> = {
  looks: { hairKind: 'long', shirtKind: 'farmer_blue', pantsKind: 'farmer_black', shoesKind: 'brown', hairColour: 'grey', skin: 'light', eyes: 'natural', beard: 'long_braided' },
  wears: { head: { piece: 'head_wizard_hat', way: 'cloth.teal/cloth.purple/metal.gold/cloth.linen' }, body: { piece: 'body_long_robe', way: 'cloth.teal/cloth.purple/metal.gold/cloth.charcoal' }, cloak: { piece: 'cloak_ragged_mantle' } },
  holds: { piece: 'staff_orb' },
};
const mage: NpcContentDefinition = { ...smith, outfit };
const page = (width: number, height: number) => { const canvas = createCanvas(width, height); return { canvas, context: canvas.getContext('2d') as unknown as CanvasRenderingContext2D }; };
const rows = (canvas: ReturnType<typeof page>['canvas']): number[] => { const { width, height } = canvas, { data } = canvas.getContext('2d').getImageData(0, 0, width, height); return Array.from({ length: height }, (_, y) => y).filter(y => Array.from({ length: width }, (_, x) => data[(y * width + x) * 4 + 3]!).some(Boolean)); };
const need = async (look: WardrobeLook) => { await wardrobeArt.load(); await Promise.all(lookSheets(look, wardrobeArt.wardrobe!).map(sheet => wardrobeArt.request(sheet))); };
beforeAll(async () => { vi.stubGlobal('fetch', await wardrobeFetch()); vi.stubGlobal('ImageData', ImageData); vi.stubGlobal('document', { createElement: () => createCanvas(64, 64) }); });
afterAll(() => vi.unstubAllGlobals());

it('dresses a person like a player from their own data', () => {
  expect(npcLook(mage, 'working')).toEqual({ figure: outfitLook(mage.outfit!) });
  expect(outfitLook(mage.outfit!)).toMatchObject({ skin: 'light', hair: { style: 'long', colour: 'grey' }, beard: { style: 'long_braided' }, worn: outfit.wears, held: { design: 'staff_orb' } });
  // One definition, one look: the finished figures are found again by it.
  expect(outfitLook(mage.outfit!)).toBe(outfitLook({ ...mage }.outfit!));
  expect(npcLook(smith, 'working')).toHaveProperty('dress');
});
it('puts hat, robe and staff away for the night', () => {
  const look = npcLook(mage, 'sleep')!;
  expect('figure' in look && [look.figure.worn, look.figure.held, look.figure.hair]).toEqual([undefined, undefined, { style: 'long', colour: 'grey' }]);
});
it('leaves the drawing to the old picture until the sheets are here, then walks, looks out of the talk and sleeps under the covers', async () => {
  const awake = npcLook(mage, 'walking')!, asleep = npcLook(mage, 'sleep')!, early = page(80, 80);
  expect(drawWorldResident(early.context, awake, 40, 60, 'down', true, 0, 0, 0, 1)).toBeUndefined(); expect(rows(early.canvas)).toEqual([]);
  if (!('figure' in awake) || !('figure' in asleep)) throw new Error('a figure was expected');
  await need(awake.figure); await need(asleep.figure);
  const walk = page(80, 80), face = page(40, 40), bed = page(80, 80);
  expect(drawWorldResident(walk.context, awake, 40, 60, 'down', true, 0, 0, 0, 1)).toMatchObject({ holding: true });
  expect(drawResidentPortrait(face.context, awake, { x: 0, y: 0, width: 40, height: 40 })).toBe(true);
  expect(drawTuckedResident(bed.context, asleep, { x: 40, y: 60 }, 0, 0, 1)).toBeDefined();
  // The pillow shows the head down to the chin, 15 pixels above the foot of the figure.
  expect(Math.max(...rows(bed.canvas))).toBe(45); expect(Math.max(...rows(walk.canvas))).toBeGreaterThan(48); expect(rows(face.canvas).length).toBeGreaterThan(30);
});
