import { describe, expect, it } from 'vitest';
import { HOMESTEAD_TENT_TILE } from '@orchard/sim';
import { homesteadPreviewBlocked, homesteadTentPresentationTargets } from './homestead-presentation.js';

describe('homestead tent presentation targets', () => {
  it('keeps the interior tent present without a transient homestead cache row', () => {
    expect(homesteadTentPresentationTargets({ spaceId: 10_000, generator: 'homestead' }, [])).toEqual([{
      spaceId: 10_000,
      tileX: HOMESTEAD_TENT_TILE.tileX,
      tileY: HOMESTEAD_TENT_TILE.tileY,
      interior: true,
    }]);
  });

  it('uses subscribed homestead rows for overworld marker tents', () => {
    expect(homesteadTentPresentationTargets({ spaceId: 0, generator: 'island' }, [{
      spaceId: 10_001,
      overworldTileX: 37,
      overworldTileY: 42,
    }])).toEqual([{
      spaceId: 10_001,
      tileX: 37,
      tileY: 42,
      interior: false,
    }]);
  });
});

it('shows the Carpenter doorway as blocked before using the deed on otherwise clear ground', () => {
  const door = { id: 42, fromSpace: 0, fromTileX: 149, fromTileY: 405, toSpace: 65522, toTileX: 6, toTileY: 8 };
  const snapshot = { portals: [door], homesteads: [] };
  const preview = (tileY: number) => homesteadPreviewBlocked(snapshot, { tileX: 149, tileY }, () => false);
  expect(preview(407)).toBe(true);
  expect(preview(408)).toBe(true);
  expect(preview(399)).toBe(false);
});
