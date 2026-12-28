import { FIXED_UNITS_PER_PIXEL } from '@orchard/sim';
import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import { expect, it, vi } from 'vitest';
import { enqueueGameplayPlayers } from './gameplay-painter-players.js';

const hex = (id: string) => ({ toHexString: () => id });
function names(shroud: number, extra: Record<string, unknown> = {}): string[] {
  const nameplates: { name: string }[] = [], position = { x: 40 * FIXED_UNITS_PER_PIXEL, y: 48 * FIXED_UNITS_PER_PIXEL };
  const player = (id: string) => ({ identity: hex(id), spaceId: 0, ...position, facing: 'down', actionKind: 'none', actionStartedTick: 0n, equippedKind: 'empty', equippedLit: true, low: shroud > 0, shroud });
  const area = { left: 0, top: 0, right: 320, bottom: 320 };
  enqueueGameplayPlayers({
    debugEntitiesHidden: false, alpha: 1, collectLights: false, lightVisible: area, visible: area, nameplates,
    snapshot: { identityHex: 'me', players: [player('me'), player('other')], placeables: [], npcs: [], chests: [], combatTargets: [], profiles: new Map([['me', { online: true }], ['other', { online: true }]]),
      playerJumps: new Map(), appearances: new Map(), playerCells: { container: () => [] }, fishingCasts: new Map(), content: { registry: bootstrapContentRegistry() } },
    remoteDisplay: new Map(), previousRemoteDisplay: new Map(), renderTickClock: { renderTick: 10 }, visualTickClock: { renderTick: 10 }, renderedLocal: position, projectionAt: () => 0,
    renderedPlayerAnchors: new Map(), equippedLightRow: () => null, selectedItem: () => 'empty', liveItemContentDefinition: () => null, lightPreviewKind: null, pointLights: [], targetableEntities: [], shownPlayers: new Map(),
    predicted: { position, facing: 'down', moving: false }, previousPredicted: { position }, liveEquippedItemFacing: () => 'down', cursorFacing: () => null, profileName: (_: unknown, id: string) => id,
    enqueueWorldDepth: vi.fn(), avatarAnimations: new Map(), bowChargeStartedAtMs: null, art: { itemIcons: {} }, ...extra,
  } as unknown as Parameters<typeof enqueueGameplayPlayers>[0]);
  return nameplates.map(plate => plate.name);
}
it('takes the name off a stranger who hides, never off oneself or a friend', () => {
  expect(names(0)).toEqual(['me', 'other']); expect(names(1)).toEqual(['me']); expect(names(3)).toEqual(['me']);
  expect(names(3, { knows: (id: string) => id === 'other' })).toEqual(['me', 'other']);
});
it('tells how others are doing, never of oneself nor of a stranger who hides', () => {
  const bars = (shroud: number): string[] => { const shownPlayers = new Map<string, unknown>(); names(shroud, { shownPlayers }); return [...shownPlayers.keys()]; };
  expect(bars(0)).toEqual(['other']); expect(bars(1)).toEqual([]);
});
