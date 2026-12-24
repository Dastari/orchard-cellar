import { describe, expect, it } from 'vitest';
import { TILE_SIZE_FIXED } from './state.js';
import type { CollisionMap, Direction, PlayerState } from './state.js';
import { movePlayer, PLAYER_HITBOX_FOOT_OFFSET } from './movement.js';
import {
  CELLAR_ENTRY_TILE,
  CELLAR_EXIT_TILE,
  DEBUG_SPACE_ID,
  cellarLadderApproachClear,
  cellarLadderPortal,
  cellarPlayableTile,
  spaceReceivesRain,
  starterCellarTerrainTransitions,
  TOPSIDE_SPACE_ID,
  spaceDefinitionFor,
} from './spaces.js';

describe('World/Spaces & Interiors: space registry', () => {
  it('resolves static topside and owner-only debug definitions', () => {
    expect(spaceDefinitionFor(TOPSIDE_SPACE_ID)).toMatchObject({ generator: 'island', environment: 'outdoor' });
    expect(spaceDefinitionFor(DEBUG_SPACE_ID)).toMatchObject({
      generator: 'debug_flat',
      environment: 'outdoor',
      ownerOnly: true,
    });
  });

  it('resolves future per-player homestead rows with u16 ids', () => {
    expect(spaceDefinitionFor(60_000, { spaceId: 60_000, sizeTier: 2 })).toMatchObject({
      spaceId: 60_000,
      generator: 'homestead',
      environment: 'outdoor',
      sizeTiles: 160,
    });
    expect(spaceDefinitionFor(60_000, { spaceId: 60_001, sizeTier: 2 })).toBeUndefined();
    expect(spaceDefinitionFor(65_536, { spaceId: 65_536, sizeTier: 0 })).toBeUndefined();
  });

  it('resolves an isolated roguelike room from its run snapshot', () => {
    expect(spaceDefinitionFor(50_001, {
      spaceId: 50_001,
      instanceKind: 'roguelike',
      seed: 17,
      roomNumber: 4,
      roomKind: 'combat',
      theme: 'volcanic',
    })).toMatchObject({
      name: 'delve_50001',
      generator: 'roguelike',
      sizeTiles: 32,
      environment: 'underground',
      rogueRoom: { seed: 17, roomNumber: 4, roomKind: 'combat', theme: 'volcanic' },
    });
  });

  it('leaves the cellar crossing to its portal and wall ladder without generating a floor manhole', () => {
    expect(starterCellarTerrainTransitions()).toEqual([]);
  });

  it('climbs the cellar ladder only from the tile at its foot, facing it', () => {
    expect(cellarLadderPortal('cellar_exit:toby')).toBe(true);
    expect(cellarLadderPortal('cellar_enter:toby')).toBe(false);
    expect(cellarLadderPortal('residence_exit:toby')).toBe(false);
    // The exit portal is the ladder's bottom rung on the chamber's first floor
    // row; the entry tile is the single tile directly below it.
    expect(cellarPlayableTile(CELLAR_EXIT_TILE.tileX, CELLAR_EXIT_TILE.tileY)).toBe(true);
    expect(cellarPlayableTile(CELLAR_EXIT_TILE.tileX, CELLAR_EXIT_TILE.tileY - 1)).toBe(false);
    expect(CELLAR_ENTRY_TILE).toEqual({ tileX: CELLAR_EXIT_TILE.tileX, tileY: CELLAR_EXIT_TILE.tileY + 1 });
    const portal = { fromTileX: CELLAR_EXIT_TILE.tileX, fromTileY: CELLAR_EXIT_TILE.tileY };
    const at = (tileX: number, tileY: number, facing: Direction = 'up') => cellarLadderApproachClear({
      x: tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2,
      y: tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2,
      facing,
    }, portal);
    // Arriving from the trapdoor lands on CELLAR_ENTRY_TILE; walking straight up
    // until pressed against the north wall stops on CELLAR_EXIT_TILE (BUG-217).
    expect(at(CELLAR_ENTRY_TILE.tileX, CELLAR_ENTRY_TILE.tileY)).toBe(true);
    expect(at(CELLAR_EXIT_TILE.tileX, CELLAR_EXIT_TILE.tileY)).toBe(true);
    expect(at(CELLAR_EXIT_TILE.tileX, CELLAR_EXIT_TILE.tileY - 1)).toBe(false);
    expect(at(CELLAR_ENTRY_TILE.tileX - 1, CELLAR_ENTRY_TILE.tileY)).toBe(false);
    expect(at(CELLAR_ENTRY_TILE.tileX + 1, CELLAR_ENTRY_TILE.tileY)).toBe(false);
    expect(at(CELLAR_EXIT_TILE.tileX - 1, CELLAR_EXIT_TILE.tileY)).toBe(false);
    expect(at(CELLAR_EXIT_TILE.tileX + 1, CELLAR_EXIT_TILE.tileY)).toBe(false);
    expect(at(CELLAR_ENTRY_TILE.tileX, CELLAR_ENTRY_TILE.tileY + 1)).toBe(false);
    for (const facing of ['down', 'left', 'right', 'upLeft', 'upRight'] as const) {
      expect(at(CELLAR_ENTRY_TILE.tileX, CELLAR_ENTRY_TILE.tileY, facing)).toBe(false);
      expect(at(CELLAR_EXIT_TILE.tileX, CELLAR_EXIT_TILE.tileY, facing)).toBe(false);
    }

    // Reproduce BUG-217 with real movement against the cellar wall: walking up
    // under the ladder until stopped keeps the ladder continuously in reach.
    const originX = CELLAR_EXIT_TILE.tileX - 4;
    const originY = CELLAR_EXIT_TILE.tileY - 4;
    const size = 12;
    const blocked = new Uint8Array(size * size);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        blocked[y * size + x] = cellarPlayableTile(originX + x, originY + y) ? 0 : 1;
      }
    }
    const cellarMap: CollisionMap = { width: size, height: size, originX, originY, blocked };
    let player: PlayerState = {
      position: {
        x: CELLAR_ENTRY_TILE.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2,
        y: (CELLAR_ENTRY_TILE.tileY + 2) * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 + PLAYER_HITBOX_FOOT_OFFSET,
      },
      facing: 'up',
      moving: true,
      location: 'estate',
    };
    const reachedFromEntry: boolean[] = [];
    for (let step = 0; step < 120; step += 1) {
      const prevY = player.position.y;
      player = movePlayer(player, 'up', cellarMap);
      if (player.position.y <= (CELLAR_ENTRY_TILE.tileY + 1) * TILE_SIZE_FIXED + PLAYER_HITBOX_FOOT_OFFSET) {
        reachedFromEntry.push(cellarLadderApproachClear({ ...player.position, facing: player.facing }, portal));
      }
      if (player.position.y === prevY) break;
    }
    // Pressed against the north wall at row 497 -> anchor lies at 498.75.
    expect(player.position.y).toBe(CELLAR_EXIT_TILE.tileY * TILE_SIZE_FIXED + 192);
    expect(reachedFromEntry.length).toBeGreaterThan(0);
    expect(reachedFromEntry.every(Boolean)).toBe(true);
    expect(cellarLadderApproachClear({ ...player.position, facing: player.facing }, portal)).toBe(true);
    expect(cellarLadderApproachClear({ ...player.position, facing: 'down' }, portal)).toBe(false);
  });

  it('drops rain on open-air spaces only, and honours the per-space admin flag', () => {
    expect(spaceReceivesRain({ environment: 'outdoor', weather: true })).toBe(true);
    expect(spaceReceivesRain({ environment: 'outdoor', weather: false })).toBe(false);
    expect(spaceReceivesRain({ environment: 'underground', weather: true })).toBe(false);
    expect(spaceReceivesRain({ environment: 'indoor', weather: true })).toBe(false);
    expect(spaceReceivesRain({ environment: 'outdoor', weather: false }, true)).toBe(true);
    expect(spaceReceivesRain({ environment: 'outdoor', weather: true }, false)).toBe(false);
    // A homestead is open air; its residence and cellar are not.
    for (const spaceId of [40_000, 40_001]) {
      const space = spaceDefinitionFor(spaceId, {
        spaceId: 39_999, residenceSpaceId: 40_000, ownerName: 'toby', sizeTier: 0,
      });
      expect(space === undefined ? null : spaceReceivesRain(space)).toBe(false);
    }
  });
});
