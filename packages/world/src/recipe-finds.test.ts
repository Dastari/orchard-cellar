import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, drawingPlaces, recipeWayHints, recipeWays, type ContentRegistry } from '@orchard/sim';
import { catchUpPatterns, defeatedPattern, firstFind, rollSheet, sheetFor } from './recipe-finds.js';
import type { WorldReducerContext } from './index.js';

const registry = bootstrapContentRegistry();
const person = (name: string) => ({ toHexString: () => name }) as WorldReducerContext['sender'];
const maker = person('maker'), other = person('other');

function world() {
  const rows = new Map<string, { id: string; recipeId?: string }>();
  const table = {
    id: { find: (id: string) => rows.get(id) ?? null },
    insert: (row: { id: string }) => { expect(rows.has(row.id)).toBe(false); rows.set(row.id, row); },
    by_identity: { filter: () => [...rows.values()].filter(row => row.recipeId !== undefined) },
  };
  const made: string[] = [];
  let trial = false;
  const ctx = { db: {
    player_known_recipe: table, player_quest_flag: table, chance_key: { id: { find: () => ({ a: 5, b: 6, c: 7, d: 8 }) } },
    scene_trial: { identity: { find: () => trial ? {} : null } },
    player_industry: { identity: { find: () => ({ machineKinds: made }) } },
    player_skill_node: { by_identity: { filter: () => [{ nodeId: 'greenhouse_charter', rank: 1 }] } },
    player_quest: { by_identity: { filter: () => [{ questId: 'fisherman_first_catch', state: 'turned_in' }, { questId: 'a_pair_of_boots', state: 'complete' }] } },
  } } as unknown as WorldReducerContext;
  return { ctx, rows, made, setTrial: (active: boolean) => { trial = active; } };
}

describe('a personal find', () => {
  it('stays found after a sale, and is still there for somebody else', () => {
    const { ctx } = world();
    const id = 'scaled_whip';
    expect(sheetFor(registry, id)).toEqual({ itemKind: 'drawing_epic', quantity: 1, label: 'recipe:scaled_whip' });
    expect(firstFind(ctx.db, maker, id)).toBe(true);
    expect(firstFind(ctx.db, maker, id)).toBe(false);
    expect(firstFind(ctx.db, other, id)).toBe(true);
  });
  it('keeps the old bench for a maker, never opens it on a second sign-in and respects quest hand-in', () => {
    const { ctx, rows, made } = world();
    const join = () => catchUpPatterns(ctx.db, registry, maker, 100n);
    made.push('made:arming_sword');
    expect(join()).toBeGreaterThan(4);
    expect(rows.has('maker:cinder_hammer')).toBe(true);
    expect(rows.has('maker:greenhouse')).toBe(true);
    expect(rows.has('maker:campfire')).toBe(true);
    expect(rows.has('maker:curled_boots')).toBe(false);
    made.push('made:gold_goblet');
    expect(join()).toBe(0);
    expect(rows.has('maker:gold_goblet')).toBe(false);
  });
  it('teaches a trophy only for a real victory in an open land, once', () => {
    const { ctx, setTrial } = world();
    const north = { ...registry.spaces.get('space:island')!, id: 'space:northern_lands', spaceId: 444 } as const;
    const camp = { ...registry.encounters.get('encounter:road_camp')!, runtimeId: 'stag', spaceId: 444, members: [{ enemy: 'enemy:rime_stag', tileX: 1, tileY: 1 }] } as const;
    const lake = { ...registry.places.get('place:moss_stone')!, id: 'place:wood_needle_lake', name: 'Needle Lake', space: north.id } as const;
    const open = { ...registry, spaces: new Map([...registry.spaces, [north.id, north]]),
      encounters: new Map([...registry.encounters, ['encounter:stag', camp]]), places: new Map([...registry.places, [lake.id, lake]]) } satisfies ContentRegistry;
    const win = (pack: ContentRegistry = open) => defeatedPattern(ctx, pack, maker, 'rime_stag', 5n, 8n, 'stag');
    expect(win(registry)).toBeUndefined();
    expect(recipeWayHints(registry, 'star_robe')).toEqual([]);
    const shut = { ...open, spaces: registry.spaces };
    expect(recipeWayHints(shut, 'star_robe')).toEqual([]);
    expect(recipeWayHints(shut, 'furniture_trophy_antlers')).toEqual([]);
    expect(win(shut)).toBeUndefined();
    expect(drawingPlaces(open).some(place => place.recipe === 'star_robe')).toBe(true);
    expect(recipeWayHints(open, 'star_robe')).toEqual(['Look near Needle Lake at night.']);
    expect(recipeWays(open).get('recipe:furniture_trophy_antlers')).toEqual(['trophy']);
    setTrial(true); expect(win()).toBeUndefined();
    setTrial(false); expect(win()).toEqual({ learned: 1 }); expect(win()).toEqual({ learned: 0 });
  });
  it('rolls one labelled sheet in a Delve and prefers an unknown pattern', () => {
    const { ctx, rows } = world();
    const entries = registry.loots.get('loot:drawing_delve_cave')!.groups[0]!.entries;
    for (const { id } of entries.slice(1)) rows.set(id, { id, recipeId: id });
    const sheets = Array.from({ length: 1000 }, (_, roll) => rollSheet(ctx, registry, maker, 'delve_cave', [roll])).filter(sheet => sheet !== undefined);
    expect(sheets.length).toBeGreaterThan(25);
    expect(sheets.length).toBeLessThan(80);
    expect(new Set(sheets.map(sheet => sheet.label))).toEqual(new Set(['recipe:' + entries[0]!.id]));
  });
});
