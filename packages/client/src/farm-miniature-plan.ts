import { runtimeCropDefinition, type ContentRegistry } from '@orchard/sim';
import { machineCatalogue } from '@orchard/sim/automation';
import { connectedObjectCatalogue, connectedObjectDefinitionFamily, connectedObjectIndex, connectedObjectResolvedFrame, type ConnectedObjectCell } from '@orchard/sim/connected-objects';
import { resolveObjectDefinitionAppearance } from '@orchard/sim/content/object-archetype';
import { decodeFarmSnapshot } from '@orchard/sim/farm-snapshot';
import type { ResourceVisualState } from '@orchard/sim/resource-visual-state';
import type { Rail } from '@orchard/sim/railway';
import type { MiniatureRole } from '@orchard/engine/farm-miniature-pixels';
import { treeArtName } from '@orchard/engine/tree-art';
import machineMapping from '../../assets/props/automation_mapping.json' with { type: 'json' };
import { trackGroup } from './rail-render.js';

/** Which drawing of the game stands where in the small picture of a farm. Without a canvas, so the review pictures use it too. */
export interface FarmPiece {
  readonly asset: string; readonly animation: string; readonly frame: number;
  readonly role: MiniatureRole;
  /** Tile on the farm's land. */
  readonly x: number; readonly y: number;
  /** The point of the drawing that stands in the middle of the tile's foot line; without it the anchor of the asset. */
  readonly anchor?: readonly [number, number];
}
export interface FarmPlan {
  readonly pieces: readonly FarmPiece[];
  /** Tiles of dug soil, `y * 32 + x`. */
  readonly soil: ReadonlySet<number>;
  /** Tiles where something shines at night, the brightest first. */
  readonly lights: readonly { readonly x: number; readonly y: number }[];
}
export const FARM_TILES = 32, FARM_GATE_X = 16, FARM_TENT = { x: 16, y: 7 } as const;
const MOST_LIGHTS = 3;
type ResourceArt = Readonly<Record<string, string>>;
/** Content names of trees and rocks whose drawing has another name. */
const RESOURCE_ART: ResourceArt = {
  tree_oak: 'tree_cf_oak_mature', tree_spruce: 'tree_cf_spruce_mature', tree_birch: 'tree_cf_birch_mature', tree_palm: 'tree_cf_palm_mature', tree_acacia: 'tree_cf_acacia_mature',
  tree_apple: 'tree_cf_apple_fruiting', tree_pear: 'tree_cf_pear_fruiting', tree_peach: 'tree_cf_peach_fruiting', tree_cherry: 'tree_cf_cherry_fruiting',
};
const FRUIT = new Set(['tree_apple', 'tree_pear', 'tree_peach', 'tree_cherry']);
interface MachineArt { readonly asset: string; readonly idle: string; readonly rootCenter: readonly number[] }
const MACHINES: Readonly<Record<string, Readonly<Record<string, MachineArt>>>> = machineMapping;

/** `resourceArt` names the drawing of a resource where the table above does not: the game asks its own art. */
export function farmMiniaturePlan(layout: string, registry: ContentRegistry, resourceArt: (asset: string) => string | null = () => null): FarmPlan | null {
  const things = decodeFarmSnapshot(layout);
  // Land with nothing on it but its wild trees is still a tent in the grass.
  if (things.every(({ look }) => look.startsWith('resource:'))) return null;
  const pieces: FarmPiece[] = [], soil = new Set<number>(), lights: { x: number; y: number; strength: number }[] = [];
  const catalogue = connectedObjectCatalogue(registry.tilesets), machines = machineCatalogue(registry);
  const fence = registry.objects.get('object:fence'), fenceFamily = connectedObjectDefinitionFamily(fence, catalogue);
  const cells: ConnectedObjectCell[] = [];
  const cell = (family: ConnectedObjectCell['family'], x: number, y: number, definition = fence): ConnectedObjectCell => ({ tileX: x, tileY: y, elevation: 0, space: 0, family, ...(definition === undefined ? {} : { definition }) });
  const connected: ConnectedObjectCell[] = [];
  if (fenceFamily !== null) for (let i = 0; i < FARM_TILES; i += 1) {
    connected.push(cell(fenceFamily, i, 0));
    if (i !== FARM_GATE_X) connected.push(cell(fenceFamily, i, FARM_TILES - 1));
    if (i > 0 && i < FARM_TILES - 1) connected.push(cell(fenceFamily, 0, i), cell(fenceFamily, FARM_TILES - 1, i));
  }
  for (const { look, x, y } of things) {
    if (look === 'soil') { soil.add(y * FARM_TILES + x); continue; }
    const colon = look.indexOf(':'), kind = colon < 0 ? look.split('/')[0]! : look.slice(0, colon), [name = '', state = ''] = look.slice((colon < 0 ? kind.length : colon) + 1).split('/');
    if (kind === 'crop') pieces.push({ asset: runtimeCropDefinition(registry, name)?.assetKey ?? `crop_cf_${name}`, animation: 'base', frame: Number(state) || 0, role: 'crop', x, y });
    else if (kind === 'object') {
      const definition = registry.objects.get(`object:${name}`);
      if (definition === undefined) continue;
      const family = connectedObjectDefinitionFamily(definition, catalogue);
      if (family !== null && name !== 'fence_gate') { connected.push(cell(family, x, y, definition)); continue; }
      if (family !== null) cells.push(cell(family, x, y, definition));
      const lit = state !== 'off', { sprite, light, collision } = resolveObjectDefinitionAppearance(definition, { open: false, lit });
      if (sprite === null) continue;
      const large = (collision?.footprint.length ?? 1) * (collision?.footprint[0]?.length ?? 1) >= 6;
      pieces.push({ asset: sprite.asset, animation: sprite.animation, frame: 0, role: name === 'fence_gate' ? 'fence' : large ? 'building' : 'thing', x, y });
      if (light !== null && lit) lights.push({ x, y, strength: large ? 1 : 0 });
    } else if (kind === 'resource') {
      const visual = registry.resources.get(`resource:${name}`)?.visual;
      if (visual === undefined) continue;
      const asset = resourceAsset(visual, state as ResourceVisualState, resourceArt);
      if (asset !== null) pieces.push({ asset, animation: 'base', frame: 0, role: visual.kind === 'tree' ? 'tree' : 'thing', x, y });
    } else if (kind === 'machine') {
      const own = machines.machines.get(name)?.definition.look, art = MACHINES[name]?.[state];
      if (art !== undefined) pieces.push({ asset: art.asset, animation: art.idle, frame: 0, role: /belt|shaft/u.test(name) ? 'flat' : 'thing', x, y, anchor: [art.rootCenter[0]!, art.rootCenter[1]! + 8] });
      else if (own !== undefined) pieces.push({ asset: own.asset, animation: `idle_${state}`, frame: 0, role: 'thing', x, y });
    } else if (kind === 'rail') {
      const [asset, animation] = trackGroup({ links: name.split('-'), branch: state === '1' ? 1 : 0 } as unknown as Rail);
      pieces.push({ asset, animation, frame: 0, role: 'flat', x, y, anchor: [8, 16] });
    }
  }
  const mask = connectedObjectIndex([...connected, ...cells], catalogue);
  for (const at of connected) {
    const frame = connectedObjectResolvedFrame(at.family, mask(at), catalogue);
    if (frame !== null) pieces.push({ asset: frame.assetId, animation: 'base', frame: frame.frame, role: /fence|wall|hedge/u.test(at.definition?.id ?? '') ? 'fence' : 'flat', x: at.tileX, y: at.tileY });
  }
  pieces.push({ asset: 'prop_cf_homestead_tent_large', animation: 'base', frame: 0, role: 'building', x: FARM_TENT.x, y: FARM_TENT.y - 1 });
  // What lies on the ground first, then from the back to the front.
  pieces.sort((a, b) => Number(b.role === 'flat') - Number(a.role === 'flat') || a.y - b.y || a.x - b.x);
  lights.sort((a, b) => b.strength - a.strength);
  return { pieces, soil, lights: [FARM_TENT, ...lights].slice(0, MOST_LIGHTS).map(({ x, y }) => ({ x, y })) };
}
function resourceAsset(visual: { readonly asset: string; readonly states?: Readonly<Partial<Record<'small' | 'medium' | 'depleted' | 'depletedSmall' | 'depletedMedium', readonly [string, number]>>> }, state: ResourceVisualState, art: (asset: string) => string | null): string | null {
  const named = (asset: string) => RESOURCE_ART[asset] ?? art(asset);
  if (state === 'fruitless' && FRUIT.has(visual.asset)) return treeArtName(visual.asset, 'big');
  if (state === 'mature' || state === 'fruitless') return named(visual.asset);
  const { states } = visual, chosen = state === 'small' ? states?.small : state === 'medium' ? states?.medium
    : state === 'depleted_small' ? states?.depletedSmall ?? states?.depleted : state === 'depleted_medium' ? states?.depletedMedium ?? states?.depleted : states?.depleted;
  return chosen === undefined ? null : named(chosen[0]);
}
