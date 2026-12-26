import type { SpaceDefinition } from '@orchard/sim';
import type { TerrainArray } from '@orchard/engine/terrain-sampling';
import { delvePlace } from './delve-ground.js';

/** Floor and solid ground, from the colours of the Art Bible: LOAM, CAVE and BASALT. */
const ROOF = { floor: '#74492f', rock: '#0d0c18' }, STONE = { floor: '#564760', rock: '#120e1e' };

/** How the round map paints a place under a roof or under the ground, or null where the land has its own colours. Every
 * cell of a room is stored as meadow, and what lies past its edge as sea, so the walls tell what is floor. Of an `unmapped` place it shows nothing. */
export function roomMap(space: Pick<SpaceDefinition, 'environment' | 'rogueRoom' | 'sizeTiles'>,
  terrain: Pick<TerrainArray, 'width' | 'height' | 'blocked'>, unmapped = false): { readonly name: string; readonly color: (tileX: number, tileY: number) => string } | null {
  if (space.rogueRoom !== undefined) {
    const { name, floor, rock } = delvePlace(space.rogueRoom.theme);
    return { name, color: (x, y) => Math.min(x, y) < 0 || Math.max(x, y) >= space.sizeTiles ? rock : floor };
  }
  if (space.environment === 'outdoor') return null;
  const { floor, rock } = space.environment === 'indoor' ? ROOF : STONE;
  if (unmapped) return { name: `${space.environment}:unmapped`, color: () => rock };
  return { name: space.environment, color: (x, y) =>
    x < 0 || y < 0 || x >= terrain.width || y >= terrain.height || terrain.blocked[y * terrain.width + x] !== 0 ? rock : floor };
}
