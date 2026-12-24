import { drawAuthoredOverworldObject, drawOverworldItem, humanoidShadowContactY } from '@orchard/engine/overworld-art';
import { worldPointVisible } from '@orchard/engine/camera';
import { placeablePointLight } from '@orchard/engine/light-sources';
import { TILE_SIZE_FIXED, type Direction, type NpcOutfitContentDefinition } from '@orchard/sim';
import type { QuestShownLook } from '@orchard/sim/quest-engine';
import { outfitLook } from '@orchard/ui/wardrobe';
import type { QuestOwnShown } from '@orchard/world-bindings/types';
import type { GameplayPainterInputs } from './gameplay-painter-inputs.js';
import { drawWorldResident } from './gameplay-residents.js';
import { profilePainterProducer } from './painter-producer-profile.js';
import { drawSkillGlint } from './skill-presentation.js';
import type { WorldInteraction } from './world-interactions.js';

/**
 * People and things of a quest that only this player sees. Design: wiki `Roadmap/Private Scenes`, "Behind a curtain".
 * They are drawn like everybody else and never block the way: other players walk through them, so this one can too.
 */
export type OwnRow = Pick<QuestOwnShown, 'npcId' | 'kind' | 'spaceId' | 'tileX' | 'tileY' | 'facing' | 'name' | 'line' | 'look' | 'answers' | 'glint'> & { /** Only somebody in a scene walks. */ readonly moving?: boolean };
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
  const figure = row.kind === 'person' ? outfitLook(lookOf<NpcOutfitContentDefinition>(row)) : undefined;
  return figure === undefined ? undefined : { figure };
};
const footOf = ({ tileX, tileY }: OwnRow) => ({ x: tileX * 16 + 8, y: (tileY + 1) * 16 });

/** What the key does beside them. The world looks at all of it again. */
export function ownShownInteractions(rows: readonly OwnRow[], spaceId: number, interact: (row: OwnRow) => void): WorldInteraction<never>[] {
  return rows.flatMap((row) => row.spaceId !== spaceId || !row.answers ? [] : [{
    kind: 'own-shown', stableId: `own:${row.npcId}`, x: row.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2, y: (row.tileY + 1) * TILE_SIZE_FIXED, reachFixed: REACH,
    prompt: `[E] ${row.line ?? `Talk to ${row.name}`}\n${ONLY_YOU}`, activate: () => interact(row),
  }]);
}

/** A small star that comes and goes. It stands still for players who want no flashes or little movement. */
export function glintSize(nowMs: number, still: boolean): number {
  if (still) return 2;
  const beat = nowMs % 2_400;
  return beat > 900 ? 0 : 1 + Math.round(Math.sin(beat / 900 * Math.PI) * 2);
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
      const marker = questMarkerForNpc(snapshot, row.npcId), figure = ownFigure(row);
      if (marker !== null) questMarkerAnchors.push({ x, y: projectedWorldY(x, y), kind: marker });
      nameplates.push({ x, y: projectedWorldY(x, y), name: row.name });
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
    // What the quest says of the thing counts, and for the rest its own states: a torch burns unless it is said to be out.
    const states = snapshot.content.registry.objects.get(look.object)?.components.states, says = Object.fromEntries((['open', 'lit'] as const).flatMap((name) => look[name] === undefined || states?.[name] === undefined ? [] : [[name, look[name]]]));
    const kind = look.object.slice('object:'.length), object = { id: row.npcId, kind, definitionId: look.object, open: look.open === true, lit: look.lit === true, stateJson: JSON.stringify(says) };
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
