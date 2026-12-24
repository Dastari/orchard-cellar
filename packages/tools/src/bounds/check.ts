/** Compares `packages/assets/content/object-bounds.json` with the drawings and with the objects that need it. */
import {
  JOIN_BOUNDS, LOW_OBJECTS, OBJECT_BOUNDS, OBJECT_BOUNDS_KINDS, bootstrapContentRegistry, connectedObjectCatalogue, connectedObjectDefinitionFamily,
  FIXED_UNITS_PER_PIXEL, HANG_POINTS, hearthFurnitureShapeForPlaceable, objectBounds, objectBoundsForKind, runtimeResourceObstacle,
  STAND_IN, type ContentRegistry, type FootBox, type ObjectBounds, type StandIn,
} from '@orchard/sim';
import { NATURAL_OBJECT_ASSET_ALIASES, isNaturalObjectProjection } from '@orchard/sim/content/natural-object';
import machineDrawings from '../../../assets/props/automation_mapping.json' with { type: 'json' };
import { framesForAsset } from '../assets/pixels.js';
import { SpritePixels, drawnFoot, type DrawnFoot } from './pixels.js';

/** A player's box, from their own foot line: 8 wide, 12 to 6 above it. */
const HALF = 4, HEAD = 12, SOLE = 6;
/** How far a foot area may differ from the drawing before it reads as an invisible wall or as a hole. */
export const FIT_PIXELS = 4;
/** The tallest thing an arrow or a spell passes over. An arrow leaves the bow 16 above the anchor. */
export const LOW_PIXELS = 18;

/** Rules a foot area must meet whatever the drawing looks like. */
export function boundsRuleProblems(name: string, bounds: ObjectBounds): readonly string[] {
  const problems: string[] = [];
  if (!Number.isInteger(bounds.line)) problems.push(`${name}: states no depth line`);
  if (bounds.feet.length === 0) problems.push(`${name}: has no foot area; leave it out if nothing stands on the ground`);
  for (const [left, top, right, bottom] of bounds.feet) {
    const box = `[${left}, ${top}, ${right}, ${bottom}]`;
    if (left >= right || top >= bottom) { problems.push(`${name}: ${box} is empty`); continue; }
    if (bounds.flat === true) continue;
    // North of the box a player's foot line is at most top + SOLE; south of it at least bottom + HEAD.
    if (top + SOLE >= bounds.line) problems.push(`${name}: a player north of ${box} is drawn in front of it; its top must be at most ${bounds.line - SOLE - 1}`);
    if (bottom + HEAD < bounds.line) problems.push(`${name}: a player south of ${box} is drawn behind it; its bottom must be at least ${bounds.line - HEAD}`);
  }
  for (const [left, top, right, bottom] of bounds.under ?? []) {
    const box = `[${left}, ${top}, ${right}, ${bottom}]`;
    if (left >= right || top >= bottom) problems.push(`${name}: the part above, ${box}, is empty`);
    else if (bottom > bounds.line - HEAD) problems.push(`${name}: the part above, ${box}, reaches down to people's feet`);
    else if (bounds.feet.some(foot => foot[0] < right - HALF && foot[2] > left + HALF)) problems.push(`${name}: the ground under ${box} is blocked`);
  }
  for (const [side, from, to] of bounds.use ?? []) {
    const reach = useReach(bounds.feet, side, from, to);
    if (reach > FIT_PIXELS) problems.push(`${name}: its ${side} side (${from} to ${to}) is blocked; a player stops ${reach} px short of it`);
  }
  return problems;
}
/** The farthest a player is kept from the side they use, compared with the nearest box they could stand against. */
function useReach(feet: readonly FootBox[], side: 'north' | 'east' | 'south' | 'west', from: number, to: number): number {
  const vertical = side === 'north' || side === 'south', sign = side === 'south' || side === 'east' ? 1 : -1, stops: number[] = [];
  const half = vertical ? HALF : (HEAD - SOLE) / 2;
  for (let at = from; at <= to; at += 1) {
    const met = feet.filter(([left, top, right, bottom]) => (vertical ? at + half > left && at - half < right : at + half > top && at - half < bottom));
    if (met.length === 0) continue;
    stops.push(Math.max(...met.map(([left, top, right, bottom]) => sign * (side === 'south' ? bottom : side === 'north' ? top : side === 'east' ? right : left))));
  }
  return stops.length === 0 ? Infinity : Math.max(...stops) - Math.min(...stops);
}
/** Where a foot area and the lowest rows of its drawing disagree. */
export function boundsFitProblems(name: string, bounds: ObjectBounds, foot: DrawnFoot): readonly string[] {
  if (bounds.flat === true || bounds.differs !== undefined) return [];
  const left = Math.min(...bounds.feet.map(box => box[0])), top = Math.min(...bounds.feet.map(box => box[1]));
  const right = Math.max(...bounds.feet.map(box => box[2])), bottom = Math.max(...bounds.feet.map(box => box[3]));
  const problems: string[] = [];
  if (left < foot.body.left - FIT_PIXELS || right > foot.body.right + FIT_PIXELS) problems.push(`${name}: the foot area ${left}..${right} is wider than the drawing ${foot.body.left}..${foot.body.right}`);
  if (left > foot.left + FIT_PIXELS || right < foot.right - FIT_PIXELS) problems.push(`${name}: the foot area ${left}..${right} leaves part of the drawn foot ${foot.left}..${foot.right} open`);
  if (Math.abs(bottom - foot.bottom) > FIT_PIXELS) problems.push(`${name}: the foot area ends at ${bottom}, the drawing stands at ${foot.bottom}`);
  if (top < foot.body.top) problems.push(`${name}: the foot area starts at ${top}, above the drawing at ${foot.body.top}`);
  return problems;
}
/** Fruit hangs in front of leaves, on every drawing of its tree. */
export function hangProblems(name: string, bounds: ObjectBounds, pictures: SpritePixels): readonly string[] {
  if (bounds.hang === undefined) return [];
  const source = pictures.source(name), drawings = source === null ? [] : Object.keys(framesForAsset(source)), listed = Object.keys(bounds.hang);
  if (drawings.join() !== listed.join()) return [`${name}: fruit hangs on the drawings ${listed.join(', ')}, but there are ${drawings.join(', ')}`];
  return listed.flatMap(drawing => {
    const points = bounds.hang![drawing]!, frame = pictures.frame({ asset: name, animation: drawing, frame: 0 })!, problems: string[] = [];
    if (points.length !== HANG_POINTS) problems.push(`${name} ${drawing}: ${points.length} points for fruit; ${HANG_POINTS} are needed`);
    for (const [x, y] of points) {
      const at = (px: number, py: number) => frame.rgba[(Math.round((py + frame.anchor[1]) * frame.density) * frame.width + Math.round((px + frame.anchor[0]) * frame.density)) * 4 + 3] ?? 0;
      if (y > bounds.line - SOLE - HEAD || [[0, 0], [-3, 4], [3, 4], [0, 8]].some(([dx, dy]) => at(x + dx!, y + dy!) < 200)) problems.push(`${name} ${drawing}: fruit at ${x}, ${y} hangs in the air`);
    }
    return problems;
  });
}
/** Trees and rocks collide by their own rows; the drawings of every stage must state the same ground. */
export function resourceBoundsProblems(registry: ContentRegistry): readonly string[] {
  return [...registry.resources.values()].flatMap(({ id, visual, retired }) => {
    if (retired === true || visual.kind !== 'tree') return [];
    const solid = runtimeResourceObstacle(registry, { kind: id.slice('resource:'.length) }, 0, 0);
    if (solid === null) return [`${id}: a tree that blocks nothing`];
    const blocked = [solid.left / FIXED_UNITS_PER_PIXEL - 8, solid.top / FIXED_UNITS_PER_PIXEL - 16, solid.right / FIXED_UNITS_PER_PIXEL - 7, solid.bottom / FIXED_UNITS_PER_PIXEL - 15];
    const standing = Object.entries(visual.states ?? {}).flatMap(([state, drawing]) => (state.startsWith('depleted') || !drawing ? [] : [(drawing as readonly [string, number])[0]]));
    const grown = visual.asset === 'tree_ashwood' ? 'resource_cf_hearth_ashwood' : (NATURAL_OBJECT_ASSET_ALIASES as Readonly<Record<string, string>>)[visual.asset] ?? visual.asset;
    return [grown, ...standing].flatMap(asset => {
      const bounds = objectBounds(asset);
      if (bounds === null) return [`${id}: ${asset} has no entry in object-bounds.json`];
      return bounds.feet.length === 1 && bounds.feet[0]!.every((edge, side) => Math.abs(edge - blocked[side]!) <= 1) ? []
        : [`${id}: ${asset} states the feet [${bounds.feet.join('] [')}], but the tree blocks [${blocked.join(', ')}]`];
    });
  });
}
/** A plant to stand in: two halves with room for feet between their foot lines, and leaves over all of that room. */
export function standInProblems(name: string, { area: [left, top, right, bottom] }: StandIn, front: DrawnFoot | null, back: DrawnFoot | null): readonly string[] {
  if (!name.endsWith('_front') || front === null || back === null) return [`${name}: a plant to stand in needs the drawings ..._front and ..._back`];
  const problems: string[] = [], box = `[${left}, ${top}, ${right}, ${bottom}]`;
  // The half behind is placed one tile further north, so it is drawn before everybody whose foot line lies above -16.
  if (left >= right || top >= bottom || top <= -16 || bottom > 0) problems.push(`${name}: ${box} must lie between the two halves, from -15 to 0`);
  if (left - HALF < front.body.left - FIT_PIXELS || right + HALF > front.body.right + FIT_PIXELS) problems.push(`${name}: somebody at the edge of ${box} stands outside the drawing ${front.body.left}..${front.body.right}`);
  if (objectBounds(name) !== null) problems.push(`${name}: a plant to stand in blocks nothing, so it has no feet`);
  return problems;
}
/** Solid objects of the content registry that state no foot area. */
export function objectsWithoutBounds(registry: ContentRegistry): readonly string[] {
  const catalogue = connectedObjectCatalogue(registry.tilesets), problems: string[] = [];
  for (const definition of registry.objects.values()) {
    const asset = definition.components.sprite?.asset;
    if (definition.retired || asset === undefined || definition.components.collision?.blocksMovement !== true || isNaturalObjectProjection(definition)) continue;
    const kind = definition.id.slice('object:'.length);
    if (hearthFurnitureShapeForPlaceable(registry, { kind, definitionId: definition.id }) !== null) continue;
    const family = connectedObjectDefinitionFamily(definition, catalogue);
    if (family !== null && JOIN_BOUNDS[family] !== undefined) continue;
    if (objectBounds(asset) === null) problems.push(`${definition.id}: blocks movement, but ${asset} has no entry in object-bounds.json`);
  }
  const landmarks = new Set([...registry.spaces.values()].flatMap(space => (space.decorationCollision ?? []).flatMap(([medium, , , , , ...kinds]) => ((medium & 1) === 0 ? [] : kinds))));
  // A landmark fence takes the shape of the wooden fence family.
  for (const kind of landmarks) if (kind !== 'farm_fence' && objectBoundsForKind(kind) === null) problems.push(`${kind}: a solid landmark without an entry in object-bounds.json`);
  return problems;
}
/** Every drawing a workshop machine has: its row's own look, or one for each direction from before rows had one. */
export function machineDrawingNames(registry: ContentRegistry): ReadonlyMap<string, readonly string[]> {
  const older = machineDrawings as Readonly<Record<string, Readonly<Record<string, { readonly asset: string }>>>>;
  return new Map([...registry.machines.values()].filter(({ retired }) => retired !== true).map(({ id, look }) => (
    [id, look ? [look.asset] : [...new Set(Object.values(older[id.slice('machine:'.length)] ?? {}).map(({ asset }) => asset))]])));
}
/** Machines that stand up from their tile and state no foot area, so the game would draw them flat under everybody. */
export function machinesWithoutBounds(registry: ContentRegistry, pictures: SpritePixels): readonly string[] {
  return [...machineDrawingNames(registry)].flatMap(([id, assets]) => (assets.length === 0 ? [`${id}: has no drawing`] : assets.flatMap(asset => {
    const frame = pictures.frame({ asset, animation: 'base', frame: 0 }), foot = frame && drawnFoot(frame);
    if (foot === null) return [`${id}: there is no drawing ${asset}`];
    // Belts, shafts, splitters and mergers lie within one tile; people step over them.
    return foot.body.bottom - foot.body.top > 16 && objectBounds(asset) === null ? [`${id}: ${asset} stands up, but has no entry in object-bounds.json`] : [];
  })));
}
export function objectBoundsProblems(registry = bootstrapContentRegistry(), pictures = new SpritePixels()): readonly string[] {
  const problems: string[] = [...objectsWithoutBounds(registry), ...machinesWithoutBounds(registry, pictures), ...resourceBoundsProblems(registry)];
  for (const [name, bounds] of Object.entries(OBJECT_BOUNDS)) {
    problems.push(...boundsRuleProblems(name, bounds));
    const frame = pictures.frame({ asset: name, animation: 'base', frame: 0 }), foot = frame && drawnFoot(frame);
    if (foot === null) problems.push(`${name}: there is no such drawing`);
    else problems.push(...boundsFitProblems(name, bounds, foot));
    problems.push(...hangProblems(name, bounds, pictures));
  }
  const drawn = (asset: string): DrawnFoot | null => { const frame = pictures.frame({ asset, animation: 'base', frame: 0 }); return frame === null ? null : drawnFoot(frame); };
  for (const [name, plant] of Object.entries(STAND_IN)) problems.push(...standInProblems(name, plant, drawn(name), drawn(name.replace(/_front$/u, '_back'))));
  for (const name of LOW_OBJECTS) {
    const frame = pictures.frame({ asset: name, animation: 'base', frame: 0 }), foot = frame && drawnFoot(frame), bounds = objectBounds(name);
    if (foot === null || bounds === null) problems.push(`${name}: listed as low, but has no ${foot === null ? 'drawing' : 'entry'}`);
    else if (bounds.line - foot.body.top > LOW_PIXELS) problems.push(`${name}: listed as low, but stands ${bounds.line - foot.body.top} px high; an arrow flies at ${LOW_PIXELS}`);
  }
  for (const [kind, asset] of Object.entries(OBJECT_BOUNDS_KINDS)) if (objectBounds(asset) === null) problems.push(`${kind}: names ${asset}, which has no entry`);
  for (const [family, { rail: [top, bottom], post: [left, right] }] of Object.entries(JOIN_BOUNDS)) {
    problems.push(...boundsRuleProblems(`${family} rail`, { line: 0, feet: [[left, top, right, bottom]] }));
    // Two joined pieces meet at the tile edge, and a piece to the north leaves less than a player's depth.
    if (bottom !== 0 || 16 + top >= HEAD - SOLE) problems.push(`${family}: a player fits between two rows of it`);
  }
  return problems;
}
