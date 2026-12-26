import { drawSpellPool } from '@orchard/engine/spell-lights';
import type { PointLight } from '@orchard/engine/lighting';
import { SHELF_VISIT, COVERED_SHELF, FIXED_UNITS_PER_PIXEL as UNIT, PLAYER_HITBOX_FOOT_OFFSET, TOWER_SHELF, TILE_SIZE_FIXED as TILE,
  positionCollides, roomHolds, shelfLock, type CollisionMap, type ContentRegistry, type Vec2Fixed } from '@orchard/sim';
import { drawWorldResident, npcLook } from './gameplay-residents.js';
import type { TownPerson, TownRecord, TownScene } from './town-law.js';

type Visitor = Pick<TownPerson, 'spaceId' | 'x' | 'y'>;
type ShelfScene = Pick<TownScene, 'context' | 'cameraX' | 'cameraY' | 'scale' | 'enqueue'> & {
  readonly light: (point: PointLight, y: number) => void;
};

/** A place for light only. Nothing is added to the list of residents or targets. */
export function wizardPlace(registry: ContentRegistry, map: CollisionMap, own: Vec2Fixed, people: Iterable<TownPerson>, players: Iterable<Visitor>) {
  const cellar = registry.spaces.get(TOWER_SHELF.space), room = cellar?.roomPlan?.rooms.find(part => part.id === SHELF_VISIT.room);
  if (!cellar || !room) return null;
  const here = (at: Visitor) => at.spaceId === cellar.spaceId && roomHolds(room, at.x / UNIT, at.y / UNIT);
  const wizard = registry.npcs.get(TOWER_SHELF.owner), present = [...people].filter(here);
  if (!wizard || present.some(person => String(person.id) === wizard.runtimeId)) return null;
  const occupied = [...present, ...[...players].filter(here)];
  const cx = Math.floor(own.x / TILE), cy = Math.floor((own.y - PLAYER_HITBOX_FOOT_OFFSET) / TILE);
  for (const [dx, dy] of [[2, 1], [-2, 1], [2, 0], [-2, 0], [1, 1], [-1, 1], [1, 0], [-1, 0], [0, 2], [0, -2]] as const) {
    const at = { x: (cx + dx + .5) * TILE, y: (cy + dy + .5) * TILE + PLAYER_HITBOX_FOOT_OFFSET };
    if (!roomHolds(room, at.x / UNIT, at.y / UNIT) || positionCollides(at, map)) continue;
    if (occupied.some(other => Math.hypot(at.x - other.x, at.y - other.y) < TILE)) continue;
    return { x: at.x / UNIT, y: at.y / UNIT, wizard };
  }
  return null;
}

// The cut, its bevel, and the same blue-violet light as the circle below.
const rune = ['....#....', '...###...', '..#.#.#..', '.#..#..#.', '#...#...#', '.#..#..#.', '..#.#.#..', '...###...', '..#.#.#..', '.#..#..#.', '....#....'];
function drawRune(scene: ShelfScene, x: number, y: number, lit: boolean, covered: boolean): void {
  const { context, scale } = scene;
  const left = Math.round((x - scene.cameraX - 4) * scale), top = Math.round((y - scene.cameraY - 5) * scale);
  const box = (x: number, y: number, w: number, h: number, colour: string) => {
    context.fillStyle = colour;
    context.fillRect(left + x * scale, top + y * scale, w * scale, h * scale);
  };
  context.save();
  box(-1, -1, 11, 13, '#2a1420');
  box(0, 0, 9, 11, '#241a4c');
  if (covered) {
    box(-1, 0, 11, 11, '#443484'); box(-1, 0, 11, 2, '#6c5cb8');
    box(0, 2, 1, 7, '#6c5cb8'); box(7, 4, 1, 7, '#241a4c');
    box(-1, 6, 11, 1, '#a090dc'); box(3, 5, 3, 3, '#a090dc'); box(4, 6, 1, 1, '#443484');
  } else {
    for (let pass = 0; pass < 2; pass++) rune.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) if (row[x] === '#') {
        if (pass === 0) box(x - 1, y - 1, 3, 3, lit ? '#4a5cc4' : '#241a4c');
        else box(x, y, 1, 1, lit ? '#a0e8f0' : '#a090dc');
      }
    });
    if (lit) {
      box(4, 2, 1, 7, '#e2f6f6');
      box(-3, 4, 2, 1, '#a090dc'); box(10, 4, 2, 1, '#a090dc');
    }
  }
  context.restore();
}

const iris = [160, 144, 220] as const;
const blue = [90, 160, 224] as const;
export function enqueueShelf(scene: ShelfScene, registry: ContentRegistry, hand: TownRecord | undefined, tick: number,
  map: CollisionMap, own: Vec2Fixed | undefined, people: Iterable<TownPerson>, players: Iterable<Visitor>): (() => void) | undefined {
  const { x, y } = TOWER_SHELF, stage = hand && shelfLock(hand.handGood) ? hand.handStage : '';
  const appearing = stage === 'appearing' || stage === 'speaking', lit = stage === 'marked' || appearing;
  const shine = (worldX: number, worldY: number, foot: number, strength: number) => scene.light({
    worldX, worldY, receiverDirectionWorldY: foot, radiusTiles: 3, color: { r: 108, g: 92, b: 184 },
    strengthPerMille: Math.round(1000 * strength), intensityPerMille: 1400, open: true,
  }, foot);
  if (lit) shine(x + 15, y - 15, y + 24, 1);
  scene.enqueue(x, y + 6, { footY: y + 6, elevationLayer: 0, depthPhase: 'entity', tie: TOWER_SHELF.id,
    draw: () => drawRune(scene, x + 15, y - 15, lit, stage === 'covered' || hand?.handGood === COVERED_SHELF) });
  if (!lit || !hand) return;
  const at = appearing && own ? wizardPlace(registry, map, own, people, players) : null;
  const opacity = stage !== 'appearing' ? 1 : Math.max(0, Math.min(1, (tick - Number(hand.handSinceTick)) / Number(hand.handDueTick - hand.handSinceTick)));
  // As with the travelling spells, the luminous strokes themselves shine through the room's shadow.
  const compose = () => {
    const { context, cameraX, cameraY, scale } = scene, camera = { x: cameraX, y: cameraY, scale };
    drawRune(scene, x + 15, y - 15, true, false);
    context.save(); context.globalCompositeOperation = 'lighter'; context.imageSmoothingEnabled = false;
    drawSpellPool(context, camera, { worldX: x + 15, worldY: y - 12, radiusTiles: 3, glow: 1, colour: blue }, 'glow');
    if (own) drawSpellPool(context, camera, { worldX: own.x / UNIT, worldY: own.y / UNIT - 16, radiusTiles: 2, glow: 1, colour: iris }, 'glow');
    if (at) {
      context.globalAlpha *= opacity;
      drawSpellPool(context, camera, { worldX: at.x, worldY: at.y - 12, radiusTiles: 3, glow: opacity, colour: iris }, 'glow');
    }
    context.restore();
  };
  if (!at || !own) return compose;
  shine(at.x, at.y - 12, at.y, opacity);
  scene.enqueue(at.x, at.y, { footY: at.y, tie: 'tower:appearance', depthPhase: 'entity', draw: () => {
    const { context, cameraX, cameraY, scale } = scene;
    context.save(); context.globalAlpha *= opacity;
    drawWorldResident(context, npcLook(at.wizard, 'standing'), at.x, at.y, at.x * UNIT > own.x ? 'left' : 'right', false, performance.now(), cameraX, cameraY, scale);
    context.restore();
  } });
  return compose;
}
