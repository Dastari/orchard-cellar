import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { assetsRoot } from './assets/load.js';
import { directions, people, renderIdle, resolveLook, scenarios } from './living-wardrobe.js';

const [mara, player] = people;
const [work, sleep, travel, plate, helm] = scenarios;
function pixels(layers: ReturnType<typeof resolveLook>, facing: (typeof directions)[number]) {
  return Buffer.from(renderIdle(layers, facing).getContext('2d').getImageData(0, 0, 32, 40).data);
}

describe('standing wardrobe study', () => {
  it('binds the individual to her authored work art and preserves her face and bun', () => {
    const npcs = JSON.parse(readFileSync(new URL('content/npcs.json', assetsRoot), 'utf8'));
    expect(npcs).toContainEqual(
      expect.objectContaining({
        id: mara.id,
        displayName: mara.name,
        actorAsset: mara.features.actor,
      }),
    );
    expect(resolveLook(mara, work)).toEqual([{ asset: mara.features.actor }]);
    for (const facing of directions) {
      const head = (look: (typeof scenarios)[number]) =>
        pixels(resolveLook(mara, look), facing).subarray(0, 24 * 32 * 4);
      for (const look of [sleep, travel, plate]) expect(head(look).equals(head(work))).toBe(true);
    }
    expect(() => resolveLook(mara, { outfit: 'work', helmet: true })).toThrow(/own equipment art/);
  });

  it('matches the UI portrait rig for the sample player at work', async () => {
    // Load only the source contract for this cross-package check, outside the tools build.
    const modulePath = '../../ui/src/kit/components/character-portrait.ts';
    const { uiCharacterPortraitAssets } = await import(modulePath);
    expect(resolveLook(player, work).map((layer) => layer.asset)).toEqual(
      uiCharacterPortraitAssets({
        hairKind: 'hair_4_ginger',
        shirtKind: 'farmer_green',
        pantsKind: 'farmer_white_brown',
        shoesKind: 'brown',
      }),
    );
  });

  for (const person of people) {
    it(person.name + ' mirrors the entire stack and visibly changes every outfit', () => {
      const views = directions.map(() => new Set<string>());
      for (const change of scenarios) {
        const layers = resolveLook(person, change);
        const images = directions.map((direction, i) => {
          const image = pixels(layers, direction);
          views[i]!.add(image.toString('base64'));
          return image;
        });
        const mirrored = Buffer.alloc(32 * 40 * 4);
        for (let i = 0; i < 32 * 40; i++) {
          mirrored.writeUInt32LE(images[1]!.readUInt32LE(i * 4), (i ^ 31) * 4);
        }
        expect(images[3]!.equals(mirrored)).toBe(true);
      }
      for (const view of views) expect(view.size).toBe(scenarios.length);
    });

    it(person.name + ' replaces shirt and hair under plate, then restores both', () => {
      const before = resolveLook(person, travel);
      const equipped = resolveLook(person, helm).map((layer) => layer.asset);
      expect(equipped).toEqual([
        'player_cf_base',
        person.travel.pants,
        'wearable_cf_plate_chest',
        person.travel.shoes,
        'player_cf_hands',
        'wearable_cf_plate_helmet',
      ]);
      expect(resolveLook(person, travel)).toEqual(before);
      expect(resolveLook(person, sleep).some((layer) => layer.asset.startsWith('player_cf_shoes'))).toBe(
        false,
      );
    });
  }

  it('reports unavailable poses instead of borrowing another frame', () => {
    expect(() => renderIdle([{ asset: 'hands_cf_lantern_idle' }], 'up')).toThrow(/Missing .*idle_up/);
  });
});
