import { drawAuthoredOverworldObject, drawOverworldItem, humanoidShadowContactY, opaquePortraitFrame, type OverworldArt } from '@orchard/engine/overworld-art';
import { isLoadingArt } from '@orchard/engine/lazy-art';
import { drawArt, selectAtlasFrame } from '@orchard/ui';
import { worldPointVisible } from '@orchard/engine/camera';
import { placeablePointLight } from '@orchard/engine/light-sources';
import { TILE_SIZE_FIXED, type Direction, type NpcOutfitContentDefinition } from '@orchard/sim';
import type { QuestSceneLook, QuestShownLook } from '@orchard/sim/quest-engine';
import { lookSheets, outfitLook, wardrobeArt } from '@orchard/ui/wardrobe';
import type { QuestOwnShown } from '@orchard/world-bindings/types';
import type { LiveContentState } from './content/live-content.js';
import type { LiveObjectPresentationCache } from './content/object-presentation.js';
import type { GameplayPainterInputs } from './gameplay-painter-inputs.js';
import { drawWorldResident } from './gameplay-residents.js';
import { profilePainterProducer } from './painter-producer-profile.js';
import { drawSkillGlint } from './skill-presentation.js';
import type { WorldInteraction } from './world-interactions.js';

/**
 * People and things of a quest that only this player sees. Design: wiki `Roadmap/Private Scenes`, "Behind a curtain".
 * They are drawn like everybody else and never block the way: other players walk through them, so this one can too.
 */
export type OwnRow = Pick<QuestOwnShown, 'npcId' | 'kind' | 'spaceId' | 'tileX' | 'tileY' | 'facing' | 'name' | 'line' | 'look' | 'answers' | 'glint'> & Partial<Pick<QuestOwnShown, 'standsFor'>> & { /** Somebody in a scene, or who walks along with the player. */ readonly moving?: boolean; /** Walks along with the player: see `own-followers.ts`. */ readonly along?: boolean };
const REACH = 3 * TILE_SIZE_FIXED;
/** How far a glint shows. */
export const GLINT_TILES = 10;
export const ONLY_YOU = 'Only you see this';

const looks = new Map<string, unknown>();
/** The rows come anew whenever one of them changes; what they look like is read once. */
function lookOf<T>(row: OwnRow): T {
  let look = looks.get(row.look);
  if (look === undefined) { if (looks.size > 200) looks.clear(); looks.set(row.look, look = JSON.parse(row.look)); }
  return look as T;
}
export const ownFigure = (row: OwnRow) => {
  const figure = row.kind === 'person' || row.kind === 'follower' ? outfitLook(lookOf<NpcOutfitContentDefinition>(row)) : undefined;
  return figure === undefined ? undefined : { figure };
};
const footOf = ({ tileX, tileY }: OwnRow) => ({ x: tileX * 16 + 8, y: (tileY + 1) * 16 });

/** What the key does beside them. The world looks at all of it again. */
export function ownShownInteractions(rows: readonly OwnRow[], spaceId: number, interact: (row: OwnRow) => void): WorldInteraction<never>[] {
  return rows.flatMap((row) => row.spaceId !== spaceId || !row.answers ? [] : [{
    kind: 'own-shown', stableId: `own:${row.npcId}`, x: row.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2, y: (row.tileY + 1) * TILE_SIZE_FIXED, reachFixed: REACH,
    prompt: `[E] ${row.line ?? `Talk to ${row.name}`}\n${ONLY_YOU}`,
    // Whoever is always near leaves the key to everything else.
    ...(row.along === true && { last: true }), activate: () => interact(row),
  }]);
}

/** A small star that comes and goes. It stands still for players who want no flashes or little movement. */
export function glintSize(nowMs: number, still: boolean): number {
  if (still) return 2;
  const beat = nowMs % 2_400;
  return beat > 900 ? 0 : 1 + Math.round(Math.sin(beat / 900 * Math.PI) * 2);
}

/** What the quest says of the thing counts, and for the rest its own states: a torch burns unless it is said to be out. */
export function objectOf(content: LiveContentState, look: Extract<QuestShownLook, { object: string }>, id: bigint) {
  const states = content.registry.objects.get(look.object)?.components.states, says = Object.fromEntries((['open', 'lit'] as const).flatMap((name) => look[name] === undefined || states?.[name] === undefined ? [] : [[name, look[name]]]));
  return { id, kind: look.object.slice('object:'.length), definitionId: look.object, open: look.open === true, lit: look.lit === true, stateJson: JSON.stringify(says) };
}
/** The picture that `drawOverworldItem` takes. */
const itemArt = (art: OverworldArt, kind: string) => art.oreItems[kind] ?? art.groundItems[kind] ?? art.itemIcons[kind] ?? art.missingItem;
/** A thing can speak too: a gull, or a pair of boots. In its talk window stands its own picture, in whole pixels. */
export function drawOwnThing(context: CanvasRenderingContext2D, row: OwnRow, content: LiveContentState, art: OverworldArt, objects: Pick<LiveObjectPresentationCache, 'resolve'>, rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }): void {
  const look = lookOf<QuestShownLook>(row);
  const { asset, animation } = 'item' in look ? { asset: itemArt(art, look.item.slice('item:'.length)), animation: 'base' } : objects.resolve(content, objectOf(content, look, row.npcId)).sprite ?? { asset: null, animation: '' };
  drawThingPortrait(context, asset, animation, rect);
}
/** An item where a face would be. */
export function drawItemPortrait(context: CanvasRenderingContext2D, art: OverworldArt, kind: string, rect: Parameters<typeof drawThingPortrait>[3]): void { drawThingPortrait(context, itemArt(art, kind), 'base', rect); }
/** A thing where a face would be, as large as fits. */
function drawThingPortrait(context: CanvasRenderingContext2D, asset: ReturnType<typeof itemArt> | null, animation: string, rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }): void {
  const whole = asset === null || isLoadingArt(asset) ? null : selectAtlasFrame(asset.metadata, animation, 0);
  if (asset === null || whole === null) return;
  const cut = opaquePortraitFrame(asset, whole), fit = Math.min((rect.width - 4) / cut.width, (rect.height - 4) / cut.height), scale = fit < 1 ? fit : Math.floor(fit);
  const width = Math.round(cut.width * scale), height = Math.round(cut.height * scale);
  context.imageSmoothingEnabled = false;
  drawArt(context, asset.image, cut.x, cut.y, cut.width, cut.height, Math.round(rect.x + (rect.width - width) / 2), Math.round(rect.y + (rect.height - height) / 2), width, height);
}
/** Whether the pictures of all these are here. Those that are not are fetched. */
export function ownArtReady(looks: readonly QuestSceneLook[], content: LiveContentState, art: OverworldArt, objects: Pick<LiveObjectPresentationCache, 'resolve'>, clothes = wardrobeArt): boolean {
  const here = ({ kind, look }: QuestSceneLook): boolean => {
    if (kind === 'thing') return 'item' in look ? !isLoadingArt(itemArt(art, look.item.slice('item:'.length))) : objects.resolve(content, objectOf(content, look, 0n)).sprite?.asset !== null;
    const figure = outfitLook(look), { wardrobe } = clothes;
    if (figure === undefined) return true;
    if (wardrobe === undefined) { void clothes.load().catch(() => undefined); return false; }
    return lookSheets(figure, wardrobe).map((sheet) => clothes.has(sheet)).every(Boolean);
  };
  // Every one is asked for, not only the first that is missing.
  return looks.map(here).every(Boolean);
}

type Inputs = Pick<GameplayPainterInputs,
  'debugEntitiesHidden' | 'snapshot' | 'visible' | 'lightVisible' | 'collectLights' | 'pointLights' | 'projectedLight' | 'questMarkerForNpc' | 'questMarkerAnchors' | 'projectedWorldY' | 'enqueueWorldDepth' |
  'context' | 'art' | 'horseAnimationFrame' | 'cameraX' | 'cameraY' | 'scale' | 'nameplates' | 'drawSouthFacingReceiver' | 'objectPresentations'
> & { readonly spaceId: number; readonly rows: readonly OwnRow[] };
function buildEnqueueOwnShown(input: Inputs): void {
  const {
    debugEntitiesHidden, snapshot, visible, lightVisible, collectLights, pointLights, projectedLight, questMarkerForNpc, questMarkerAnchors, projectedWorldY, enqueueWorldDepth,
    context, art, horseAnimationFrame, cameraX, cameraY, scale, nameplates, drawSouthFacingReceiver, objectPresentations, spaceId, rows,
  } = input;
  if (debugEntitiesHidden) return;
  for (const row of rows) {
    if (row.spaceId !== spaceId) continue;
    const { x, y } = footOf(row), tie = `own:${row.npcId}`;
    if (row.kind === 'person') {
      if (!worldPointVisible(x, y, visible)) continue;
      const marker = questMarkerForNpc(snapshot, row.standsFor ?? row.npcId), figure = ownFigure(row);
      if (marker !== null) questMarkerAnchors.push({ x, y: projectedWorldY(x, y), kind: marker });
      nameplates.push({ id: `own:${row.npcId}`, x, y: projectedWorldY(x, y), name: row.name });
      enqueueWorldDepth(x, y, {
        footY: y, tie,
        draw: () => drawSouthFacingReceiver(x, y, () => { drawWorldResident(context, figure, x, y, row.facing as Direction, row.moving === true, horseAnimationFrame + Number(row.npcId % 19n), cameraX, cameraY, scale); }),
      }, y, 'south', humanoidShadowContactY(y));
      continue;
    }
    const look = lookOf<QuestShownLook>(row);
    if ('item' in look) {
      if (worldPointVisible(x, y, visible)) enqueueWorldDepth(x, y, { footY: y, tie, draw: () => { drawOverworldItem(context, art, look.item.slice('item:'.length), x, y - 4, 0, cameraX, cameraY, scale); } });
      continue;
    }
    const object = objectOf(snapshot.content, look, row.npcId);
    const inLight = collectLights && worldPointVisible(x, y, lightVisible);
    if (!inLight && !worldPointVisible(x, y, visible)) continue;
    const { sprite, light: emits } = objectPresentations.resolve(snapshot.content, object);
    if (inLight && emits !== null) {
      const light = placeablePointLight({ ...object, tileX: row.tileX, tileY: row.tileY }, snapshot.clock?.authorityTick ?? 0n, emits);
      if (light !== null) pointLights.push(projectedLight(light));
    }
    const asset = sprite?.asset;
    if (asset === null || asset === undefined || !worldPointVisible(x, y, visible)) continue;
    enqueueWorldDepth(x, y, {
      footY: y, tie,
      draw: () => drawSouthFacingReceiver(x, y, () => { drawAuthoredOverworldObject(context, asset, sprite!.animation, Math.floor(performance.now() / 125), x, y, cameraX, cameraY, scale, sprite!.scale); }),
    });
  }
}
export const enqueueOwnShown = profilePainterProducer('own-shown', buildEnqueueOwnShown);

/** The glints of things that can be used, over everything in the world. Says how many were drawn. */
export function drawOwnGlints(context: CanvasRenderingContext2D, rows: readonly OwnRow[], at: {
  readonly spaceId: number; readonly x: number; readonly y: number; readonly nowMs: number; readonly still: boolean;
  readonly cameraX: number; readonly cameraY: number; readonly scale: number; readonly projectedWorldY: (x: number, y: number) => number;
}): number {
  const size = glintSize(at.nowMs, at.still);
  if (size === 0) return 0;
  let drawn = 0;
  for (const row of rows) {
    if (!row.glint || row.spaceId !== at.spaceId) continue;
    const { x, y } = footOf(row);
    if (Math.hypot(x - at.x, y - at.y) > GLINT_TILES * 16) continue;
    drawSkillGlint(context, (x + 4 - at.cameraX) * at.scale, (at.projectedWorldY(x, y) - 14 - at.cameraY) * at.scale, at.scale, size, '#ffe9a8');
    drawn += 1;
  }
  return drawn;
}
