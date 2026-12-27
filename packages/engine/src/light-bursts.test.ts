import { expect, it } from 'vitest';
import { celestialLightingAtCalendar } from './celestial-lighting.js';
import type { DirectionalCaster } from './directional-shadows.js';
import type { RgbColor } from './lighting.js';
import { CelestialReceiverScene, GAMEPLAY_GEOMETRY_TRANSITION, type GeometryTransition } from './receiver-lighting.js';

/** BUG-200: at the coast about every tenth picture worked out all shadows of the view again, because somewhere on the map a thing had changed its picture. */
const WIDTH = 176, HEIGHT = 112, STEP = 4, TEXELS = WIDTH * HEIGHT, LEVELS = [0, 4, 8];
const morning = celestialLightingAtCalendar({ continuousDay: 3.5, clockHours: 9, lunarProgress: 0, lunarIllumination: 1 });
const turned = (degrees: number) => { const angle = Math.atan2(morning.sun.direction[1], morning.sun.direction[0]) + degrees * Math.PI / 180;
  return { ...morning, sun: { ...morning.sun, direction: [Math.cos(angle), Math.sin(angle), morning.sun.direction[2]] as const } }; };
function random(seed: number): () => number { let state = seed; return () => { state = Math.imul(state ^ state >>> 15, 1 | state); state ^= state + Math.imul(state ^ state >>> 7, 61 | state); return ((state ^ state >>> 14) >>> 0) / 4294967296; }; }
const bodies = [0, 1, 2, 3].map((kind) => ({ width: 12, height: 20, anchorX: 6, anchorY: 20, opaque: Uint8Array.from({ length: 240 }, (_, i) => (i + kind) % (3 + kind) === 0 ? 0 : 1) }));
/** Trees and rocks on the whole land, some at odd places between the pixels. */
const land = (next: () => number): DirectionalCaster[] => Array.from({ length: 900 }, (_, owner) => {
  const silhouette = owner % 5 === 0 ? undefined : bodies[owner % 4]!;
  return { owner, worldX: Math.round(next() * 2600) + (owner % 7 === 0 ? .375 : 0), worldY: Math.round(next() * 1500), baseHeightSubunits: owner % 11 === 0 ? 4 : 0, heightSubunits: 3 + owner % 9,
    footprint: { left: -4, top: -3, right: 4, bottom: 2 }, contact: owner % 3 !== 0, ...(silhouette === undefined ? {} : { silhouette }) };
});
const near = (all: readonly DirectionalCaster[], x: number, y: number) => all.filter(({ worldX, worldY }) => worldX > x - 320 && worldX < x + WIDTH * STEP + 320 && worldY > y - 320 && worldY < y + HEIGHT * STEP + 320);

/** Shows every level as the game does, and gives the pixels. `flame`: a lamp that flickers. */
function look(scene: CelestialReceiverScene, sky: typeof morning, casters: readonly DirectionalCaster[], identity: number, x: number, y: number, flame: number): Uint8ClampedArray[] {
  scene.prepareSplit(sky, casters, [], identity);
  const left = Math.floor(x / 64) * 64 - 64, top = Math.floor(y / 64) * 64 - 64;
  const lamp = (level: number) => (px: number, py: number): RgbColor => { const near = Math.max(0, 1 - Math.hypot(px - 700, py - 500 - level) / 90); return { r: Math.round(near * (200 + flame)), g: Math.round(near * (120 + flame)), b: 9 }; };
  return LEVELS.map((level) => scene.rasterizeCached(flame, left, top, WIDTH, HEIGHT, level, STEP, lamp(level)).pixels);
}
const total = ({ diagnostics }: CelestialReceiverScene): number => diagnostics.coverageTexels + diagnostics.blendedTexels + diagnostics.mergedTexels;

it('shows on a walk what a new start would show, with a small part of its work in every single picture', () => {
  const next = random(5), all = land(next), scene = new CelestialReceiverScene(4, undefined, undefined, { budgetMs: 1, fadeMs: 600, fadeSteps: 8, clock: () => 0 } satisfies GeometryTransition);
  let casters: readonly DirectionalCaster[] = near(all, 300, 300), identity = 0, worst = 0;
  look(scene, morning, casters, identity, 300, 300, 0);
  const whole = total(scene);
  expect(whole).toBe(LEVELS.length * TEXELS * 2);
  for (let frame = 1; frame <= 160; frame++) {
    const x = 300 + frame * 3, y = 300 + frame * 2, flame = Math.floor(frame / 5) % 3;
    if (frame % 6 === 0) {
      // Some things change their picture, one is gone, one is new; the list is made anew with copies of everything.
      for (let i = 0; i < 2; i++) { const at = Math.floor(next() * all.length), old = all[at]!; if (old.silhouette) all[at] = { ...old, silhouette: { ...bodies[Math.floor(next() * 4)]! } }; }
      all.splice(Math.floor(next() * all.length), 1);
      casters = near(all, x - x % 128, y - y % 128).map((caster) => ({ ...caster })); identity++;
    }
    const before = total(scene), shown = look(scene, morning, casters, identity, x, y, flame);
    worst = Math.max(worst, total(scene) - before);
    if (frame % 4 === 0 || frame % 6 === 0) {
      const anew = look(new CelestialReceiverScene(4), morning, casters, 0, x, y, flame);
      shown.forEach((pixels, level) => expect(Buffer.from(pixels.buffer).equals(Buffer.from(anew[level]!.buffer)), `picture ${frame}, level ${level}`).toBe(true));
    }
  }
  expect(scene.diagnostics.staticCoverageBuilds).toBe(LEVELS.length);
  expect(worst / whole).toBeLessThan(.35);
});

it('does nothing at all when the list is made anew and everything in it is as it was', () => {
  const all = land(random(9)), scene = new CelestialReceiverScene(4, undefined, undefined, { budgetMs: 1, fadeMs: 600, fadeSteps: 8, clock: () => 0 });
  look(scene, morning, near(all, 300, 300), 1, 300, 300, 0);
  const before = { ...scene.diagnostics }, masks = scene.cache.builds;
  look(scene, morning, near(all, 300, 300).map((caster) => ({ ...caster })), 2, 300, 300, 0);
  look(scene, morning, near(all, 300, 300).reverse(), 3, 300, 300, 0);
  expect(scene.diagnostics).toMatchObject({ rgbMerges: before.rgbMerges, coverageTexels: before.coverageTexels, mergedTexels: before.mergedTexels });
  expect(scene.cache.builds).toBe(masks);
});

it('brings the sun on to its next angle while things change and the view moves, and ends where a new start would', () => {
  const next = random(21), all = land(next);
  let now = 0, ticks = 0;
  const scene = new CelestialReceiverScene(4, undefined, undefined, { budgetMs: 1, fadeMs: 400, fadeSteps: 8, clock: () => { ticks += .02; return now + ticks; } });
  let casters: readonly DirectionalCaster[] = near(all, 300, 300), identity = 0;
  look(scene, morning, casters, identity, 300, 300, 0);
  const whole = total(scene);
  let worst = 0, swaps = 0;
  for (const angle of [1, 2]) {
    const sky = turned(angle);
    for (let frame = 1; frame <= 400 * (angle * 2 - 1); frame++) {
      now += 16;
      const x = 500 - Math.abs(200 - frame % 400), y = 390 - Math.abs(90 - frame % 180);
      if (frame % 7 === 0) {
        const at = Math.floor(next() * all.length), old = all[at]!; if (old.silhouette) all[at] = { ...old, silhouette: { ...bodies[Math.floor(next() * 4)]! } };
        casters = near(all, 300, 300).map((caster) => ({ ...caster })); identity++;
      }
      const before = total(scene); look(scene, sky, casters, identity, x, y, 0); worst = Math.max(worst, total(scene) - before);
    }
    expect(scene.diagnostics.geometrySwaps).toBe(++swaps);
    const shown = look(scene, sky, casters, identity, 300, 300, 0), anew = look(new CelestialReceiverScene(4), sky, casters, 0, 300, 300, 0);
    shown.forEach((pixels, level) => expect(Buffer.from(pixels.buffer).equals(Buffer.from(anew[level]!.buffer)), `angle ${angle}, level ${level}`).toBe(true));
  }
  // No level is laid from nothing again, and the levels take the steps of a fade one after another.
  expect(scene.diagnostics.staticCoverageBuilds).toBe(LEVELS.length);
  expect(worst / whole).toBeLessThan(.35);
});

it('gives every height a turn even if a fade step is due on every frame', () => {
  let now = 0;
  const scene = new CelestialReceiverScene(4, undefined, undefined, { budgetMs: 1, fadeMs: 800, fadeSteps: 8, clock: () => now });
  const casters = [{ owner: 1, worldX: 450, worldY: 400, baseHeightSubunits: 0, heightSubunits: 28,
    footprint: { left: -12, top: -9, right: 12, bottom: 9 }, contact: false }];
  const before = look(scene, morning, casters, 1, 300, 300, 0).map(pixels => Buffer.from(pixels));
  const sky = turned(20);
  let shown = look(scene, sky, casters, 1, 300, 300, 0);
  for (now = 100; now <= 300; now += 100) shown = look(scene, sky, casters, 1, 300, 300, 0);
  shown.forEach((pixels, level) => expect(before[level]!.equals(Buffer.from(pixels)), 'height ' + level).toBe(false));
});

it('starts anew when another hour comes together with other casters', () => {
  const all = land(random(3)), scene = new CelestialReceiverScene(4, undefined, undefined, { budgetMs: 1, fadeMs: 400, fadeSteps: 8, clock: () => 0 });
  look(scene, morning, near(all, 300, 300), 1, 300, 300, 0);
  const evening = turned(120), other = near(all, 300, 300).slice(3);
  const shown = look(scene, evening, other, 2, 300, 300, 0), anew = look(new CelestialReceiverScene(4), evening, other, 0, 300, 300, 0);
  expect(shown).toEqual(anew);
});

/** Sample the same number of frames per degree at each day length. */
function morningOf(minutes: number, transition: Omit<GeometryTransition, 'clock'>): { most: number; longest: number; swaps: number } {
  let now = 0, ticks = 0, most = 0, longest = 0, still = 0, last: Uint8ClampedArray | null = null;
  const scene = new CelestialReceiverScene(4, undefined, undefined, { ...transition, clock: () => { ticks += .001; return now + ticks; } });
  const tree: DirectionalCaster[] = [{ owner: 1, worldX: 300, worldY: 200, baseHeightSubunits: 0, heightSubunits: 10, footprint: { left: -4, top: -3, right: 4, bottom: 2 }, contact: false }];
  const degree = minutes * 60 / 360 * 1000;
  const framesPerDegree = 150, frameMs = degree / framesPerDegree;
  for (let frame = 0; frame < framesPerDegree * 9; frame++) {
    now += frameMs;
    const clockHours = 8 + now / 60000 / minutes * 24, sky = { ...celestialLightingAtCalendar({ continuousDay: 45 + clockHours / 24, clockHours, lunarProgress: 0, lunarIllumination: 1 }), diffuse: { r: 0, g: 0, b: 0 } };
    // Only the shadow is looked at: the light itself stays as it is at eight.
    const noon = { ...sky, sun: { ...sky.sun, illumination: { r: 255, g: 255, b: 255 } }, moon: { ...sky.moon, intensity: 0, illumination: { r: 0, g: 0, b: 0 } } };
    scene.prepareSplit(noon, tree, [], 0);
    const { pixels } = scene.rasterizeCached(0, 0, 0, 160, 80, 0, 4);
    let change = 0; if (last !== null) for (let i = 0; i < pixels.length; i++) change = Math.max(change, Math.abs(pixels[i]! - last[i]!));
    last = pixels.slice();
    // The first degrees measure how fast the sun goes.
    if (now < degree * 4) continue;
    still = change === 0 ? still + 1 : 0; longest = Math.max(longest, still * frameMs / 1000); most = Math.max(most, change / 255);
  }
  return { most, longest, swaps: scene.diagnostics.geometrySwaps };
}

it('lets shadows glide with the sun, without a jump and without standing still, however long the day is', () => {
  for (const minutes of [15, 30, 200]) {
    const { most, longest } = morningOf(minutes, GAMEPLAY_GEOMETRY_TRANSITION);
    // No point of the ground gets lighter or darker by more than a sixteenth of the sun at once.
    expect(most, `${minutes} minutes`).toBeLessThan(.07);
    expect(longest, `${minutes} minutes`).toBeLessThan(.02 * minutes + .1);
  }
});
