import {
  PLAYER_HITBOX_FOOT_OFFSET,
  PLAYER_HITBOX_TOP,
  TILE_SIZE_FIXED,
  ITEM_PICKUP_REACH_FIXED,
  bootstrapContentRegistry,
  buildContentRegistry,
  resourceToolReachFixed,
  resourceToolForwardOffsetFixed,
  survivalResourceObstacle,
} from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import {
  facedGatherableResource,
  facedResource,
  facedInteractionTile,
  interactionTileAtProjectedWorldPoint,
  interactionTileAtWorldPoint,
  interactionTileInReach,
  nearbyWorldItem,
  equippedItemTracksCursor,
  equippedItemFacing,
  hotbarItemLabel,
  hotbarItemName,
  hotbarLayout,
  hotbarSlotAtPoint,
  hotbarSlotForCode,
  formatDayTime,
  weatherControlAtPoint,
  weatherPanelLayout,
  weatherTimeFractionAtPoint,
  worldPlacementTileIsBlocked,
} from './survival-ui.js';
import { cellFlags } from '@orchard/sim/cell-flags';

const tree = { id: 2n, kind: 'tree', tileX: 12, tileY: 10, depleted: false };

describe('survival controls', () => {
  it('targets the adjacent farm tile in all eight facing directions', () => {
    const x = 10 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    const y = 20 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    expect(facedInteractionTile(x, y, 'up')).toEqual({ tileX: 10, tileY: 19 });
    expect(facedInteractionTile(x, y, 'downRight')).toEqual({ tileX: 11, tileY: 21 });
    expect(facedInteractionTile(x, y, 'left')).toEqual({ tileX: 9, tileY: 20 });
  });

  it('maps a world pointer to any shared tile target up to three tiles away', () => {
    const playerX = 10 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    const playerY = 10 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    expect(interactionTileAtWorldPoint(playerX, playerY, 11 * 16 + 4, 10 * 16 + 12, 192))
      .toEqual({ tileX: 11, tileY: 10 });
    expect(interactionTileAtWorldPoint(playerX, playerY, 13 * 16, 10 * 16, 192))
      .toEqual({ tileX: 13, tileY: 10 });
    expect(interactionTileAtWorldPoint(playerX, playerY, 14 * 16, 10 * 16, 192)).toBeNull();
    expect(interactionTileAtWorldPoint(playerX, playerY, -1, 10 * 16, 192)).toBeNull();
    expect(interactionTileInReach(playerX, playerY, { tileX: 11, tileY: 11 })).toBe(true);
  });

  it('unprojects an elevated pointer before resolving the authoritative tile', () => {
    const playerX = 10 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    const playerY = 10 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    const twoElevationRows = 2 * 16;
    expect(interactionTileAtProjectedWorldPoint(
      playerX,
      playerY,
      11 * 16 + 4,
      10 * 16 + 12 - twoElevationRows,
      twoElevationRows,
      192,
    )).toEqual({ tileX: 11, tileY: 10 });
  });

  it('marks placement over terrain, obstacles, and player hitboxes as blocked', () => {
    const collision = {
      width: 20,
      height: 20,
      blocked: cellFlags(Array.from({ length: 400 }, (_, index) => index === 10 * 20 + 12)),
      obstacles: [{
        left: 11 * TILE_SIZE_FIXED,
        top: 10 * TILE_SIZE_FIXED,
        right: 12 * TILE_SIZE_FIXED - 1,
        bottom: 11 * TILE_SIZE_FIXED - 1,
      }],
    };
    const player = { x: 10 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2, y: 10 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 };
    expect(worldPlacementTileIsBlocked(collision, { tileX: 10, tileY: 10 }, [player])).toBe(true);
    expect(worldPlacementTileIsBlocked(collision, { tileX: 11, tileY: 10 }, [])).toBe(true);
    expect(worldPlacementTileIsBlocked(collision, { tileX: 12, tileY: 10 }, [])).toBe(true);
    expect(worldPlacementTileIsBlocked(collision, { tileX: 13, tileY: 10 }, [])).toBe(false);
  });

  it('targets only a live resource in reach and in front of the player', () => {
    const x = 10 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    const y = 10 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    expect(facedResource(x, y, 'right', [tree])).toEqual(tree);
    expect(facedResource(x, y, 'left', [tree])).toBeNull();
    expect(facedResource(x, y, 'right', [{ ...tree, tileX: 13 }])).toBeNull();
    expect(facedResource(x, y, 'right', [{ ...tree, depleted: true }])).toBeNull();
  });

  it('selects a tree in the one-tile area shifted ahead of the player', () => {
    const x = 10 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    const y = 10 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    const forwardTree = { ...tree, tileX: 12 };
    expect(facedResource(
      x,
      y,
      'right',
      [forwardTree],
      resourceToolReachFixed('axe'),
      resourceToolForwardOffsetFixed('axe'),
    )).toEqual(forwardTree);
    expect(facedResource(x, y, 'right', [forwardTree], resourceToolReachFixed('axe'))).toBeNull();
  });

  it('targets the physical trunk from north and south contact positions', () => {
    const closeTree = { ...tree, tileX: 10, tileY: 10 };
    const trunk = survivalResourceObstacle(closeTree.kind, closeTree.tileX, closeTree.tileY);
    const x = 10 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    const southContactY = trunk.bottom + 1 + PLAYER_HITBOX_FOOT_OFFSET + PLAYER_HITBOX_TOP;
    const northContactY = trunk.top + PLAYER_HITBOX_FOOT_OFFSET;
    const reach = resourceToolReachFixed('axe');
    const offset = resourceToolForwardOffsetFixed('axe');
    expect(facedResource(x, southContactY, 'up', [closeTree], reach, offset)).toEqual(closeTree);
    expect(facedResource(x, southContactY, 'down', [closeTree], reach, offset)).toBeNull();
    expect(facedResource(x, northContactY, 'down', [closeTree], reach, offset)).toEqual(closeTree);
    expect(facedResource(x, northContactY, 'up', [closeTree], reach, offset)).toBeNull();
  });

  it('targets trees at useful north and south swing distances', () => {
    const x = 10 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    const reach = resourceToolReachFixed('axe');
    const offset = resourceToolForwardOffsetFixed('axe');
    const northTree = { ...tree, tileX: 10, tileY: 10 };
    const northPlayerY = 12 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    expect(facedResource(x, northPlayerY, 'up', [northTree], reach, offset)).toEqual(northTree);
    const southTree = { ...tree, tileX: 10, tileY: 11 };
    const southPlayerY = 10 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    expect(facedResource(x, southPlayerY, 'down', [southTree], reach, offset)).toEqual(southTree);
  });

  it('offers gatherable resources only within tile-center pickup reach (BUG-206)', () => {
    const pebble = { id: 7n, kind: 'pebble', tileX: 426, tileY: 349, depleted: false };
    // Exact BUG-206 coordinates: 27.5px from tile center (> 24px world pickup reach).
    expect(facedGatherableResource(
      427.5 * TILE_SIZE_FIXED,
      350.9 * TILE_SIZE_FIXED,
      'up',
      [pebble],
    )).toBeNull();
    // Stepping inside the 24px radius around the tile center offers the pebble.
    expect(facedGatherableResource(
      427.0 * TILE_SIZE_FIXED,
      350.4 * TILE_SIZE_FIXED,
      'up',
      [pebble],
    )).toEqual(pebble);
    // Facing away still ignores it, while standing directly on the center still offers it.
    expect(facedGatherableResource(
      427.0 * TILE_SIZE_FIXED,
      350.4 * TILE_SIZE_FIXED,
      'down',
      [pebble],
    )).toBeNull();
    expect(facedGatherableResource(
      426.5 * TILE_SIZE_FIXED,
      349.5 * TILE_SIZE_FIXED,
      'down',
      [pebble],
    )).toEqual(pebble);
  });

  it('maps both number rows to ten persisted hotbar slots', () => {
    expect(hotbarSlotForCode('Digit1')).toBe(0);
    expect(hotbarSlotForCode('Numpad9')).toBe(8);
    expect(hotbarSlotForCode('Digit0')).toBe(9);
  });

  it('gives occupied hotbar tools compact unambiguous labels', () => {
    expect(['axe', 'pickaxe', 'hoe', 'watering_can', 'wood', 'empty'].map((item) => hotbarItemLabel(item)))
      .toEqual(['Wooden Axe', 'Wooden Pickaxe', 'Wooden Hoe', 'Watering Can', 'Wood', '--']);
  });

  it('gives occupied slots full hover names', () => {
    expect(['axe', 'pickaxe', 'hoe', 'watering_can', 'wood', 'empty'].map((item) => hotbarItemName(item)))
      .toEqual(['Wooden Axe', 'Wooden Pickaxe', 'Wooden Hoe', 'Watering Can', 'Wood', null]);
  });

  it('continuously faces the cursor only while the bow is equipped', () => {
    expect(equippedItemTracksCursor('bow')).toBe(true);
    for (const item of ['axe', 'pickaxe', 'hoe', 'watering_can', 'wood', 'empty']) {
      expect(equippedItemTracksCursor(item)).toBe(false);
    }
    expect(equippedItemFacing('bow', 'down', 'upLeft')).toBe('upLeft');
    expect(equippedItemFacing('axe', 'down', 'upLeft')).toBe('down');
    expect(equippedItemFacing('pickaxe', 'right', 'up')).toBe('right');
  });

  it('uses arbitrary active authored item names and cursor-tracking tags', () => {
    const source = bootstrapContentRegistry().items.get('item:wood')!;
    const moonBow = {
      ...source,
      id: 'item:moon_bow' as const,
      displayName: 'Moon Bow',
      tags: ['item.ranged_weapon'],
    };
    const registry = buildContentRegistry([
      { id: moonBow.id, kind: moonBow.kind, json: moonBow },
    ]).registry;

    expect(hotbarItemLabel('moon_bow', registry)).toBe('Moon Bow');
    expect(hotbarItemName('moon_bow', registry)).toBe('Moon Bow');
    expect(equippedItemTracksCursor('moon_bow', registry)).toBe(true);
    expect(equippedItemFacing('moon_bow', 'down', 'upLeft', registry)).toBe('upLeft');
  });

  it('fails neutral for retired or missing live items without restoring bootstrap fields', () => {
    const source = bootstrapContentRegistry().items.get('item:bow')!;
    const retiredRegistry = buildContentRegistry([
      { id: source.id, kind: source.kind, json: { ...source, retired: true } },
    ]).registry;
    const missingRegistry = buildContentRegistry([]).registry;

    for (const registry of [retiredRegistry, missingRegistry]) {
      expect(hotbarItemLabel('bow', registry)).toBe('--');
      expect(hotbarItemName('bow', registry)).toBeNull();
      expect(equippedItemTracksCursor('bow', registry)).toBe(false);
      expect(equippedItemFacing('bow', 'down', 'upLeft', registry)).toBe('down');
    }

    expect(hotbarItemName('bow')).toBe('Wooden Bow');
    expect(equippedItemTracksCursor('bow')).toBe(true);
  });

  it('centers ten pointer-selectable slots and wraps to two rows on phones', () => {
    expect(hotbarLayout(480, 270)).toEqual({ startX: 65, y: 231, width: 350, height: 34 });
    expect(hotbarSlotAtPoint(65, 231, 480, 270)).toBe(0);
    expect(hotbarSlotAtPoint(99, 240, 480, 270)).toBeNull();
    expect(hotbarSlotAtPoint(100, 240, 480, 270)).toBe(1);
    expect(hotbarSlotAtPoint(413, 264, 480, 270)).toBe(9);
    expect(hotbarLayout(360, 180)).toEqual({ startX: 93, y: 107, width: 175, height: 68 });
    expect(hotbarSlotAtPoint(93, 141, 360, 180)).toBe(5);
  });

  it('selects the nearest ground item anywhere inside the circular pickup reach', () => {
    const x = 10 * TILE_SIZE_FIXED;
    const y = 10 * TILE_SIZE_FIXED;
    const behind = { id: 1n, x: x - ITEM_PICKUP_REACH_FIXED, y };
    const outside = { id: 2n, x: x + ITEM_PICKUP_REACH_FIXED + 1, y };
    expect(nearbyWorldItem(x, y, [outside, behind])).toEqual(behind);
    expect(nearbyWorldItem(x, y, [outside])).toBeNull();
  });

  it('lays out and hit-tests the top-right weather test controls', () => {
    const layout = weatherPanelLayout(480);
    expect(layout.x).toBe(334);
    expect(weatherControlAtPoint(layout.sliderX + 20, layout.sliderY, 480)).toBe('time');
    expect(weatherControlAtPoint(layout.rainX + 10, layout.rainY + 5, 480)).toBe('rain');
    expect(weatherControlAtPoint(20, 20, 480)).toBeNull();
    expect(weatherTimeFractionAtPoint(layout.sliderX - 50, 480)).toBe(0);
    expect(weatherTimeFractionAtPoint(layout.sliderX + layout.sliderWidth / 2, 480)).toBe(0.5);
    expect(weatherTimeFractionAtPoint(layout.sliderX + layout.sliderWidth + 50, 480)).toBe(1);
  });

  it('formats slider ticks as a full 24-hour day', () => {
    expect(formatDayTime(0, 54_000)).toBe('06:00');
    expect(formatDayTime(13_500, 54_000)).toBe('12:00');
    expect(formatDayTime(27_000, 54_000)).toBe('18:00');
    expect(formatDayTime(40_500, 54_000)).toBe('00:00');
    expect(formatDayTime(48_600, 54_000)).toBe('03:36');
    expect(formatDayTime(53_999, 54_000)).toBe('05:59');
  });
});
