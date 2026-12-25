import { abilityAreas, abilityAreasAt, brightnessOf, FIXED_UNITS_PER_PIXEL, radiance, WARNING_LEAD_TICKS, warningFill, type AbilityCast, type AbilityShape, type CombatAbilityFields, type CombatPoint, type PatchGround, type RgbColor } from '@orchard/sim';

/**
 * The warning of an ability on the ground. The shapes come from the same place as those the server hits with, so what is
 * drawn is what harms. It fills from the enemy outward and is full three ticks before the blow; then it turns red.
 */

export interface GroundView {
  readonly cameraX: number;
  readonly cameraY: number;
  readonly scale: number;
  readonly projectY: (x: number, y: number) => number;
}
const EDGE = '#ffe098', EDGE_NOW = '#fff2d0', AMBER = 'rgba(239,148,57,0.2)', FILL = 'rgba(239,148,57,0.34)', RED = 'rgba(249,67,42,0.42)', FAINT = 'rgba(249,67,42,0.2)';
const PATCH_COLOURS: Readonly<Record<PatchGround, readonly [fill: string, edge: string]>> = {
  fire: ['rgba(240,104,40,0.38)', '#ffb45c'], frost: ['rgba(140,200,232,0.36)', '#dff4ff'], rubble: ['rgba(98,72,48,0.46)', '#b08d62'],
  water: ['rgba(70,130,170,0.38)', '#a9d8ea'], spores: ['rgba(168,120,176,0.36)', '#e6c3ea'], smoke: ['rgba(120,124,132,0.42)', '#d4d6da'],
};

const onScreen = (view: GroundView, x: number, y: number): { readonly x: number; readonly y: number } => {
  const px = x / FIXED_UNITS_PER_PIXEL, py = y / FIXED_UNITS_PER_PIXEL;
  return { x: (px - view.cameraX) * view.scale, y: (view.projectY(px, py) - view.cameraY) * view.scale };
};
/** Lays the outline of a shape down, grown to a share of itself: a circle from its middle, a ring from its inner edge, a
 * band from its beginning. */
export function traceShape(context: CanvasRenderingContext2D, shape: AbilityShape, view: GroundView, share = 1): void {
  const long = (value: number): number => value / FIXED_UNITS_PER_PIXEL * view.scale;
  context.beginPath();
  if (shape.kind === 'slice') {
    const at = onScreen(view, shape.at.x, shape.at.y), outer = long(shape.inner + (shape.radius - shape.inner) * share);
    if (shape.half >= Math.PI) {
      context.arc(at.x, at.y, outer, 0, Math.PI * 2);
      if (shape.inner > 0) { context.moveTo(at.x + long(shape.inner), at.y); context.arc(at.x, at.y, long(shape.inner), 0, Math.PI * 2, true); }
      return;
    }
    context.moveTo(at.x, at.y);
    context.arc(at.x, at.y, outer, shape.angle - shape.half, shape.angle + shape.half);
    context.closePath();
    return;
  }
  const from = onScreen(view, shape.from.x, shape.from.y), end = onScreen(view, shape.to.x, shape.to.y), half = long(shape.half);
  const to = { x: from.x + (end.x - from.x) * share, y: from.y + (end.y - from.y) * share }, angle = Math.atan2(end.y - from.y, end.x - from.x);
  context.arc(from.x, from.y, half, angle + Math.PI / 2, angle + Math.PI * 1.5);
  context.arc(to.x, to.y, half, angle - Math.PI / 2, angle + Math.PI / 2);
  context.closePath();
}

export function drawAbilityWarning(context: CanvasRenderingContext2D, ability: CombatAbilityFields, cast: AbilityCast, tick: bigint, view: GroundView, reached: readonly CombatPoint[] | null = null): void {
  const elapsed = Number(tick - cast.startedTick), moves = ability.form === 'charge' || ability.form === 'shot' || ability.form === 'volley';
  if (elapsed < 0) return;
  context.save();
  // Behind a rock or a stone that lies there the ground is safe, and stays as it is.
  if (reached !== null) {
    context.beginPath();
    for (const [index, place] of reached.entries()) { const at = onScreen(view, place.x, place.y); if (index === 0) context.moveTo(at.x, at.y); else context.lineTo(at.x, at.y); }
    context.closePath(); context.clip();
  }
  context.lineWidth = Math.max(1, view.scale); context.lineCap = 'round';
  for (const area of abilityAreas(ability, cast)) {
    if (elapsed >= area.until) continue;
    const now = elapsed >= area.from, soon = elapsed >= area.from - WARNING_LEAD_TICKS;
    traceShape(context, area.shape, view);
    context.fillStyle = now ? moves ? FAINT : RED : AMBER; context.fill();
    context.strokeStyle = now || soon ? EDGE_NOW : EDGE; context.stroke();
    if (now) continue;
    traceShape(context, area.shape, view, warningFill(area, cast, tick));
    context.fillStyle = FILL; context.fill();
    if (ability.form === 'charge' && area.shape.kind === 'band') chevrons(context, area.shape, view);
  }
  // Where a charge or a missile is at this moment.
  if (moves) for (const shape of abilityAreasAt(ability, cast, tick)) {
    if (ability.form === 'charge' || shape.kind !== 'band') { traceShape(context, shape, view); context.fillStyle = RED; context.fill(); continue; }
    // What has a drawing of its own flies as that.
    if (ability.projectile !== undefined) continue;
    const at = onScreen(view, shape.to.x, shape.to.y);
    context.fillStyle = EDGE_NOW; context.beginPath(); context.arc(at.x, at.y, 3 * view.scale, 0, Math.PI * 2); context.fill();
  }
  context.restore();
}
function chevrons(context: CanvasRenderingContext2D, band: Extract<AbilityShape, { kind: 'band' }>, view: GroundView): void {
  const from = onScreen(view, band.from.x, band.from.y), to = onScreen(view, band.to.x, band.to.y), long = 5 * view.scale;
  const angle = Math.atan2(to.y - from.y, to.x - from.x), length = Math.hypot(to.x - from.x, to.y - from.y);
  for (let far = 12 * view.scale; far < length; far += 16 * view.scale) {
    const x = from.x + Math.cos(angle) * far, y = from.y + Math.sin(angle) * far;
    context.beginPath(); context.moveTo(x - Math.cos(angle - 0.7) * long, y - Math.sin(angle - 0.7) * long);
    context.lineTo(x, y); context.lineTo(x - Math.cos(angle + 0.7) * long, y - Math.sin(angle + 0.7) * long); context.stroke();
  }
}

/** Puffs that rise and thin out over the whole patch, each on a round of its own; whoever stands in it stays visible. */
function drawSmoke(context: CanvasRenderingContext2D, patch: { readonly x: number; readonly y: number; readonly radius: number }, tick: bigint, view: GroundView): void {
  const solid = context.globalAlpha;
  for (let puff = 0; puff < 14; puff += 1) {
    const round = (Number(tick % 4_800n) + puff * 23) % 60 / 60, angle = puff * 2.399, far = Math.sqrt((puff + 0.5) / 14) * patch.radius * 0.86;
    const at = onScreen(view, patch.x + Math.cos(angle) * far, patch.y + Math.sin(angle) * far), size = (3 + round * 5) * view.scale;
    context.globalAlpha = solid * 0.5 * Math.sin(round * Math.PI);
    context.fillStyle = puff % 3 === 0 ? '#e6e7ea' : puff % 3 === 1 ? '#b3b7bf' : '#8b909b';
    context.beginPath(); context.arc(at.x, at.y - round * 12 * view.scale, size, 0, Math.PI * 2); context.fill();
  }
  context.globalAlpha = solid;
}

/** How strongly the warnings are drawn once more over the darkness: not at all by day, a little under a full moon, by half
 * where it is darkest. Everything else stays as dark as it is. */
export const warningOverDark = (ambient: RgbColor): number => Math.max(0, 0.55 * (1 - brightnessOf(radiance(ambient)) / 0.5));

/** Ground that stays dangerous: always there to be seen, and fading in its last second. What only lies there and shelters
 * has a whole edge. */
export function drawEnemyPatch(context: CanvasRenderingContext2D, ground: PatchGround, patch: { readonly x: number; readonly y: number; readonly radius: number; readonly until: bigint }, tick: bigint, view: GroundView, shelter = false): void {
  const left = Number(patch.until - tick);
  if (left <= 0) return;
  const [fill, edge] = PATCH_COLOURS[ground];
  context.save();
  context.globalAlpha *= Math.min(1, 0.4 + left / 20 * 0.6);
  traceShape(context, { kind: 'slice', at: patch, radius: patch.radius, inner: 0, angle: 0, half: Math.PI }, view);
  context.fillStyle = fill; context.fill();
  context.strokeStyle = edge; context.lineWidth = Math.max(1, view.scale); if (!shelter) context.setLineDash([3 * view.scale, 3 * view.scale]); context.stroke();
  if (ground === 'smoke') drawSmoke(context, patch, tick, view);
  context.restore();
}
