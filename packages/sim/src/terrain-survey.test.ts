import { describe, expect, it } from 'vitest';
import { createEmptyMapDocument } from './terrain-lab.js';
import { migrateMapDocumentV2, type MapDocumentV3 } from './map-document-v3.js';
import type { TerrainTransition } from './terrain-elevation.js';
import { surveyMapDocument, surveyTerrain, terrainFaultIssues, terrainFaultMessage, terrainShowpieces, type TerrainFault } from './terrain-survey.js';

const BIOME: Readonly<Record<string, string>> = { '.': 'plains', '1': 'plains', '2': 'plains', '~': 'freshwater', '=': 'freshwater', 'F': 'waterfall', 'w': 'water', 's': 'beach', 'd': 'desert', 'b': 'desert_shore', 'o': 'oasis_water', 'v': 'savanna' };
/** One sign per tile: digits are the level of grass, `=` is water one level up. */
const survey = (rows: readonly string[], more: { transitions?: readonly TerrainTransition[]; fallObjectAt?: (x: number, y: number) => boolean; blockedAt?: (x: number, y: number) => boolean } = {}): TerrainFault[] => surveyTerrain({
  width: rows[0]!.length, height: rows.length, transitions: more.transitions ?? [],
  biomeAt: (x, y) => BIOME[rows[y]![x]!]!, elevationAt: (x, y) => { const sign = rows[y]?.[x] ?? '.'; return sign === '=' ? 1 : Number(sign) || 0; },
  ...(more.blockedAt === undefined ? {} : { blockedAt: more.blockedAt }),
  ...(more.fallObjectAt === undefined ? {} : { fallObjectAt: more.fallObjectAt }),
});
const short = (faults: readonly TerrainFault[]) => faults.map(({ kind, detail, tileX, tileY, tiles }) => `${kind} ${detail} ${tileX},${tileY} ${tiles.length}`);
const wall = (steps: number): readonly string[] => ['..........', '..........', ...Array.from({ length: 3 }, () => `...${String(steps).repeat(4)}...`), '..........', '..........'];
const showpieces = (rows: readonly string[]) => terrainShowpieces({ width: rows[0]!.length, height: rows.length, elevationAt: (x, y) => Number(rows[y]![x]) || 0 }).map(({ steps, tileX, tileY, tiles }) => `${steps} at ${tileX},${tileY}, ${tiles.length} tiles`);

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

  it('lets every ground meet only the grounds it has an edge for, on the flat and on a rim', () => {
    const meet = (a: string, b: string) => survey([a, a, a, b, b, b].map(sign => sign.repeat(6))).filter(({ kind }) => kind === 'ground_border_missing');
    for (const [a, b] of [['.', 'v'], ['.', 's'], ['v', 'd'], ['v', 's'], ['s', 'w'], ['.', 'd'], ['b', 'w'], ['b', 'o'], ['b', 'd'], ['b', 'v'], ['b', '.']] as const) expect(meet(a, b), `${a}${b}`).toEqual([]);
    for (const [a, b] of [['s', 'd'], ['d', 'w'], ['d', 'o'], ['.', 'o'], ['b', '~'], ['.', 'w']] as const) expect(meet(a, b), `${a}${b}`).toHaveLength(1);
    expect(meet('d', 'w')[0]).toMatchObject({ detail: 'desert_and_sea', source: 'map' });
    expect(terrainFaultMessage(meet('d', 'o')[0]!)).toBe('Bare desert has no waterline; put two tiles of desert shore between them (desert and oasis water)');
    expect(short(surveyTerrain({ width: 6, height: 4, transitions: [], biomeAt: () => 'savanna', elevationAt: (_, y) => Number(y < 2) }))).toEqual(['ground_on_cliff_rim dry_grass 0,1 6']);
  });

  it('finds coasts drawn with a ruler, and tongues of sand', () => {
    const coast = (edge: (x: number) => number) => survey(Array.from({ length: 34 }, (_, y) => Array.from({ length: 30 }, (__, x) => y < edge(x) ? 'w' : 's').join(''))).filter(({ kind }) => kind.startsWith('coast_'));
    expect(coast(() => 5).map(({ detail }) => detail)).toEqual(['straight']);
    expect(coast(x => 3 + x).map(({ detail }) => detail)).toEqual(['even steps']);
    expect(coast(x => 8 + [0, 0, 0, 1, 1, 2, 2, 2, 2, 3, 3, 3, 2, 2, 2, 1, 1, 1, 1, 0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3][x]!)).toEqual([]);
    expect(short(coast(x => x === 14 ? 5 : x < 8 ? 7 : x < 20 ? 8 : 9))).toEqual(['coast_too_thin beach 14,5 3']);
  });

  it('wants sea rocks in the sea and other rocks on land', () => {
    const at = (x: number, y: number) => y < 3 ? 'water' : 'beach', look = (rocks: { tileX: number; tileY: number; wet: boolean }[]) => short(surveyTerrain({ width: 6, height: 6, transitions: [], biomeAt: at, elevationAt: () => 0, rocks }));
    expect(look([{ tileX: 2, tileY: 1, wet: true }, { tileX: 2, tileY: 4, wet: false }])).toEqual([]);
    expect(look([{ tileX: 2, tileY: 4, wet: true }, { tileX: 4, tileY: 1, wet: false }])).toEqual(['rock_off_its_ground rock in water 4,1 1', 'rock_off_its_ground sea rock on land 2,4 1']);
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
    // Fresh water draws the grass of its banks itself.
    expect(survey(['~~~~~~~', '~~~~~~~', '.......', '~~~~~~~', '~~~~~~~']).filter(({ kind }) => kind === 'ground_too_thin')).toEqual([]);
    expect(short(survey(['~~~~~~~', '~~~~~~~', '.......', 'sssssss', 'sssssss'])).filter(line => line.startsWith('ground_too_thin'))).toEqual(['ground_too_thin grass 0,2 7']);
  });

  it('names grounds that meet without a border, and whose fault it is', () => {
    const [bank] = survey(['~~vv', '~~vv']), sand = survey(['ssdd', 'ssdd']);
    expect(bank).toMatchObject({ kind: 'ground_border_missing', detail: 'dry_grass_and_fresh_water', source: 'map' });
    expect(sand).toMatchObject([{ kind: 'ground_border_missing', detail: 'beach_and_desert', source: 'art' }]);
    expect(terrainFaultMessage(sand[0]!)).toBe('No tile joins these two grounds yet (beach and desert)');
    expect(survey(['wwss..', 'wwss..'])).toEqual([]);
  });

  it('reports stairs that stand beside the end of a cliff (BUG-150)', () => {
    const stairs = [2, 3].map((x): TerrainTransition => ({ kind: 'stairs', direction: 'up', contourLevel: 1, lowerTileX: x, lowerTileY: 2, upperTileX: x, upperTileY: 1 }));
    expect(survey(['11111111', '11111111', '........', '........'], { transitions: stairs })).toEqual([]);
    expect(short(survey(['11111111', '1111....', '........', '........'], { transitions: stairs }))).toContain('stair_off_straight_cliff ramp_beside_cliff_end 2,2 2');
  });

  it('finds things that a hill in front of them hides, and leaves those that show', () => {
    const at = (rows: readonly string[], tileX: number, tileY: number, rowsPerLevel = 1) => short(surveyTerrain({
      width: rows[0]!.length, height: rows.length, transitions: [], biomeAt: () => 'plains', elevationAt: (x, y) => Number(rows[y]![x]) || 0,
      sought: [{ tileX, tileY, what: 'chest' }], rowsPerLevel }).filter(({ kind }) => kind === 'hidden_by_hill'));
    const hill = ['......', '......', '222222', '222222', '......', '......'];
    expect(at(hill, 2, 1)).toEqual(['hidden_by_hill chest 2,1 1']);
    expect(at(hill, 2, 0)).toEqual(['hidden_by_hill chest 2,0 1']);
    expect(at(hill, 2, 2)).toEqual([]); // on the hill
    expect(at(hill, 2, 4)).toEqual([]); // before the hill
    expect(at(['......', ...hill], 2, 0)).toEqual([]); // two levels hide two rows
    expect(at(['......', ...hill], 2, 0, 2)).toEqual(['hidden_by_hill chest 2,0 1']); // four rows where a level is two rows high
    expect(at(['111111', '111111', '222222', '222222'], 2, 0)).toEqual([]); // only the height above its own ground counts
    expect(at(['111111', '111111', '222222', '222222'], 2, 1)).toEqual(['hidden_by_hill chest 2,1 1']);
    expect(at(hill, 2, 1, 0)).toEqual([]); // a cliff without height hides nothing
  });

  it('warns in the map check of a place behind a hill', () => {
    const empty = migrateMapDocumentV2(createEmptyMapDocument({ width: 12, height: 8, id: 'survey', title: 'Survey' }));
    const document = { ...empty, anchors: [{ id: 'stone', kind: 'poi' as const, tileX: 5, tileY: 2, elevation: 0 }],
      cells: Object.fromEntries([3, 4, 5].flatMap(y => [3, 4, 5, 6, 7].map(x => [`${x},${y}`, { elevation: 1 }]))) };
    expect(terrainFaultIssues(document)).toContainEqual({ severity: 'warning', code: 'terrain_hidden_by_hill_poi', tileX: 5, tileY: 2, message: '5,2: A hill in front of it covers it, only its top may show (poi)' });
    expect(terrainFaultIssues({ ...document, anchors: [{ ...document.anchors[0]!, tileY: 6 }] })).toEqual([]);
  });

  it('takes a painted forest for a wall one can see, but not forest ground without its trees', () => {
    const empty = migrateMapDocumentV2(createEmptyMapDocument({ width: 12, height: 8, id: 'survey', title: 'Survey' })), closed = { collision: 'force_block' as const, collisionReason: 'forest' };
    const tree = { ...closed, parts: [{ slot: 'forest' as const, family: 'pine' }] }, faults = (cells: MapDocumentV3['cells']) => short(surveyMapDocument({ ...empty, cells }));
    // The trunk at 4,3 takes the tile north of it as well.
    expect(faults({ '3,3': tree, '4,3': tree, '4,2': closed })).toEqual([]);
    expect(faults({ '3,3': tree, '6,3': closed })).toEqual(['unseen_wall grass 6,3 1']);
    expect(faults({ '3,3': { ...closed, parts: [{ slot: 'forest', family: 'under' }] } })).toEqual(['unseen_wall grass 3,3 1']);
    expect(faults({ '3,3': { ...tree, collisionReason: 'somebody shut it' } })).toEqual(['unseen_wall grass 3,3 1']);
  });

  it('reads a map document, and warns in the map check with the tile of the place', () => {
    const empty = migrateMapDocumentV2(createEmptyMapDocument({ width: 12, height: 8, id: 'survey', title: 'Survey' }));
    expect(surveyMapDocument(empty)).toEqual([]);
    const stream = { ...empty, cells: Object.fromEntries([3, 4, 5].map(x => [`${x},4`, { surface: 'water' as const, biome: 'freshwater' as const }])) };
    expect(terrainFaultIssues(stream)).toEqual([{ severity: 'warning', code: 'terrain_water_closed_by_banks_one_tile_wide', tileX: 3, tileY: 4,
      message: '3,4: Water less than two tiles wide shows only its banks (one tile wide), 3 tiles' }]);
  });

  // Wiki: Decisions/World-D2. One or two steps are a hill, three to five a barrier, six to eight a rare showpiece.
  it.each([1, 2, 3, 4, 5])('has nothing to say about a sheer wall of %i steps', (steps) => {
    const high = wall(steps);
    expect(survey(high)).toEqual([]); expect(showpieces(high)).toEqual([]);
  });
  it.each([6, 7, 8])('notes a sheer wall of %i steps as a showpiece, without a fault', (steps) => {
    const high = wall(steps);
    expect(survey(high)).toEqual([]);
    // Four by three tiles, of which the two in the middle have no edge.
    expect(showpieces(high)).toEqual([`${steps} at 3,2, 10 tiles`]);
  });
  it('has a fault for a wall no painter carries, and none for one with a ledge in between', () => {
    expect(short(survey(wall(9)))).toEqual(['wall_too_high 9 steps 3,2 10']); expect(showpieces(wall(9))).toEqual([]);
    const ledge = ['..........', '..........', '..........', '.44444444.', '.44999944.', '.44999944.', '.44444444.', '.44444444.', '..........', '..........'];
    expect(survey(ledge)).toEqual([]); expect(showpieces(ledge)).toEqual([]);
  });
  it('tells of a showpiece in the map check for information only', () => {
    const empty = migrateMapDocumentV2(createEmptyMapDocument({ width: 12, height: 12, id: 'survey', title: 'Survey' }));
    const mountain = { ...empty, cells: Object.fromEntries([4, 5, 6].flatMap(y => [3, 4, 5, 6].map(x => [`${x},${y}`, { elevation: 6 }]))) };
    expect(surveyMapDocument(mountain)).toEqual([]);
    expect(terrainFaultIssues(mountain)).toEqual([{ severity: 'info', code: 'terrain_showpiece', tileX: 3, tileY: 4,
      message: '3,4: Showpiece: a sheer wall of 6 steps along 10 tiles. Nothing to mend; ordinary hills take 1 to 2 steps, barriers up to 5' }]);
  });
});
