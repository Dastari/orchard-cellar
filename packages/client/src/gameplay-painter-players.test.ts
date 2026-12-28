import { bootstrapContentRegistry, FIXED_UNITS_PER_PIXEL } from '@orchard/sim';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { describe, expect, it, vi } from 'vitest';
import { enqueueGameplayPlayers } from './gameplay-painter-players.js';

vi.mock('@orchard/engine/overworld-art', async original => ({ ...await original<typeof import('@orchard/engine/overworld-art')>(), horseShadowBody: () => null }));

const rider = { toHexString: () => 'abc' }, registry = bootstrapContentRegistry();
const pose = { heading: 4, sails: 2, side: 'starboard', anchor: 'up', moving: true, load: 1, seconds: 0 };

/** Queues one player on a mount of this kind, and draws nothing. */
function ride(kind: string) {
  const queue: WorldDepthItem[] = [], shipOnWater = vi.fn(), shipPose = vi.fn(() => pose);
  const npc = { id: 7n, kind, definitionId: `npc:${kind}`, facing: 'right', rider };
  const player = { identity: rider, spaceId: 0, x: 40 * FIXED_UNITS_PER_PIXEL, y: 60 * FIXED_UNITS_PER_PIXEL, facing: 'right', actionKind: 'none', actionStartedTick: 0n, equippedKind: 'empty', equippedLit: true };
  enqueueGameplayPlayers({
    debugEntitiesHidden: false, alpha: 1, collectLights: false, lightPreviewKind: null, bowChargeStartedAtMs: null,
    snapshot: { identityHex: 'abc', players: [player], placeables: [], chests: [], combatTargets: [], npcs: [npc], profiles: new Map([['abc', { online: true }]]), playerJumps: new Map(), appearances: new Map(), playerCells: { container: () => [] }, content: { registry } },
    remoteDisplay: new Map(), previousRemoteDisplay: new Map(), renderedPlayerAnchors: new Map(), avatarAnimations: new Map(),
    renderTickClock: { renderTick: 10 }, visualTickClock: { renderTick: 10 }, renderedLocal: { x: player.x, y: player.y },
    predicted: { position: player, facing: 'right', moving: true }, previousPredicted: { position: player },
    visible: { left: 0, top: 0, right: 320, bottom: 320 }, lightVisible: { left: 0, top: 0, right: 320, bottom: 320 },
    pointLights: [], targetableEntities: [], shownPlayers: new Map(), nameplates: [], art: { itemIcons: {} },
    projectionAt: () => 0, wildlifeProfile: () => null, equippedLightRow: () => null, selectedItem: () => 'empty', liveItemContentDefinition: () => null,
    liveEquippedItemFacing: () => 'right', cursorFacing: () => null, profileName: () => 'Player',
    enqueueWorldDepth: (_x: number, _y: number, item: WorldDepthItem) => queue.push(item), shipPose, shipOnWater,
  } as unknown as Parameters<typeof enqueueGameplayPlayers>[0]);
  return { queue, npc, shipOnWater };
}

describe('a player at the helm', () => {
  // The water is drawn with the ground, before any `draw` of the queue runs: told later, a steered ship has no bow wave, shade or mirror picture.
  it('tells the water of the ship before anything is drawn', () => {
    const { queue, npc, shipOnWater } = ride('orchard_sloop');
    expect(queue).toHaveLength(1);
    expect(shipOnWater).toHaveBeenCalledExactlyOnceWith(npc, pose, 40, 60);
  });
  it('tells it nothing of a horse', () => {
    const { queue, shipOnWater } = ride('horse');
    expect(queue).toHaveLength(1);
    expect(shipOnWater).not.toHaveBeenCalled();
  });
});
