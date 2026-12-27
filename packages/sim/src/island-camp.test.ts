import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { runtimePlaceableBlocksMovement } from './crafting.js';
import { type FarmGround } from './farm-land-chunks.js';
import { CAMP_PIECES, campPieceId, pitchRefusal, treeOverPitch, PUBLIC_TOOLS, publicToolId } from './island-camp.js';
import { supplyGraph } from './living/supply.js';
import { runtimeSpacePortalPlans } from './index.js';

const registry = bootstrapContentRegistry();
const pitches = CAMP_PIECES.map(([kind], i) => ({ id: campPieceId(1n, i), kind }));
const stands = PUBLIC_TOOLS.map(([slot, , kind]) => ({ id: publicToolId(slot), kind }));

describe('working before the first deed', () => {
  it('keeps just the four all-hours tools outside and lends the others inside', () => {
    const doors = runtimeSpacePortalPlans(registry);
    for (const [, name] of PUBLIC_TOOLS) expect(doors.some(d => d.portalKind === name + '_enter'), name).toBe(true);
    expect(PUBLIC_TOOLS.filter(tool => tool[5] === 'outside').map(tool => tool[2])).toEqual(['workbench', 'bread_oven', 'anvil', 'furnace']);
    expect(stands).toHaveLength(29);
    const loans = [...pitches, ...stands];
    expect(new Set(loans.map(row => row.id)).size).toBe(loans.length);
    for (const row of loans) {
      const object = registry.objects.get(`object:${row.kind}`)!;
      expect(object?.retired ?? !object, row.kind).toBe(false);
      expect(runtimePlaceableBlocksMovement(registry, { ...row, definitionId: object.id, open: false }), row.kind).toBe(row.kind !== 'camp_bedroll');
      if (!['camp_bedroll', 'camp_tent', 'camp_stump_seat'].includes(row.kind)) expect(object.components.interactions?.some(action => action.verb === 'use'), row.kind).toBe(true);
    }
    expect(runtimePlaceableBlocksMovement(registry, { id: 10n, kind: 'chest', open: false })).toBe(true);
  });

  it('fits the tent, a working seat and three beds inside the pitch without crossing the walking lane', () => {
    expect(registry.objects.get('object:camp_stump_seat')?.components.seats).toHaveLength(1);
    const taken = new Set(['-1,2', '0,2', '1,2']);
    for (const [kind, x, y] of CAMP_PIECES) {
      const width = kind === 'workbench' ? 2 : 1;
      for (let i = 0; i < width; i++) {
        expect(Math.max(Math.abs(x + i), Math.abs(y))).toBeLessThanOrEqual(2);
        expect(taken.has([x + i, y].join(','))).toBe(false);
        taken.add([x + i, y].join(','));
      }
    }
    expect(taken.has('-1,1')).toBe(false);
    expect(taken.has('2,1')).toBe(false);
    expect(CAMP_PIECES.length).toBeLessThanOrEqual(8);
  });

  it.each([true, false])('can reach every opening pattern without a purchase or a farm, shops open: %s', open => {
    const tools = stands.filter((_, i) => open || PUBLIC_TOOLS[i]![5] === 'outside');
    const stations = new Set([...pitches, ...tools].flatMap(({ kind }) => registry.objects.get(`object:${kind}`)!.components.identity?.tags ?? []));
    const graph = supplyGraph(registry);
    const early = [...registry.recipes.values()].filter(recipe => !recipe.retired && recipe.unlockHint?.book === 'item:marlow_book');
    const firstBook = new Set<string>(early.map(recipe => recipe.id));
    const free = new Set(['starter', 'loot', 'encounter', 'fruit', 'seed-roll']);
    const goods = new Set(graph.items.filter(item => item.sources.some(source => free.has(source.kind))).map(item => item.id));
    const done = new Set<string>();
    // No shop, quest reward or later recipe book. Only wild goods, starter items, the three beds and available tools.
    for (let last = -1; last !== goods.size;) {
      last = goods.size;
      for (const method of graph.methods) {
        if (method.id.startsWith('recipe:') && !firstBook.has(method.id)) continue;
        if ((method.station && !stations.has(method.station)) || !method.inputs.every(input => goods.has(input.item))
          || (method.fuelOptions && !method.fuelOptions.some(fuel => goods.has(fuel)))) continue;
        done.add(method.id);
        for (const output of method.outputs) goods.add(output.item);
      }
    }
    expect(early.length).toBeGreaterThanOrEqual(52);
    expect(early.filter(recipe => !done.has(recipe.id)).map(recipe => recipe.id)).toEqual([]);
    if (!open) return;
    // Beyond the first book, no active recipe loses access to its station.
    for (const recipe of registry.recipes.values()) if (!recipe.retired && recipe.stationRequirement) {
      expect(stations.has(recipe.stationRequirement.objectTag), recipe.id).toBe(true);
    }
    for (const tag of ['station.press', 'station.cellar', 'station.furnace', 'station.campfire']) {
      expect(graph.methods.some(method => method.station === tag && done.has(method.id)), tag).toBe(true);
    }
  });

  it('checks all 25 tiles, including corners without a piece on them', () => {
    const plain: FarmGround = { level: () => 0, kind: () => 'meadow', tree: () => null, stairs: [], places: [] };
    const centre = { tileX: 4, tileY: 3 };
    expect(pitchRefusal(centre, plain, () => null)).toBeNull();
    for (const road of ['dirt_terrace', 'paving', 'path:green.trodden']) {
      expect(pitchRefusal(centre, { ...plain, kind: (x, y) => x === 6 && y === 5 ? road : 'meadow' }, () => null)).toBe('camp_road');
    }
    expect(treeOverPitch(centre, 6, 5)).toBe(true);
    expect(treeOverPitch(centre, 6, 6)).toBe(true); // right in front of the third vegetable bed
    // A crown may lean over the camp from further away (BUG-297).
    for (const y of [7, 8, 9, 10]) expect(treeOverPitch(centre, 4, y), String(y)).toBe(false);
    expect(pitchRefusal(centre, { ...plain, cover: [{ tileX: 6, tileY: 6 }] }, () => null)).toBe('camp_cover');
    expect(pitchRefusal(centre, { ...plain, tree: (x,y) => x === 6 && y === 6 ? 'tree_spruce' : null }, () => null)).toBe('camp_tree');
    expect(pitchRefusal(centre, { ...plain, tree: (x,y) => x === 6 && y === 7 ? 'tree_spruce' : null }, () => null)).toBeNull();
    // Behind the tent it hides nothing.
    for (const x of [2, 4, 6]) expect(pitchRefusal(centre, { ...plain, tree: (tx, ty) => tx === x && ty === 1 ? 'tree_oak' : null }, () => null), String(x)).toBeNull();
    // A small bush is in the way where the bench would stand, not on a tile that stays empty.
    expect(pitchRefusal(centre, { ...plain, cover: [{ tileX: 2, tileY: 3, low: true }] }, () => null)).toBe('camp_cover');
    expect(pitchRefusal(centre, { ...plain, cover: [{ tileX: 2, tileY: 1, low: true }, { tileX: 6, tileY: 6, low: true }] }, () => null)).toBeNull();
    for (let i = 2; i <= 6; i++) for (let j = 1; j <= 5; j++) {
      const there = (x: number, y: number) => x === i && y === j;
      expect(pitchRefusal(centre, plain, (x,y) => there(x,y) ? 'camp_occupied' : null)).toBe('camp_occupied');
      expect(pitchRefusal(centre, { ...plain, kind: (x, y) => there(x, y) ? 'paving' : 'meadow' }, () => null)).not.toBeNull();
      expect(pitchRefusal(centre, { ...plain, places: [{ tileX: i, tileY: j }] }, () => null)).not.toBeNull();
    }
  });
});
