import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './bootstrap-registry.js';
import { HEARTH_FURNITURE_SHAPES } from '../hearth-furniture-state.js';
import { runtimeHomesteadBuildDefinition } from '../homestead-build.js';

/** Nobody could make these out on the dark slots of the belt, so they have a slot picture of their own. */
const OWN_SLOT_PICTURE = new Set(['furniture_tower_raven', 'furniture_tower_chains', 'furniture_tower_wall_roots']);

/** Sets with pictures of their own; their plans come in books, only the lamps of the Delve need none. */
const OF_A_SET = /^furniture_(?:tower|old_house|camp|farm|shore|delve|sunken_court|wood_lodge|old_drains|inn|smithy|store|joiner|loom|yard|trophy|bakery|school|home|cottage|square|river|ropewalk|tide)_/u;
/** A tent, a farmhouse and a hut on the shore. */
const SMALL_HOME = /^furniture_(?:camp|farm|shore)_/u;
/** The inn, and the houses where the people of the village work. */
const WORKPLACE = /^furniture_(?:inn|smithy|store|joiner|loom|yard)_/u;

/** Finished goods of the trades, made at a bench. */
const TRADE_GOODS = ['banner', 'coat_hook', 'curtains', 'cushion', 'fine_casket', 'fine_cushion', 'fine_lantern_bracket', 'masters_cabinet', 'masters_egg', 'masters_rose', 'masters_tapestry', 'turned_bowl'];

describe('base furniture catalogue contracts', () => {
  it('contains 101 base pieces, 75 from the mage tower, 100 from the old house, 34 from the small homes, four lamps of the Delve, 12 goods of the trades, 18 from the sunken court, 30 from the wood lodge, 6 from the old drains, 50 from the inn and the houses where people work, 10 from the bakery, 15 from the school, 13 beds for families, 11 from the cottages by the river, 9 from the house on the square, 10 from the house by the river, 11 from the rope walk, 9 from the Tide House, a trophy for each great foe, the weather glass and one earned keepsake, retaining storage and source-backed cooking states', () => {
    const registry = bootstrapContentRegistry();
    const ids = Object.keys(HEARTH_FURNITURE_SHAPES);
    expect(ids.filter(id => id.startsWith('furniture_tower_'))).toHaveLength(75);
    expect(ids.filter(id => id.startsWith('furniture_old_house_'))).toHaveLength(100);
    expect(ids.filter(id => SMALL_HOME.test(id))).toHaveLength(34);
    expect(ids.filter(id => id.startsWith('furniture_sunken_court_'))).toHaveLength(18);
    expect(ids.filter(id => id.startsWith('furniture_wood_lodge_'))).toHaveLength(30);
    expect(ids.filter(id => id.startsWith('furniture_old_drains_'))).toHaveLength(6);
    expect(ids.filter(id => WORKPLACE.test(id))).toHaveLength(50);
    expect(['bakery', 'school', 'home', 'cottage', 'square', 'river', 'ropewalk', 'tide'].map(set => ids.filter(id => id.startsWith(`furniture_${set}_`)).length)).toEqual([10, 15, 13, 11, 9, 10, 11, 9]);
    expect(ids.filter(id => id.startsWith('furniture_trophy_'))).toHaveLength(6);
    expect(ids.filter(id => id.startsWith('furniture_delve_'))).toHaveLength(4);
    expect(ids.filter(id => id.startsWith('furniture_') && !OF_A_SET.test(id))).toHaveLength(101);
    expect(ids.filter(id => !id.startsWith('furniture_'))).toEqual([...TRADE_GOODS, 'delver_memorial_planter', 'weather_glass'].sort());
    expect(ids).toHaveLength(526);
    for (const suffix of ['rustic_chest', 'rustic_bookshelf', 'rustic_cupboard', 'townhouse_wardrobe', 'townhouse_bookcase', 'townhouse_cabinet']) {
      expect(registry.objects.get(`object:furniture_${suffix}`)?.components.container).toMatchObject({ slotCount: 16, access: 'private' });
    }
    const range = registry.objects.get('object:furniture_rustic_cooking_range')!;
    expect(range.components.sprite?.animationByState).toEqual({ default: 'off', lit: 'burn' });
    expect(range.components.processor).toMatchObject({ processTag: 'station.campfire', autoStart: true });
    expect(range.components.frame?.ref).toBe('frame:cooking');
    expect(range.components.light).toMatchObject({ offsetY: -6, radiusTiles: 3, when: { state: 'lit', equals: true } });
  });
  it('binds every reviewed shape to nondurable native art and residence-only placement', () => {
    const registry = bootstrapContentRegistry();
    for (const shape of Object.values(HEARTH_FURNITURE_SHAPES)) {
      const item = registry.items.get(`item:${shape.id}`)!;
      const object = registry.objects.get(`object:${shape.id}`)!;
      expect(item).toBeDefined(); expect(object).toBeDefined();
      expect(item.durability).toBeUndefined();
      const earnedKeepsake = shape.id === 'delver_memorial_planter', tradeGood = TRADE_GOODS.includes(shape.id);
      expect(object.components.sprite?.asset).toBe(tradeGood ? `prop_trade_${shape.id}` : earnedKeepsake || shape.id === 'weather_glass' ? `prop_${shape.id}` : OF_A_SET.test(shape.id) ? shape.id.replace('furniture_', SMALL_HOME.test(shape.id) ? 'prop_home_' : 'prop_') : `prop_cf_${shape.id}`);
      expect(item.icon.asset).toBe(tradeGood ? `item_${shape.id}` : shape.id === 'weather_glass' ? 'icon_craft_weather_glass' : OWN_SLOT_PICTURE.has(shape.id) ? shape.id.replace('furniture_', 'icon_') : object.components.sprite?.asset);
      expect(object.components.placement).toMatchObject({ item: item.id, spaces: ['residence'], requiresRole: 'builder', facing: false });
      expect(object.components.placement?.footprint).toEqual(Array.from({ length: shape.height }, () => Array(shape.width).fill(15)));
      expect(object.components.collision?.blocksMovement).toBe(shape.base !== undefined);
      expect(object.components.collision?.when).toBeUndefined();
      expect(runtimeHomesteadBuildDefinition(registry, { kind: shape.id, definitionId: object.id })).toBeNull();
      if (earnedKeepsake) expect(item.economy).toEqual({ buy: null, sell: 0 });
      // The furniture of the mage tower, of the old house and of the small homes, and the weather glass, are not in the shop, only its plans are. Goods of the trades are only made.
      else if (tradeGood || OF_A_SET.test(shape.id) || shape.id === 'weather_glass') expect(item.economy.buy).toBeNull();
      else expect(item.economy.sell).toBeLessThan(item.economy.buy!);
    }
  });
  it('lets a player turn every piece of the old house pale with amethyst dust, and dark again with topaz', () => {
    const registry = bootstrapContentRegistry(), style = (dust: string) => registry.items.get(`item:${dust}_dust`)!.onUse.flatMap(({ effects }) => effects.flatMap(effect => 'setState' in effect ? [effect.setState.style] : []));
    expect([style('amethyst'), style('topaz')]).toEqual([['country'], ['tower']]);
    for (const id of Object.keys(HEARTH_FURNITURE_SHAPES)) {
      const { style: state } = registry.objects.get(`object:${id}`)!.components.states ?? {};
      if (id.startsWith('furniture_old_house_')) expect(state, id).toEqual({ type: 'enum', default: id.endsWith('_pale') ? 'country' : 'tower', values: ['tower', 'country'] });
      else expect(state?.type === 'enum' && state.values.includes('country'), id).toBe(false);
    }
  });
  it('uses independent storage and a steady switchable light without combat power', () => {
    const registry = bootstrapContentRegistry();
    const chest = registry.objects.get('object:furniture_rustic_chest')!;
    expect(chest.components.container).toMatchObject({ slotCount: 16, access: 'private' });
    expect(chest.components.identity?.tags).not.toContain('damageable');
    expect(chest.components.frame?.ref).toBe('frame:chest');
    const lamp = registry.objects.get('object:furniture_townhouse_table_lamp')!;
    expect(lamp.components.light).toMatchObject({ profile: 'steady', when: { state: 'lit', equals: true } });
    expect(lamp.components.interactions?.[0]?.effects).toEqual([{ toggleState: 'lit' }]);
    for (const shape of Object.values(HEARTH_FURNITURE_SHAPES)) {
      const item = registry.items.get(`item:${shape.id}`)!;
      expect(item.combat).toBeUndefined(); expect(item.modifiers).toBeUndefined();
    }
  });
  it('hangs every small wall piece above the skirting, in a player\'s home as in the village', () => {
    const low = Object.values(HEARTH_FURNITURE_SHAPES).filter(shape => shape.layer === 'wall' && shape.height === 1 && shape.wallLiftPixels === undefined);
    // Only curtains reach down to the floor.
    expect(low.map(shape => shape.id).filter(id => !id.includes('curtains'))).toEqual([]);
    expect(HEARTH_FURNITURE_SHAPES.furniture_rustic_round_clock).toMatchObject({ layer: 'wall', wallLiftPixels: 24 });
  });
});
