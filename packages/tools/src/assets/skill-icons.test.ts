import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { SKILL_NODE_DEFINITIONS } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { decodePng, hexToRgba } from './png.js';
import type { AssetSource } from './types.js';

const workspace = path.resolve(import.meta.dirname, '../../../..');
const skillIconRoot = path.join(workspace, 'packages/assets/ui');
const magicIds = [
  'magic_root',
  ...['fire', 'rain', 'wisp'].flatMap((spell) =>
    ['mastery', 'refund', 'tempo', 'recovery'].map((effect) => `magic_${spell}_${effect}`)),
];
const derivedSources: Readonly<Record<string, string>> = {
  fishing_endurance: 'item_cf_fishing_rod',
};

describe('skill icon coverage', () => {
  it('preserves 13 distinct native silhouettes and exact pixels from the original magic sheet', async () => {
    const sheet = 'art/custom/magic-skills.png';
    const image = decodePng(await readFile(path.join(workspace, sheet)));
    const silhouettes = new Set<string>();
    for (const id of magicIds) {
      const name = `icon_skill_${id}`;
      const source = JSON.parse(await readFile(path.join(skillIconRoot, `${name}.sprite.json`), 'utf8')) as AssetSource;
      expect(source.name).toBe(name);
      expect(source.sourcePath).toBe(sheet);
      const [left, top] = source.sourceRegion!;
      const rows = source.frames['base']![0]!;
      silhouettes.add(rows.join('').replace(/[^.]/g, '#'));
      const pixels = rows.flatMap((row) => [...row].flatMap((key) =>
        key === '.' ? [0, 0, 0, 0] : hexToRgba(source.sourcePalette![key]!)));
      const original = Array.from({ length: 16 }, (_, y) => {
        const start = ((top + y) * image.width + left) * 4;
        return [...image.rgba.slice(start, start + 64)];
      }).flat();
      expect(pixels, name).toEqual(original);
      const node = SKILL_NODE_DEFINITIONS.find((candidate) => candidate.id === id);
      if (node) expect(node.iconAsset).toBe(name);
    }
    expect(silhouettes.size).toBe(13);
  });

  it('provides one approved icon with explicit source provenance for every skill-tree node', async () => {
    const expectedNames = new Set(SKILL_NODE_DEFINITIONS.map((node) => node.iconAsset));
    // The art ships separately. Enforce the actual bindings when the tree lands.
    if (!SKILL_NODE_DEFINITIONS.some((node) => node.id.startsWith('magic_'))) {
      for (const id of magicIds) expectedNames.add(`icon_skill_${id}`);
    }
    const iconFiles = (await readdir(skillIconRoot))
      .filter((name) => /^icon_skill_.+\.sprite\.json$/.test(name))
      .sort();

    expect(iconFiles).toEqual([...expectedNames].sort().map((name) => `${name}.sprite.json`));

    await Promise.all(iconFiles.map(async (fileName) => {
      const source = JSON.parse(
        await readFile(path.join(skillIconRoot, fileName), 'utf8'),
      ) as AssetSource;
      const nodeId = source.name.replace(/^icon_skill_/, '');
      expect(source.size).toEqual([16, 16]);
      const derivedSource = derivedSources[nodeId];
      if (derivedSource === undefined) expect(source.sourceRegion?.slice(2)).toEqual([16, 16]);
      else {
        const original = JSON.parse(await readFile(
          path.join(workspace, 'packages/assets/props', `${derivedSource}.sprite.json`), 'utf8',
        )) as AssetSource;
        expect(original.approved).toBe(true);
        expect(source.sourcePath).toBe(original.sourcePath);
      }
      expect(source.tags).toEqual(expect.arrayContaining([
        'ui.icon',
        'ui.skill',
        `skill.${nodeId}`,
        magicIds.includes(nodeId) ? 'source.orchard_original' : derivedSource === undefined
          ? source.sourcePath?.includes('/kenmi/') ? 'source.kenmi' : 'source.clockwork_raven'
          : `source.asset.${derivedSource}`,
      ]));
      if (nodeId === 'farmcraft') {
        expect(source.sourcePath).toBe('references/art/kenmi/cute-fantasy/icons/Cute_Fantasy_Icons_Tools/16x16/Tools_all_16x16.png');
        expect(source.sourceRegion).toEqual([0, 80, 16, 16]);
      }
      expect(source.approved).toBe(true);
    }));
  });
});
