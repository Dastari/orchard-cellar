import type { WorldDepthItem } from '@orchard/engine/renderer';
import { delvePlanterMarks, FIXED_UNITS_PER_PIXEL } from '@orchard/sim';
import type { WorldNpc } from '@orchard/world-bindings/types';
import type { DelveGate } from './delve-gate.js';
import type { OverworldView } from './net/overworld-connection.js';

type Snapshot = Pick<OverworldView, 'rogueRun' | 'rogueRoomExits' | 'rogueEnemyProfiles' | 'npcs' | 'placeables' | 'delveWins'>;
export interface DelveGroundScene {
  readonly context: CanvasRenderingContext2D; readonly cameraX: number; readonly cameraY: number; readonly scale: number;
  /** The height of the ground at a point, and how far that lifts it on the screen. */
  readonly elevationAt: (x: number, y: number) => number; readonly projectionAt: (x: number, y: number) => number;
  /** Where an enemy is drawn now, in fixed units. */
  readonly standing: (npc: WorldNpc) => { readonly x: number; readonly y: number };
}
type Part = NonNullable<ReturnType<DelveGate['doorway']>>['gap'];

/** What a room is called on the ribbon, and how its map is painted: solid ground around a plain floor. */
export function delvePlace(theme: string): { readonly name: string; readonly floor: string; readonly rock: string } {
  return theme === 'volcanic' ? { name: 'Caldera', floor: '#5c3a36', rock: '#140c10' } : theme === 'dungeon' ? { name: 'Crypt', floor: '#3a4066', rock: '#0c0e18' }
    : { name: 'Cavern', floor: '#4e3a34', rock: '#120e12' };
}

/** The leader of the last room of an act, while it stands. */
export function delveGuardian(snapshot: Pick<Snapshot, 'rogueRun' | 'npcs' | 'rogueEnemyProfiles'>): WorldNpc | undefined {
  return snapshot.rogueRun?.roomKind !== 'boss' ? undefined
    : [...snapshot.npcs].find(npc => npc.health > 0 && snapshot.rogueEnemyProfiles.get(npc.id) !== undefined && npc.displayName.endsWith(' Guardian'));
}

/** Two pixels of the painting to one of the world. */
function lay(scene: DelveGroundScene, part: Part, worldX: number, worldY: number): void {
  const { context, cameraX, cameraY, scale } = scene, half = scale / 2, smooth = context.imageSmoothingEnabled;
  context.imageSmoothingEnabled = false;
  context.drawImage(part.canvas, Math.round((worldX - cameraX) * scale - part.x * half), Math.round((worldY - cameraY) * scale - part.y * half), part.canvas.width * half, part.canvas.height * half);
  context.imageSmoothingEnabled = smooth;
}
/** What the Delve lays into a room: the gaps in the wall with the light that falls through them, and the glowing ground
 * a guardian stands on. Light lies on the floor, under everybody. */
export function delveGroundItems(gate: Pick<DelveGate, 'doorway' | 'guardianGround' | 'actOf' | 'kindOf'>, snapshot: Snapshot, scene: DelveGroundScene): WorldDepthItem[] {
  const { rogueRun: run } = snapshot, items: WorldDepthItem[] = [];
  if (run === null) return items;
  const act = gate.actOf(run.theme), floor = (x: number, y: number, tie: string, part: Part): void => {
    items.push({ footY: y - scene.projectionAt(x, y), elevationLayer: scene.elevationAt(x, y), depthPhase: 'surface', tie, draw: () => lay(scene, part, x, y - scene.projectionAt(x, y)) });
  };
  for (const exit of snapshot.rogueRoomExits) {
    const side = exit.direction === 'east' || exit.direction === 'west' ? exit.direction : 'north', picture = gate.doorway(act, gate.kindOf(exit.destinationKind), side);
    if (picture === null) continue;
    const x = exit.tileX * 16 + 8, y = exit.tileY * 16 + 8;
    floor(x, y, `delve-light:${exit.slot}`, picture.light);
    // Its foot is the upper edge of the tile, so whoever walks in stands before it.
    items.push({ footY: y - 8 - scene.projectionAt(x, y), elevationLayer: scene.elevationAt(x, y), depthPhase: 'entity', tie: `delve-door:${exit.slot}`, draw: () => lay(scene, picture.gap, x, y - scene.projectionAt(x, y)) });
  }
  const guardian = delveGuardian(snapshot), ring = guardian === undefined ? null : gate.guardianGround(act);
  if (guardian !== undefined && ring !== null) { const at = scene.standing(guardian); floor(at.x / FIXED_UNITS_PER_PIXEL, at.y / FIXED_UNITS_PER_PIXEL, 'delve-guardian', ring); }
  return items;
}

/** Lays the light of a room without lamps over everything above its upper edge. */
export function shadeAboveRoom(context: CanvasRenderingContext2D, light: { readonly r: number; readonly g: number; readonly b: number }, cameraX: number, cameraY: number, width: number, scale: number): void {
  context.save(); context.globalCompositeOperation = 'multiply'; context.fillStyle = `rgb(${light.r} ${light.g} ${light.b})`;
  context.fillRect(Math.round(-cameraX * scale), 0, width * scale, Math.round(-cameraY * scale)); context.restore();
}

/** Rows of studs above the foot of the urn: its rim first, then its body. */
const PLANTER = 'delver_memorial_planter', MARKS_IN_A_ROW = 4, MARK_ROWS = [8, 5, 3] as const;
/** One small gold stud on the urn for every win after the first. */
export function delvePlanterItems(snapshot: Snapshot, scene: DelveGroundScene): WorldDepthItem[] {
  const items: WorldDepthItem[] = [];
  if (snapshot.delveWins.size === 0) return items;
  for (const planter of snapshot.placeables) {
    if (planter.kind !== PLANTER || planter.carriedBy !== undefined) continue;
    const marks = delvePlanterMarks(snapshot.delveWins.get(planter.placedBy.toHexString()) ?? 0);
    if (marks === 0) continue;
    const x = planter.tileX * 16 + 8, y = (planter.tileY + 1) * 16, lift = scene.projectionAt(x, y);
    items.push({ footY: y - lift + .01, elevationLayer: scene.elevationAt(x, y), depthPhase: 'entity', tie: `delve-planter:${planter.id}`, draw: () => studs(scene, marks, x, y - lift) });
  }
  return items;
}
function studs({ context, cameraX, cameraY, scale }: DelveGroundScene, marks: number, x: number, foot: number): void {
  const fill = context.fillStyle, dot = Math.max(1, Math.round(scale)), half = Math.max(1, Math.round(scale / 2));
  for (let mark = 0; mark < marks; mark += 1) {
    const row = Math.floor(mark / MARKS_IN_A_ROW), wide = Math.min(MARKS_IN_A_ROW, marks - row * MARKS_IN_A_ROW);
    const left = Math.round((x - cameraX) * scale + (mark % MARKS_IN_A_ROW - (wide - 1) / 2) * dot * 1.5 - dot / 2), top = Math.round((foot - (MARK_ROWS[row] ?? 3) - cameraY) * scale);
    context.fillStyle = '#8a5a14'; context.fillRect(left, top, dot, dot);
    context.fillStyle = '#ffd96a'; context.fillRect(left, top, dot, half);
  }
  context.fillStyle = fill;
}
