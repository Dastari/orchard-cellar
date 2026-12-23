import { describe, expect, it } from 'vitest';
import { createEmptyMapDocument } from './terrain-lab.js';
import { migrateMapDocumentV2 } from './map-document-v3.js';
import type { TerrainTransition } from './terrain-elevation.js';
import { surveyMapDocument, surveyTerrain, terrainFaultIssues, terrainFaultMessage, type TerrainFault } from './terrain-survey.js';

const BIOME: Readonly<Record<string, string>> = { '.': 'plains', '1': 'plains', '2': 'plains', '~': 'freshwater', '=': 'freshwater', 'F': 'waterfall', 'w': 'water', 's': 'beach', 'd': 'desert', 'v': 'savanna' };
/** One sign per tile: digits are the level of grass, `=` is water one level up. */
const survey = (rows: readonly string[], more: { transitions?: readonly TerrainTransition[]; fallObjectAt?: (x: number, y: number) => boolean; blockedAt?: (x: number, y: number) => boolean } = {}): TerrainFault[] => surveyTerrain({
  width: rows[0]!.length, height: rows.length, transitions: more.transitions ?? [],
  biomeAt: (x, y) => BIOME[rows[y]![x]!]!, elevationAt: (x, y) => { const sign = rows[y]?.[x] ?? '.'; return sign === '=' ? 1 : Number(sign) || 0; },
  ...(more.blockedAt === undefined ? {} : { blockedAt: more.blockedAt }),
  ...(more.fallObjectAt === undefined ? {} : { fallObjectAt: more.fallObjectAt }),
});
const short = (faults: readonly TerrainFault[]) => faults.map(({ kind, detail, tileX, tileY, tiles }) => `${kind} ${detail} ${tileX},${tileY} ${tiles.length}`);

describe('terrain survey', () => {
  it('leaves a river alone that keeps two tiles of overlap, straight and at both slants', () => {
    expect(survey(['...~~~....', '...~~~....', '....~~~...', '.....~~~..', '.....~~~..', '....~~~...', '...~~~....', '..~~~.....'])).not.toHaveLength(0);
    expect(survey(['...~~~~...', '...~~~~...', '....~~~~..', '.....~~~~.', '.....~~~~.', '....~~~~..', '...~~~~...', '..~~~~....'])).toEqual([]);
    expect(survey(['..........', '..~~......', '..~~......', '..~~~~....', '..~~~~....', '..........'])).toEqual([]);
  });

  it('finds the diagonal river that its banks cut into squares (BUG-151)', () => {
    expect(short(survey(['..........', '.~~~......', '.~~~......', '...~~~....', '...~~~....', '..........']))).toEqual(['water_pinched one tile overlaps 3,2 1']);
    expect(short(survey(['..........', '.~~~......', '.~~~......', '....~~~...', '....~~~...', '..........']))).toEqual([]);
    expect(short(survey(['.....', '.~~~.', '.....']))).toEqual(['water_closed_by_banks one tile wide 1,1 3']);
  });

  it('finds open ground that is closed without a sign, and leaves water and cliffs alone', () => {
    const blockedAt = (x: number) => x === 2;
    expect(short(survey(['dddd', 'dddd', 'dddd'], { blockedAt }))).toEqual(['unseen_wall desert 2,0 3']);
    expect(survey(['wwww', 'wwww', 'wwww'], { blockedAt })).toEqual([]);
    expect(survey(['1111', '1111', '....', '....'], { blockedAt: (x, y) => y === 1 || y === 2 })).toEqual([]);
  });

  it('wants a drop under a waterfall, and its river above and below (BUG-152)', () => {
    const flat = ['.......', '..~~~..', '..~~~..', '..FFF..', '..FFF..', '..~~~..', '..~~~..', '.......'];
    expect(short(survey(flat))).toEqual(['fall_without_cliff flat ground 2,3 6']);
    const cliff = ['1111111', '11===11', '11===11', '..FFF..', '..FFF..', '..~~~..', '..~~~..', '.......'];
    expect(survey(cliff)).toEqual([]);
    expect(short(survey(cliff.map((row, y) => y === 4 ? '..FFF~~' : y === 5 ? '..~~~~~' : row)))).toEqual(['fall_off_river water beside the rocks 2,3 6']);
    expect(short(survey(cliff.map((row, y) => y === 1 || y === 2 ? '1====11' : row)))).toEqual(['fall_off_river narrower than its river 2,3 6']);
    expect(short(survey(cliff.map((row, y) => y >= 5 ? '.......' : row)))).toEqual(['fall_off_river does not meet the water 2,3 6']);
  });

  it('lets a waterfall that stands as an object carry water over a drop', () => {
    const rows = ['1111111', '11===11', '11===11', '..~~~..', '..~~~..', '.......'];
    expect(short(survey(rows))).toEqual(['water_drop_without_fall level_1_to_0 2,2 3']);
    expect(survey(rows, { fallObjectAt: (x, y) => y === 2 && x >= 2 && x <= 4 })).toEqual([]);
  });

  it('finds ledges, gaps and patches of ground that are one tile wide', () => {
    expect(short(survey(['......', '.1111.', '.1111.', '.1....', '......', '......']))).toEqual(['cliff_too_thin ledge_of_level_1 1,3 1']);
    expect(short(survey(['11.111', '11.111', '11.111', '......', '......']))).toEqual(['cliff_too_thin gap_in_level_1 2,0 3']);
    expect(short(survey(['ssssss', 'ssssss', '..s...', '......', '......']))).toEqual(['ground_too_thin beach 2,2 1']);
  });

  it('names grounds that meet without a border, and whose fault it is', () => {
    const [bank] = survey(['~~vv', '~~vv']), sand = survey(['ssdd', 'ssdd']);
    expect(bank).toMatchObject({ kind: 'ground_border_missing', detail: 'dry_grass_and_fresh_water', source: 'map' });
    expect(sand).toMatchObject([{ kind: 'ground_border_missing', detail: 'beach_and_desert', source: 'art' }]);
    expect(terrainFaultMessage(sand[0]!)).toBe('No tile joins these two sands (beach and desert)');
    expect(survey(['wwss..', 'wwss..'])).toEqual([]);
  });

  it('reports stairs that stand beside the end of a cliff (BUG-150)', () => {
    const stairs = [2, 3].map((x): TerrainTransition => ({ kind: 'stairs', direction: 'up', contourLevel: 1, lowerTileX: x, lowerTileY: 2, upperTileX: x, upperTileY: 1 }));
    expect(survey(['11111111', '11111111', '........', '........'], { transitions: stairs })).toEqual([]);
    expect(short(survey(['11111111', '1111....', '........', '........'], { transitions: stairs }))).toContain('stair_off_straight_cliff ramp_beside_cliff_end 2,2 2');
  });

  it('reads a map document, and warns in the map check with the tile of the place', () => {
    const empty = migrateMapDocumentV2(createEmptyMapDocument({ width: 12, height: 8, id: 'survey', title: 'Survey' }));
    expect(surveyMapDocument(empty)).toEqual([]);
    const stream = { ...empty, cells: Object.fromEntries([3, 4, 5].map(x => [`${x},4`, { surface: 'water' as const, biome: 'freshwater' as const }])) };
    expect(terrainFaultIssues(stream)).toEqual([{ severity: 'warning', code: 'terrain_water_closed_by_banks_one_tile_wide', tileX: 3, tileY: 4,
      message: '3,4: Water less than two tiles wide shows only its banks (one tile wide), 3 tiles' }]);
  });
});
