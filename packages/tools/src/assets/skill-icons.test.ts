import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { bootstrapContentRegistry, SKILL_NODE_DEFINITIONS } from '@orchard/sim';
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
/** The skills of the roads of magic that came with the spellbook. */
const roadIds = SKILL_NODE_DEFINITIONS.filter(({ id, track }) => track === 'magic' && !magicIds.includes(id)).map(({ id }) => id);
/** A spell that comes with another one's skill has its own picture too. */
const spellIds = ['magic_ways_recall'];
/** Spells out of books and scrolls belong to no skill. Their pictures were drawn finer, and the 16 pixels come from that drawing. */
const drawnSpellIds = [...bootstrapContentRegistry().spells.values()].map(({ icon }) => icon)
  .filter((icon) => !spellIds.includes(icon) && !SKILL_NODE_DEFINITIONS.some(({ iconAsset }) => iconAsset === `icon_skill_${icon}`));
/** Skills whose icon was drawn for the game like those of the new spells. */
const drawnSkillIds = ['weapon_arts'];
const workIds = SKILL_NODE_DEFINITIONS.filter(({ id }) => /^(?:industry_root|ind_|sail_)/u.test(id)).map(({ id }) => id);
const paceIds = ['hunters_stride', 'soft_step', 'horsemanship'];
const tradeIds = SKILL_NODE_DEFINITIONS.filter(({ specialization }) => ['leather', 'tailoring', 'jewels', 'woodwork', 'smithing'].includes(specialization ?? '')).map(({ id }) => id);
const originalIds = [...magicIds, ...roadIds, ...spellIds, ...workIds, ...paceIds, ...tradeIds];
const derivedSources: Readonly<Record<string, string>> = {
  fishing_endurance: 'item_cf_fishing_rod',
};

describe('skill icon coverage', () => {
  it.each([
    ['magic', 'art/custom/magic-skills.png', magicIds, 13],
    ['roads of magic', 'art/custom/magic-road-skills.png', [...roadIds, ...spellIds], roadIds.length + spellIds.length],
    ['Industry and Sailing', 'art/custom/industry-sailing-skills.png', workIds, 31],
    ['speed', 'art/custom/travel-skills.png', paceIds, 3],
    ['trades', 'art/custom/trades-skills.png', tradeIds, tradeIds.length],
  ] as const)('keeps every icon distinct and its exact pixels from the original %s sheet', async (_name, sheet, ids, count) => {
    const image = decodePng(await readFile(path.join(workspace, sheet)));
    const pictures = new Set<string>();
    for (const id of ids) {
      const name = `icon_skill_${id}`;
      const source = JSON.parse(await readFile(path.join(skillIconRoot, `${name}.sprite.json`), 'utf8')) as AssetSource;
      expect(source.name).toBe(name);
      expect(source.sourcePath).toBe(sheet);
      const [left, top] = source.sourceRegion!;
      const rows = source.frames['base']![0]!;
      const pixels = rows.flatMap((row) => [...row].flatMap((key) =>
        key === '.' ? [0, 0, 0, 0] : hexToRgba(source.sourcePalette![key]!)));
      const original = Array.from({ length: 16 }, (_, y) => {
        const start = ((top + y) * image.width + left) * 4;
        return [...image.rgba.slice(start, start + 64)];
      }).flat();
      expect(pixels, name).toEqual(original);
      // The magic icons differ by outline alone; the painted ones fill their square and differ by picture.
      pictures.add(ids === magicIds ? rows.join('').replace(/[^.]/g, '#') : pixels.join());
      const node = SKILL_NODE_DEFINITIONS.find((candidate) => candidate.id === id);
      if (!spellIds.includes(id)) expect(node?.iconAsset).toBe(name);
    }
    expect([ids.length, pictures.size]).toEqual([count, count]);
  });

  it('provides one approved icon with explicit source provenance for every skill-tree node', async () => {
    const expectedNames = new Set([...SKILL_NODE_DEFINITIONS.map((node) => node.iconAsset), ...[...spellIds, ...drawnSpellIds].map((id) => `icon_skill_${id}`)]);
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
      if (drawnSpellIds.includes(nodeId) || drawnSkillIds.includes(nodeId)) {
        expect(source.sourcePath).toBe(`packages/assets/detail/icons/${source.name}.hd2.png`);
        await expect(readFile(path.join(workspace, source.sourcePath!))).resolves.toBeDefined();
        expect(source.tags).toEqual(expect.arrayContaining(['ui.icon', 'ui.skill', 'source.orchard_original']));
        expect(source.approved).toBe(true);
        return;
      }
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
        originalIds.includes(nodeId) ? 'source.orchard_original' : derivedSource === undefined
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
