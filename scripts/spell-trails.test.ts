import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { assertSpellTrailsKept, spellTrailsBeside } from './spell-trails.js';

it('requires complete private trails before publishing and keeps their contents out of errors', async () => {
  const root = await mkdtemp(join(tmpdir(), 'trail-check-'));
  try {
    const quests = join(root, 'quests'), trails = join(root, 'spell-trails');
    await mkdir(quests);
    await mkdir(trails);
    await expect(spellTrailsBeside(quests)).rejects.toThrow('spell_trails_missing');
    const file = join(trails, '01.json');
    await writeFile(file, 'a private clue');
    await expect(spellTrailsBeside(quests)).rejects.toThrow(/^spell_trail_unreadable$/u);
    const spots = ['kindle_page_1', 'kindle_page_2_faded', 'kindle_page_3'].map((kind, i) => ({
      id: 'test_' + i, pageNumber: i + 1, item: 'item:' + kind, kind: 'world_tile', spaceId: 0, tileX: i, tileY: 1, reachTiles: 2,
    }));
    const write = (count: number) => writeFile(file, JSON.stringify({ trailId: 'spell_trail:kindle', spots: spots.slice(0, count), pageHints: [] }));
    await write(2);
    await expect(spellTrailsBeside(quests)).rejects.toThrow('spell_trail_incomplete');
    await write(3);
    const loaded = await spellTrailsBeside(quests);
    expect(loaded).toHaveLength(1);
    const row = { trailId: loaded[0]!.trailId, minSelfFound: 0, pageHintsJson: '[]', spotsJson: JSON.stringify(loaded[0]!.spots) };
    assertSpellTrailsKept(loaded, [row]);
    for (const rows of [[], [{ ...row, spotsJson: '[]' }], [{ ...row, minSelfFound: 1 }], [{ ...row, pageHintsJson: 'a private clue' }]]) {
      expect(() => assertSpellTrailsKept(loaded, rows)).toThrow(/^content_release_spell_trail_mismatch$/u);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
