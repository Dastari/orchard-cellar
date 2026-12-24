import { describe, expect, it, vi } from 'vitest';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { TILE_SIZE_FIXED } from '@orchard/sim';
import { drawOwnGlints, enqueueOwnShown, GLINT_TILES, glintSize, ownFigure, ownShownInteractions } from './gameplay-own-shown.js';
import { WorldInteractionRegistry } from './world-interactions.js';

const looks = { hairKind: 'short', shirtKind: 'farmer_green', pantsKind: 'farmer_blue', shoesKind: 'red', hairColour: 'brown', skin: 'light', eyes: 'brown', beard: 'none' };
const row = (more: object) => ({ npcId: 1n, kind: 'thing', spaceId: 0, tileX: 10, tileY: 12, facing: 'down', name: 'A sample crate', line: 'Open the crate' as string | undefined, look: '{"item":"item:wood"}', answers: true, glint: true, ...more });
const helper = row({ npcId: 2n, kind: 'person', name: 'Sample Helper', line: undefined, look: JSON.stringify({ looks }), tileX: 11, glint: false }), lamp = row({ npcId: 3n, look: '{"object":"object:lamp","lit":true}', tileX: 12, answers: false, glint: false });
const rows = [row({}), helper, lamp, row({ npcId: 4n, spaceId: 7 })];

describe('what only one player sees', () => {
  it('stands in the picture with its name, its sign and its light, in the space the player is in', () => {
    const queued: string[] = [], nameplates: { name: string }[] = [], questMarkerAnchors: unknown[] = [], pointLights: unknown[] = [];
    const resolve = vi.fn(() => ({ sprite: { asset: { name: 'lamp' }, animation: 'on', scale: 1 }, light: null }));
    const input = {
      debugEntitiesHidden: false, snapshot: { ownShown: rows, content: {}, clock: null }, visible: { left: 0, top: 0, right: 400, bottom: 400 }, lightVisible: { left: 0, top: 0, right: 400, bottom: 400 }, collectLights: true, pointLights, projectedLight: (light: unknown) => light,
      questMarkerForNpc: (_: unknown, id: bigint) => id === 2n ? 'complete' : null, questMarkerAnchors, projectedWorldY: (_: number, y: number) => y, nameplates, objectPresentations: { resolve },
      enqueueWorldDepth: (_x: number, _y: number, item: WorldDepthItem) => { queued.push(String(item.tie)); }, context: {}, art: {}, horseAnimationFrame: 0, cameraX: 0, cameraY: 0, scale: 1, drawSouthFacingReceiver: () => undefined, spaceId: 0,
    } as unknown as Parameters<typeof enqueueOwnShown>[0];
    enqueueOwnShown(input);
    expect(queued).toEqual(['own:1', 'own:2', 'own:3']); expect(nameplates.map(({ name }) => name)).toEqual(['Sample Helper']); expect(questMarkerAnchors).toEqual([{ x: 184, y: 208, kind: 'complete' }]);
    expect(resolve).toHaveBeenCalledExactlyOnceWith({}, expect.objectContaining({ definitionId: 'object:lamp', lit: true, open: false }));
    enqueueOwnShown({ ...input, debugEntitiesHidden: true }); enqueueOwnShown({ ...input, visible: { left: 900, top: 900, right: 999, bottom: 999 }, lightVisible: { left: 900, top: 900, right: 999, bottom: 999 } } as typeof input); expect(queued).toHaveLength(3);
  });

  it('answers the key within three tiles, and says that nobody else sees it', () => {
    const interact = vi.fn(), registry = new WorldInteractionRegistry<null>(); registry.register('own-shown', () => ownShownInteractions(rows, 0, interact));
    const at = (tileX: number, tileY: number) => registry.resolve(null, tileX * TILE_SIZE_FIXED, tileY * TILE_SIZE_FIXED);
    expect(at(10, 13)?.prompt).toBe('[E] Open the crate\nOnly you see this'); expect(at(12, 13)?.prompt).toBe('[E] Talk to Sample Helper\nOnly you see this'); expect(at(20, 13)).toBeNull();
    at(12, 13)!.activate(); expect(interact).toHaveBeenCalledExactlyOnceWith(helper);
  });

  it('wears what the quest says', () => { expect(ownFigure(helper)).toMatchObject({ figure: { skin: 'light' } }); expect(ownFigure(rows[0]!)).toBeUndefined(); });

  it('glints near the player only, comes and goes, and stands still for those who want no flashes', () => {
    const context = { save: vi.fn(), restore: vi.fn(), fillRect: vi.fn(), fillStyle: '' } as unknown as CanvasRenderingContext2D;
    const drawn = (x: number, nowMs = 450, still = false) => drawOwnGlints(context, rows, { spaceId: 0, x, y: 208, nowMs, still, cameraX: 0, cameraY: 0, scale: 1, projectedWorldY: (_, y) => y });
    expect(drawn(168)).toBe(1); expect(drawn(168 + GLINT_TILES * 16 + 1)).toBe(0); expect(drawn(168, 1_500)).toBe(0); expect(drawn(168, 1_500, true)).toBe(1);
    expect(Math.max(...Array.from({ length: 240 }, (_, step) => glintSize(step * 10, false)))).toBe(3);
  });
});
