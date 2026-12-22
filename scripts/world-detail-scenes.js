/**
 * Indoor and underground scenes for the benchmark harness, built from the bundled game content:
 * `house` is a village cottage with its authored furniture, `cave` a generated delve room with its
 * creatures and ore, `dungeon` the same room behind dungeon walls.
 */
import { createEmptyMapDocument, migrateMapDocumentV2, ROGUE_ROOM_SIZE_TILES, generateRogueRoomLayout } from '@orchard/sim';
import { spaceTerrain } from '../packages/engine/src/space-terrain.js';
import { createLightOcclusionMap } from '../packages/engine/src/light-occlusion.js';
import { enqueueHearthInteriorFurniture, hearthInteriorPointLights } from '../packages/engine/src/hearth-interior-scene.js';
import { drawOverworldOreNode, drawOverworldRogueEnemy } from '../packages/engine/src/overworld-art.js';

export const SPACE_SCENES = new Set(['house', 'cave', 'dungeon']);
const COTTAGE = 65526;
const CAVE = { seed: 6, roomNumber: 1, roomKind: 'combat', theme: 'cave' };
const ENEMIES = ['skeleton', 'slime_big', 'cowling', 'skeleton_mage', 'slime_small', 'cowling_mage', 'flying_skull', 'slime_small_red'];
const ORES = ['ore_copper', 'ore_iron', 'ore_coal', 'ore_gold'];

function caveContents() {
  const layout = generateRogueRoomLayout(CAVE.seed, CAVE.roomNumber, CAVE.roomKind);
  const free = (x, y) => !layout.blocked[y * ROGUE_ROOM_SIZE_TILES + x] && !layout.elevations[y * ROGUE_ROOM_SIZE_TILES + x];
  const ores = [];
  for (let y = 3; y < ROGUE_ROOM_SIZE_TILES - 3; y++) for (let x = 3; x < ROGUE_ROOM_SIZE_TILES - 3; x++) {
    if (free(x, y) && !free(x, y - 1) && (x * 7 + y * 3) % 4 === 0) ores.push({ x: x * 16 + 8, y: (y + 1) * 16, kind: ORES[(x + y) % ORES.length] });
  }
  return { ores, enemies: layout.enemySpawns.map((at, i) => ({ x: at.tileX * 16 + 8, y: (at.tileY + 1) * 16, kind: ENEMIES[i % ENEMIES.length] })) };
}

export async function buildSpaceScene(id, { registry, computeProjectionMeta }) {
  const space = id !== 'house'
    ? { spaceId: id === 'cave' ? 60_001 : 60_002, name: 'cave', sizeTiles: ROGUE_ROOM_SIZE_TILES, generator: 'roguelike', environment: 'underground',
      ambient: { r: 86, g: 92, b: 106 }, weather: false, audioBed: 'cave', rogueRoom: { ...CAVE, theme: id } }
    : [...registry.spaces.values()].find(({ spaceId }) => spaceId === COTTAGE);
  const terrain = spaceTerrain(space, 1329809490, 30, registry);
  const records = migrateMapDocumentV2(createEmptyMapDocument({ id: `scene-${id}`, title: id, width: space.sizeTiles, height: space.sizeTiles }));
  const anchor = id === 'house' ? [19, 21.5] : [16, 18];
  const cave = id === 'house' ? null : caveContents();
  const enqueue = ({ context, art, cameraX, cameraY, scale, timeMs, enqueue: add }) => {
    if (id === 'house') enqueueHearthInteriorFurniture(context, art, registry, space.spaceId, cameraX, cameraY, scale, add);
    cave?.ores.forEach(({ x, y, kind }, i) => add(x, y, { footY: y, tie: `ore:${i}`,
      draw: () => drawOverworldOreNode(context, art, kind, x, y, cameraX, cameraY, scale) }));
    cave?.enemies.forEach(({ x, y, kind }, i) => add(x, y, { footY: y, tie: `enemy:${i}`,
      draw: () => drawOverworldRogueEnemy(context, art, kind, 'walk', x, y, ['down', 'left', 'right', 'up'][i % 4], true,
        Math.floor(timeMs / 125) + i, cameraX, cameraY, scale, i === 6) }));
  };
  const size = space.sizeTiles * 16;
  return {
    records, terrain, assetsReady: true, projectionMeta: computeProjectionMeta(terrain), initialFrameKey: `scene:${id}`,
    baseOcclusion: createLightOcclusionMap(terrain, [], [], []),
    islandId: id, label: `${id} (${space.name})`, sourceKind: 'space', worldPixelsX: size, worldPixelsY: size,
    anchorX: anchor[0] * 16, anchorY: anchor[1] * 16, scrollRadiusX: 48, scrollRadiusY: 48,
    fallbackEmitters: [], totalObjects: 0, islandObjects: cave ? cave.ores.length + cave.enemies.length : 0,
    ambient: space.ambient, background: { cave: '#241d25', dungeon: '#131827' }[id], enqueue,
    pointLights: (art, tick) => id === 'house' ? hearthInteriorPointLights(space.spaceId, registry, art, tick) : [],
  };
}
