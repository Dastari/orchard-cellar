/** Compares `packages/assets/content/object-bounds.json` with the drawings and with the objects that need it. */
import {
  JOIN_BOUNDS, LOW_OBJECTS, OBJECT_BOUNDS, OBJECT_BOUNDS_KINDS, bootstrapContentRegistry, connectedObjectCatalogue, connectedObjectDefinitionFamily,
  FIXED_UNITS_PER_PIXEL, HANG_POINTS, hearthFurnitureShapeForPlaceable, objectBounds, objectBoundsFaults, objectBoundsForKind, runtimeResourceObstacle,
  FOOT_FIT_PIXELS, FOOT_HALF, FOOT_HEAD, FOOT_SOLE, STAND_IN, type ContentRegistry, type ObjectBounds, type StandIn,
} from '@orchard/sim';
import { NATURAL_OBJECT_ASSET_ALIASES, isNaturalObjectProjection } from '@orchard/sim/content/natural-object';
import machineDrawings from '../../../assets/props/automation_mapping.json' with { type: 'json' };
import { framesForAsset } from '../assets/pixels.js';
import { SpritePixels, drawnFoot, type DrawnFoot } from './pixels.js';

/** How far a foot area may differ from the drawing before it reads as an invisible wall or as a hole. */
export const FIT_PIXELS = FOOT_FIT_PIXELS;
/** The tallest thing an arrow or a spell passes over. An arrow leaves the bow 16 above the anchor. */
export const LOW_PIXELS = 18;

/** Rules a foot area must meet whatever the drawing looks like. */
export function boundsRuleProblems(name: string, bounds: ObjectBounds): readonly string[] {
  return objectBoundsFaults(bounds).map(fault => {
    if (fault.kind === 'line') return `${name}: states no depth line`;
    if (fault.kind === 'feet') return `${name}: has no foot area; leave it out if nothing stands on the ground`;
    if (fault.kind === 'use') return `${name}: its ${fault.side} side (${fault.from} to ${fault.to}) is blocked; a player stops ${fault.short} px short of it`;
    const box = `[${fault.box.join(', ')}]`;
    if (fault.kind === 'above-empty') return `${name}: the part above, ${box}, is empty`;
    if (fault.kind === 'above-low') return `${name}: the part above, ${box}, reaches down to people's feet`;
    if (fault.kind === 'above-blocked') return `${name}: the ground under ${box} is blocked`;
    return fault.kind === 'empty' ? `${name}: ${box} is empty`
      : fault.kind === 'north' ? `${name}: a player north of ${box} is drawn in front of it; its top must be at most ${fault.most}`
        : `${name}: a player south of ${box} is drawn behind it; its bottom must be at least ${fault.least}`;
  });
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
  // The shapes a tree grows in all bear fruit. A vine also has drawings for the year, and names those it bears on.
  if (listed.some(drawing => !drawings.includes(drawing)) || drawings.some(drawing => /^(?:base|kind_\d+)$/u.test(drawing) && !listed.includes(drawing))) return [`${name}: fruit hangs on the drawings ${listed.join(', ')}, but there are ${drawings.join(', ')}`];
  return listed.flatMap(drawing => {
    const points = bounds.hang![drawing]!, frame = pictures.frame({ asset: name, animation: drawing, frame: 0 })!, problems: string[] = [];
    if (points.length !== HANG_POINTS) problems.push(`${name} ${drawing}: ${points.length} points for fruit; ${HANG_POINTS} are needed`);
    // Grapes hang out from under the leaves, at the height of a hand: their stalk must be in the leaves, not the whole bunch.
    const vine = name.startsWith('vine_'), covered = vine ? [[0, 0]] : [[0, 0], [-3, 4], [3, 4], [0, 8]];
    for (const [x, y] of points) {
      const at = (px: number, py: number) => frame.rgba[(Math.round((py + frame.anchor[1]) * frame.density) * frame.width + Math.round((px + frame.anchor[0]) * frame.density)) * 4 + 3] ?? 0;
      if (!vine && y > bounds.line - FOOT_SOLE - FOOT_HEAD || covered.some(([dx, dy]) => at(x + dx!, y + dy!) < 200)) problems.push(`${name} ${drawing}: fruit at ${x}, ${y} hangs in the air`);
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
  if (left - FOOT_HALF < front.body.left - FIT_PIXELS || right + FOOT_HALF > front.body.right + FIT_PIXELS) problems.push(`${name}: somebody at the edge of ${box} stands outside the drawing ${front.body.left}..${front.body.right}`);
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
    // A belt bridge is stepped over like the belt under it, and is drawn over that belt in its own turn.
    if (registry.machines.get(id as never)?.span?.kind === 'bridge') return [];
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
    if (bottom !== 0 || 16 + top >= FOOT_HEAD - FOOT_SOLE) problems.push(`${family}: a player fits between two rows of it`);
  }
  return problems;
}
