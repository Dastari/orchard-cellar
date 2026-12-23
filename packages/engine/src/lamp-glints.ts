import type { PointLight, RgbColor } from './lighting.js';
import { markCanvasRevision } from './webgl/hooks.js';
import { terrainBiomeAt, terrainDecorationHash, type TerrainArray } from './terrain-sampling.js';
import { terrainIndexAt } from './terrain-index.js';

/** Lamps shine on water up to this many tiles away. */
const REACH = 6;
const GLINTS_PER_LAMP = 16;
/** River water holds no red, so warm light alone would turn it green. This colour,
 * laid thinly over the water, gives the lamp something to light up. */
const SHEEN = [204, 84, 226] as const, SHEEN_ALPHA = 0.52, SHEEN_TEXELS = 4;
interface Glint { readonly x: number; readonly y: number; readonly width: number; readonly phase: number; readonly alpha: number }
/** The lamp's mirror image on the water: a small soft light that keeps enough blue for the water to stay water. */
const MIRROR = { color: { r: 255, g: 180, b: 255 }, radiusTiles: 4, intensityPerMille: 1000, strengthPerMille: 520, profile: 'steady', unshaded: true } as const;
interface LampWater { readonly mirror: PointLight | null; readonly glints: readonly Glint[]; readonly sheen: HTMLCanvasElement | null; readonly left: number; readonly top: number }
interface GlintCache { version: number; readonly lamps: Map<number, LampWater> }
const caches = new WeakMap<TerrainArray, GlintCache>();

function isWater(terrain: TerrainArray, x: number, y: number): boolean {
  if (terrainIndexAt(terrain, x, y) < 0) return false;
  const biome = terrainBiomeAt(terrain, x, y);
  return biome === 'water' || biome === 'freshwater' || biome === 'oasis_water';
}

/** Short dashes on the water around a lamp, most of them in a loose column below it, where a reflection would lie. */
function glintsFor(terrain: TerrainArray, light: PointLight): readonly Glint[] {
  const lampX = light.worldX / 16, lampY = (light.receiverDirectionWorldY ?? light.worldY) / 16;
  const found: { score: number; glint: Glint }[] = [];
  for (let y = Math.floor(lampY - REACH); y <= lampY + REACH; y += 1) for (let x = Math.floor(lampX - REACH); x <= lampX + REACH; x += 1) {
    const dx = x + 0.5 - lampX, dy = y + 0.5 - lampY, distance = Math.hypot(dx, dy);
    // Whole tiles of open water only, so no dash crosses a bank.
    if (distance > REACH || !isWater(terrain, x, y) || !isWater(terrain, x - 1, y) || !isWater(terrain, x + 1, y) || !isWater(terrain, x, y - 1) || !isWater(terrain, x, y + 1)) continue;
    for (let part = 0; part < 2; part += 1) {
      const noise = terrainDecorationHash(x * 2 + part, y * 2 + 1);
      found.push({
        score: distance + Math.abs(dx) * 0.5 - (dy > 0 ? 1 : 0) + (noise % 100) / 50,
        glint: { x: x * 16 + part * 7 + (noise >>> 4) % 4, y: y * 16 + part * 8 + (noise >>> 8) % 7, width: 4 + (noise >>> 12) % 5, phase: (noise >>> 16) % 1000 / 1000, alpha: 1.15 - distance / (REACH + 2) },
      });
    }
  }
  return found.sort((a, b) => a.score - b.score).slice(0, GLINTS_PER_LAMP).map(({ glint }) => glint);
}

/** A small soft picture of the lamp's sheen on the water, thinner along the banks. */
function sheenFor(terrain: TerrainArray, light: PointLight, mirror: PointLight | null): Omit<LampWater, 'glints' | 'mirror'> {
  const lampX = light.worldX / 16, lampY = (light.receiverDirectionWorldY ?? light.worldY) / 16;
  const left = Math.floor(lampX - REACH), top = Math.floor(lampY - REACH), tiles = REACH * 2 + 2, size = tiles * SHEEN_TEXELS;
  // How much of the four tiles around the corner of a tile is water: half along a straight bank.
  const corner = (x: number, y: number): number => (Number(isWater(terrain, x, y)) + Number(isWater(terrain, x - 1, y)) + Number(isWater(terrain, x, y - 1)) + Number(isWater(terrain, x - 1, y - 1))) / 4;
  const pixels = new Uint8ClampedArray(size * size * 4);
  let seen = false;
  for (let ty = 0; ty < tiles; ty += 1) for (let tx = 0; tx < tiles; tx += 1) {
    const x = left + tx, y = top + ty;
    if (!isWater(terrain, x, y)) continue;
    const a = corner(x, y), b = corner(x + 1, y), c = corner(x, y + 1), d = corner(x + 1, y + 1);
    for (let py = 0; py < SHEEN_TEXELS; py += 1) for (let px = 0; px < SHEEN_TEXELS; px += 1) {
      const u = (px + 0.5) / SHEEN_TEXELS, v = (py + 0.5) / SHEEN_TEXELS;
      const image = mirror === null ? 0 : 0.6 - 0.6 * Math.hypot(x + u - mirror.worldX / 16, y + v - mirror.worldY / 16) / MIRROR.radiusTiles;
      const strength = Math.max(0, image, 1 - Math.hypot(x + u - lampX, y + v - lampY) / REACH);
      const open = (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
      const at = ((ty * SHEEN_TEXELS + py) * size + tx * SHEEN_TEXELS + px) * 4;
      pixels[at] = SHEEN[0]; pixels[at + 1] = SHEEN[1]; pixels[at + 2] = SHEEN[2];
      pixels[at + 3] = 255 * strength * (2 - strength) * open;
      seen ||= pixels[at + 3]! > 0;
    }
  }
  if (!seen || typeof document === 'undefined') return { sheen: null, left, top };
  const sheen = document.createElement('canvas');
  sheen.width = size; sheen.height = size;
  const context = sheen.getContext('2d');
  if (context === null) return { sheen: null, left, top };
  const image = context.createImageData(size, size);
  image.data.set(pixels);
  context.putImageData(image, 0, 0);
  markCanvasRevision(sheen);
  return { sheen, left, top };
}

const isStrongLamp = (light: PointLight): boolean =>
  light.profile === 'steady' && light.unshaded !== true && (light.intensityPerMille ?? 1000) > 1000;
/** How far the night has fallen: nothing by day, 1 in the dark. */
const nightfall = (ambient: RgbColor): number => Math.min(1, Math.max(0, 1 - Math.max(ambient.r, ambient.g) / 160) * 1.8);

/** What a lamp does to the water around it, found once per lamp. */
function lampWater(terrain: TerrainArray, light: PointLight): LampWater {
  let cache = caches.get(terrain);
  if (cache === undefined || cache.version !== terrain.version) caches.set(terrain, cache = { version: terrain.version, lamps: new Map() });
  const key = Math.round(light.worldX) * 65_536 + Math.round(light.worldY);
  let water = cache.lamps.get(key);
  if (water !== undefined) return water;
  const glints = glintsFor(terrain, light), near = glints.slice(0, 6);
  const worldX = near.reduce((sum, glint) => sum + glint.x, 0) / near.length, worldY = near.reduce((sum, glint) => sum + glint.y, 0) / near.length;
  const mirror = near.length === 0 ? null : { ...light, ...MIRROR, worldX, worldY, receiverDirectionWorldY: worldY };
  cache.lamps.set(key, water = { mirror, glints, ...sheenFor(terrain, light, mirror) });
  return water;
}

/** Adds the mirror image of every lamp beside water to the lights of this frame. */
export function pushLampReflections(terrain: TerrainArray, lights: PointLight[], ambient: RgbColor): void {
  if (nightfall(ambient) <= 0) return;
  for (let index = 0, count = lights.length; index < count; index += 1) {
    const light = lights[index]!;
    if (!isStrongLamp(light)) continue;
    const { mirror } = lampWater(terrain, light);
    if (mirror !== null) lights.push(mirror);
  }
}

/** Warm sheen and glints of the street lamps on the river. They belong to the ground: draw them after it and
 * before anything that stands on it or lights it. Positions are found once per lamp. */
export function drawLampGlints(
  context: CanvasRenderingContext2D, terrain: TerrainArray, lights: readonly PointLight[], ambient: RgbColor,
  cameraX: number, cameraY: number, scale: number, width: number, height: number, timeMs: number,
): number {
  const dark = nightfall(ambient);
  if (dark <= 0) return 0;
  let drawn = 0, saved = false;
  const near: LampWater[] = [];
  for (const light of lights) {
    if (!isStrongLamp(light)) continue;
    const water = lampWater(terrain, light);
    if (water.glints.length > 0) near.push(water);
    if (water.sheen === null) continue;
    const x = (water.left * 16 - cameraX) * scale, y = (water.top * 16 - cameraY) * scale, size = water.sheen.width / SHEEN_TEXELS * 16 * scale;
    if (x + size < 0 || y + size < 0 || x > width || y > height) continue;
    if (!saved) { context.save(); saved = true; context.imageSmoothingEnabled = true; }
    context.globalAlpha = dark * SHEEN_ALPHA;
    context.drawImage(water.sheen, x, y, size, size);
  }
  for (const { glints } of near) for (const glint of glints) {
    const x = Math.round((glint.x - cameraX) * scale), y = Math.round((glint.y - cameraY) * scale);
    if (x < -8 * scale || y < -scale || x > width || y > height) continue;
    // Each dash swells and fades on its own, and drifts a pixel with the water.
    const wave = Math.sin((timeMs / 2600 + glint.phase) * Math.PI * 2);
    const alpha = dark * glint.alpha * (0.62 + 0.38 * wave);
    if (alpha < 0.08) continue;
    if (!saved) { context.save(); saved = true; }
    if (drawn === 0) context.fillStyle = '#fff0a4';
    context.globalAlpha = Math.min(1, alpha);
    const dash = Math.max(2, Math.round(glint.width * (0.8 + 0.2 * wave)));
    context.fillRect(x + (wave > 0 ? scale : 0), y, dash * scale, scale);
    drawn += 1;
  }
  if (saved) context.restore();
  return drawn;
}
