import { describe, expect, it, vi } from 'vitest';
import { loadingArtAsset } from '@orchard/engine/lazy-art';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { TILE_SIZE_FIXED } from '@orchard/sim';
import { WardrobeArt } from '@orchard/ui/wardrobe';
import { repositoryWardrobe } from '@orchard/ui/wardrobe/testing';
import { LiveContentRegistry } from './content/live-content.js';
import { LiveObjectPresentationCache } from './content/object-presentation.js';
import { drawOwnGlints, drawOwnThing, enqueueOwnShown, GLINT_TILES, glintSize, ownArtReady, ownFigure, ownShownInteractions } from './gameplay-own-shown.js';
import { WorldInteractionRegistry } from './world-interactions.js';

const looks = { hairKind: 'short', shirtKind: 'farmer_green', pantsKind: 'farmer_blue', shoesKind: 'red', hairColour: 'brown', skin: 'light', eyes: 'brown', beard: 'none' };
const row = (more: object) => ({ npcId: 1n, kind: 'thing', spaceId: 0, tileX: 10, tileY: 12, facing: 'down', name: 'A sample crate', line: 'Open the crate' as string | undefined, look: '{"item":"item:wood"}', answers: true, glint: true, ...more });
const helper = row({ npcId: 2n, kind: 'person', name: 'Sample Helper', line: undefined, look: JSON.stringify({ looks }), tileX: 11, glint: false }), lamp = row({ npcId: 3n, look: '{"object":"object:lamp","lit":true}', tileX: 12, answers: false, glint: false });
const content = { registry: { objects: new Map([['object:lamp', { components: { states: { lit: { type: 'bool', default: false } } } }]]) } };
const rows = [row({}), helper, lamp, row({ npcId: 4n, spaceId: 7 })];

describe('what only one player sees', () => {
  it('stands in the picture with its name, its sign and its light, in the space the player is in', () => {
    const queued: string[] = [], nameplates: { name: string }[] = [], questMarkerAnchors: unknown[] = [], pointLights: unknown[] = [];
    const resolve = vi.fn(() => ({ sprite: { asset: { name: 'lamp' }, animation: 'on', scale: 1 }, light: null }));
    const input = {
      debugEntitiesHidden: false, rows, snapshot: { content, clock: null }, visible: { left: 0, top: 0, right: 400, bottom: 400 }, lightVisible: { left: 0, top: 0, right: 400, bottom: 400 }, collectLights: true, pointLights, projectedLight: (light: unknown) => light,
      questMarkerForNpc: (_: unknown, id: bigint) => id === 2n ? 'complete' : null, questMarkerAnchors, projectedWorldY: (_: number, y: number) => y, nameplates, objectPresentations: { resolve },
      enqueueWorldDepth: (_x: number, _y: number, item: WorldDepthItem) => { queued.push(String(item.tie)); }, context: {}, art: {}, horseAnimationFrame: 0, cameraX: 0, cameraY: 0, scale: 1, drawSouthFacingReceiver: () => undefined, spaceId: 0,
    } as unknown as Parameters<typeof enqueueOwnShown>[0];
    enqueueOwnShown(input);
    expect(queued).toEqual(['own:1', 'own:2', 'own:3']); expect(nameplates.map(({ name }) => name)).toEqual(['Sample Helper']); expect(questMarkerAnchors).toEqual([{ x: 184, y: 208, kind: 'complete' }]);
    expect(resolve).toHaveBeenCalledExactlyOnceWith(content, expect.objectContaining({ definitionId: 'object:lamp', lit: true, open: false, stateJson: '{"lit":true}' }));
    enqueueOwnShown({ ...input, debugEntitiesHidden: true }); enqueueOwnShown({ ...input, visible: { left: 900, top: 900, right: 999, bottom: 999 }, lightVisible: { left: 900, top: 900, right: 999, bottom: 999 } } as typeof input); expect(queued).toHaveLength(3);
    // Over a stand-in stands the sign of the one whose work they do.
    questMarkerAnchors.length = 0; enqueueOwnShown({ ...input, rows: [{ ...helper, npcId: 9n, standsFor: 2n }] } as typeof input); expect(questMarkerAnchors).toHaveLength(1);
  });

  it('gives a thing that speaks its own picture in the talk window, in whole pixels and in the middle', () => {
    const picture = { assetId: 991, image: { width: 16, height: 16 }, metadata: { animations: { base: [{ x: 0, y: 0, width: 16, height: 16 }], idle: [{ x: 0, y: 0, width: 16, height: 16 }] } } };
    const drawImage = vi.fn(), context = { drawImage, imageSmoothingEnabled: true } as unknown as CanvasRenderingContext2D, resolve = vi.fn(() => ({ sprite: { asset: picture, animation: 'idle', scale: 1 }, light: null }));
    const draw = (look: string, art: object = {}) => drawOwnThing(context, row({ look }), content as never, { oreItems: {}, groundItems: {}, itemIcons: {}, ...art } as never, { resolve } as never, { x: 100, y: 50, width: 40, height: 60 });
    draw('{"object":"object:lamp"}'); expect(resolve).toHaveBeenCalledTimes(1); expect(drawImage.mock.lastCall!.slice(-4)).toEqual([104, 64, 32, 32]);
    draw('{"item":"item:stone"}', { itemIcons: { stone: picture } }); expect(resolve).toHaveBeenCalledTimes(1); expect(drawImage).toHaveBeenCalledTimes(2);
    // Nothing is drawn as long as the picture is still on its way.
    draw('{"item":"item:late"}', { itemIcons: { late: loadingArtAsset() } }); expect(drawImage).toHaveBeenCalledTimes(2);
  });

  it('shows a thing as the quest says, whatever it is like in the world', () => {
    const content = new LiveContentRegistry('own-shown', null).state, cache = new LiveObjectPresentationCache(() => undefined, () => Promise.reject(new Error('no art here')));
    const burns = (object: string, lit?: boolean): boolean | undefined => {
      let seen: boolean | undefined;
      const resolve = (...args: Parameters<LiveObjectPresentationCache['resolve']>) => { const it = cache.resolve(...args); seen = it.light?.enabled; return it; };
      enqueueOwnShown({ spaceId: 0, rows: [row({ look: JSON.stringify({ object, ...(lit === undefined ? {} : { lit }) }) })], snapshot: { content, clock: null }, visible: { left: 0, top: 0, right: 400, bottom: 400 }, lightVisible: { left: 0, top: 0, right: 400, bottom: 400 }, collectLights: false, pointLights: [], objectPresentations: { resolve } } as unknown as Parameters<typeof enqueueOwnShown>[0]);
      return seen;
    };
    expect([burns('object:standing_torch'), burns('object:standing_torch', false), burns('object:village_lamp_garden'), burns('object:village_lamp_garden', true)]).toEqual([true, false, false, true]);
  });

  it('answers the key within three tiles, and says that nobody else sees it', () => {
    const interact = vi.fn(), registry = new WorldInteractionRegistry<null>(); registry.register('own-shown', () => ownShownInteractions(rows, 0, interact));
    const at = (tileX: number, tileY: number) => registry.resolve(null, tileX * TILE_SIZE_FIXED, tileY * TILE_SIZE_FIXED);
    expect(at(10, 13)?.prompt).toBe('[E] Open the crate\nOnly you see this'); expect(at(12, 13)?.prompt).toBe('[E] Talk to Sample Helper\nOnly you see this'); expect(at(20, 13)).toBeNull();
    at(12, 13)!.activate(); expect(interact).toHaveBeenCalledExactlyOnceWith(helper);
  });

  it('wears what the quest says', () => { expect(ownFigure(helper)).toMatchObject({ figure: { skin: 'light' } }); expect(ownFigure(rows[0]!)).toBeUndefined(); });

  it('asks for all the pictures at once, and says when they are here', async () => {
    const art = { oreItems: { wood: loadingArtAsset() as unknown }, groundItems: {}, itemIcons: {} }, clothes = new WardrobeArt(await repositoryWardrobe()), lamp: { asset: unknown } = { asset: null }, resolve = vi.fn(() => ({ sprite: lamp }));
    const shown = [{ kind: 'thing', look: { item: 'item:wood' } }, { kind: 'thing', look: { object: 'object:lamp', lit: true } }, { kind: 'person', look: { looks } }];
    const ready = (...which: number[]) => ownArtReady(which.map((index) => shown[index]) as never, content as never, art as never, { resolve } as never, clothes);
    // Before the list of all clothes is here nobody can be drawn.
    expect(ready(2)).toBe(false); await clothes.load(); expect(ready(0, 1, 2)).toBe(false);
    expect(resolve).toHaveBeenCalledExactlyOnceWith(content, expect.objectContaining({ definitionId: 'object:lamp', lit: true, stateJson: '{"lit":true}' }));
    await vi.waitFor(() => { expect(ready(2)).toBe(true); }); expect(clothes.has('base')).toBe(true); expect(ready(0, 1, 2)).toBe(false);
    art.oreItems.wood = {}; expect([ready(0), ready(1)]).toEqual([true, false]); lamp.asset = {}; expect(ready(0, 1, 2)).toBe(true);
  });

  it('glints near the player only, comes and goes, and stands still for those who want no flashes', () => {
    const context = { save: vi.fn(), restore: vi.fn(), fillRect: vi.fn(), fillStyle: '' } as unknown as CanvasRenderingContext2D;
    const drawn = (x: number, nowMs = 450, still = false) => drawOwnGlints(context, rows, { spaceId: 0, x, y: 208, nowMs, still, cameraX: 0, cameraY: 0, scale: 1, projectedWorldY: (_, y) => y });
    expect(drawn(168)).toBe(1); expect(drawn(168 + GLINT_TILES * 16 + 1)).toBe(0); expect(drawn(168, 1_500)).toBe(0); expect(drawn(168, 1_500, true)).toBe(1);
    expect(Math.max(...Array.from({ length: 240 }, (_, step) => glintSize(step * 10, false)))).toBe(3);
  });
});
