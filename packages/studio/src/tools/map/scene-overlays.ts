/** What a scene of a quest lays over its place on the map: its dark, its doors of light, and the ways people walk. */
import { terrainProjectedDepthAtFoot } from '@orchard/engine';
import { createPortalView, PORTAL_MIDDLE, PORTAL_SIZE, type PortalArt } from '@orchard/engine/portal-art';
import { TILE_SIZE_PIXELS } from '@orchard/sim';
import type { SceneStill } from '../quests/scene-play.js';
import type { ScenePlace } from '../quests/scene-way.js';
import { clipPaintSide, paintTileCorner, type PaintView } from './paint-overlays.js';
import { PAINT_MARKS } from './spatial-colours.js';

export interface SceneWalk { readonly from: ScenePlace; readonly to: ScenePlace; readonly chosen: boolean }
const PORTAL_IDS = 9_000;
/** The colour of a scene's dark, as the night of the game has it. */
const NIGHT = [22, 26, 58] as const;

/** The dark of the scene lies over everything but what gives light. */
export function drawSceneDusk(context: CanvasRenderingContext2D, { viewport: bounds, camera, terrain }: PaintView, still: SceneStill, canvas: HTMLCanvasElement): void {
  const share = 1 - still.light / 100; if (share <= .01) return; const part = 4, width = Math.max(1, Math.ceil(bounds.width / part)), height = Math.max(1, Math.ceil(bounds.height / part)); if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  const ink = canvas.getContext('2d')!, tone = NIGHT.map(value => Math.round(255 + (value - 255) * share)); ink.globalCompositeOperation = 'source-over'; ink.fillStyle = `rgb(${tone.join()})`; ink.fillRect(0, 0, width, height); ink.globalCompositeOperation = 'lighter';
  const shine = (tileX: number, tileY: number, up: number, tiles: number, colour: string) => { const x = (tileX + .5) * TILE_SIZE_PIXELS, foot = (tileY + 1) * TILE_SIZE_PIXELS, lift = terrain ? terrainProjectedDepthAtFoot(terrain, x, foot - 2) : 0, cx = (x - camera.x) * camera.zoom / part, cy = (foot - up - lift - camera.y) * camera.zoom / part, r = tiles * TILE_SIZE_PIXELS * camera.zoom / part, glow = ink.createRadialGradient(cx, cy, 0, cx, cy, r); glow.addColorStop(0, `rgba(${colour},${.85 * share})`); glow.addColorStop(.45, `rgba(${colour},${.4 * share})`); glow.addColorStop(1, `rgba(${colour},0)`); ink.fillStyle = glow; ink.fillRect(0, 0, width, height); };
  for (const { entry, tileX, tileY, lit } of still.figures) if (lit && entry.kind === 'thing') shine(tileX, tileY, 20, 5, '255,214,150'); for (const { tileX, tileY } of still.doors) shine(tileX, tileY, PORTAL_MIDDLE, 5.5, '190,240,235');
  context.save(); context.globalCompositeOperation = 'multiply'; context.imageSmoothingEnabled = true; context.drawImage(canvas, 0, 0, width, height, bounds.x, bounds.y, bounds.width, bounds.height); context.restore();
}

export function drawSceneDoor(context: CanvasRenderingContext2D, { camera, terrain }: PaintView, door: SceneStill['doors'][number], index: number, portals: PortalArt): void {
  // The page can jump about in time, so a door is painted for the very moment that is shown.
  const view = createPortalView(PORTAL_IDS + index), x = (door.tileX + .5) * TILE_SIZE_PIXELS, y = (door.tileY + 1) * TILE_SIZE_PIXELS - 2, lift = terrain ? terrainProjectedDepthAtFoot(terrain, x, y) : 0; Object.assign(view, { tick: door.age, begun: -100, opened: 0, closes: door.age + door.left }); portals.clear(); portals.beginFrame();
  const canvas = portals.door(view, camera.zoom > 1 ? 2 : 1); if (!canvas) return; context.save(); context.imageSmoothingEnabled = false; context.drawImage(canvas, Math.round((x - camera.x - PORTAL_SIZE.footX) * camera.zoom), Math.round((y - lift - camera.y - PORTAL_SIZE.footY) * camera.zoom), PORTAL_SIZE.width * camera.zoom, PORTAL_SIZE.height * camera.zoom); context.restore();
}

/** Footprints from where somebody stands to where they go. */
export function drawSceneWay(context: CanvasRenderingContext2D, view: PaintView, { from, to, chosen }: SceneWalk): void {
  const middle = (at: ScenePlace) => { const { x, y, size } = paintTileCorner(view, at.tileX, at.tileY); return { x: x + size / 2, y: y + size * .7 }; }, a = middle(from), b = middle(to), long = Math.hypot(b.x - a.x, b.y - a.y); if (long < 4) return; const ux = (b.x - a.x) / long, uy = (b.y - a.y) / long, size = chosen ? 4 : 3;
  clipPaintSide(context, view.viewport, () => {
    for (const [grow, ink] of [[2, PAINT_MARKS.hand.shade], [0, chosen ? PAINT_MARKS.raise.line : PAINT_MARKS.hand.line]] as const) {
      context.fillStyle = ink; for (let at = 14; at < long - 16; at += 13) { const x = Math.round(a.x + ux * at), y = Math.round(a.y + uy * at); context.fillRect(x - size / 2 - grow, y - size / 2 - grow, size + grow * 2, size + grow * 2); }
      const tip = size * 2.6 + grow, back = tip * 1.1; context.beginPath(); context.moveTo(b.x + ux * grow, b.y + uy * grow); context.lineTo(b.x - ux * back - uy * tip * .8, b.y - uy * back + ux * tip * .8); context.lineTo(b.x - ux * back + uy * tip * .8, b.y - uy * back - ux * tip * .8); context.closePath(); context.fill();
    }
  });
}

/** Whoever is not there in this moment is drawn faintly. */
export function drawSceneFaint(context: CanvasRenderingContext2D, faint: boolean, draw: () => void): void { context.save(); if (faint) context.globalAlpha = .5; draw(); context.restore(); }
