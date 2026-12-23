import { createCanvas, ImageData } from '@napi-rs/canvas';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { SPELL_EFFECTS } from './spell-effect-catalogue.js';
import { BLINK_SPELL, HEARTH_SPELL, PORTAL_SPELL } from './travel-ways.js';
import { MARK_SPELL, RECALL_SPELL } from './travel-memory.js';
import { createSpellView, placeSpellHead, SPELL_CHARGE_TICKS, SPELL_MOTE_BUDGET, SpellArtCache, spellCurve, SpellPainter, spellPhaseTime, type SpellArt, type SpellEffect, type SpellView } from './spell-effects.js';
import { MAX_FLASHES_PER_SECOND, MAX_SPELL_LIGHTS, MAX_SPELL_SHADES, SpellFlashGate, SpellLights } from './spell-lights.js';
import type { PointLight } from './lighting.js';
import { installCanvasDetail } from './world-detail.js';

beforeAll(() => { vi.stubGlobal('ImageData', ImageData); vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) }); });
afterAll(() => vi.unstubAllGlobals());

const effects = [...SPELL_EFFECTS.values()], fire = SPELL_EFFECTS.get('fire')!;
function view(id: string, tick: number, at = { x: 30, y: 30 }, to = { x: 96, y: 60 }, key = 7): SpellView {
  const out = createSpellView(SPELL_EFFECTS.get(id)!), { places } = out;
  out.id = key; out.start = 0; out.release = 6; out.impact = id === 'wisp' ? 6 : 14; out.tick = tick;
  Object.assign(places.tip, at); Object.assign(places.origin, at); Object.assign(places.caster, { x: at.x - 6, y: at.y + 20 }); Object.assign(places.follower, { x: at.x, y: at.y });
  Object.assign(places.aim, { x: to.x, y: to.y - out.effect.aimLift }); Object.assign(places.ground, to); Object.assign(places.target, to);
  if (id === 'rain') { for (let i = 0; i < 9; i += 1) { out.cells[i * 2] = to.x + (i % 3 - 1) * 16; out.cells[i * 2 + 1] = to.y + (Math.floor(i / 3) - 1) * 16; } out.cellCount = 9; }
  placeSpellHead(out); return out;
}
const painters = new Map<number, SpellPainter>();
function picture(from: SpellView, scale = 1, calm = false, camera = { x: 0, y: 0 }): { pixels: Uint8ClampedArray; width: number; motes: number } {
  const canvas = createCanvas(140 * scale, 90 * scale), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D, options = { calm, motes: SPELL_MOTE_BUDGET };
  let painter = painters.get(scale); if (!painter) painters.set(scale, painter = new SpellPainter(new SpellArtCache(1000)));
  context.imageSmoothingEnabled = false; installCanvasDetail(context, scale); painter.art.beginFrame();
  for (const depth of ['ground', 'behind', 'front'] as const) for (const lit of [true, false]) painter.paint(context, from, depth, lit, { ...camera, scale }, options);
  return { pixels: canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, motes: SPELL_MOTE_BUDGET - options.motes };
}

it('keeps every definition whole: phases that show something, tones on their ramp, curves in order, loops that end', () => {
  // Journeys: the travel stage shows who goes and the door, so nothing flies and nothing is hit.
  const journeys: SpellEffect[] = [BLINK_SPELL, HEARTH_SPELL, PORTAL_SPELL, MARK_SPELL, RECALL_SPELL];
  for (const effect of effects) if (!journeys.includes(effect)) {
    for (const phase of ['charge', 'cancel', 'release'] as const) expect(effect.layers.some(layer => layer.phase === phase), `${effect.id} ${phase}`).toBe(true);
    expect(effect.layers.some(layer => layer.phase === 'impact')).toBe(true);
    // Light at the hand, and light where it lands.
    expect(effect.lights.some(light => light.phase === 'charge' && light.at === 'tip')).toBe(true);
    expect(effect.lights.some(light => light.phase === 'impact' || light.phase === 'hit'), effect.id).toBe(true);
    for (const layer of effect.layers) {
      const ramp = layer.ramp ?? effect.ramp;
      if ('tone' in layer) for (const tone of layer.tone) expect(tone).toBeLessThan(ramp.length);
      // The end of a layer that stays counts from the end of the spell.
      if (!layer.span && layer.from !== undefined && layer.to !== undefined) expect(layer.to).toBeGreaterThan(layer.from);
      if (layer.phase === 'impact' && Number.isFinite(effect.after)) expect(layer.to ?? effect.after).toBeLessThanOrEqual(effect.after);
      const arts = 'art' in layer ? 'id' in layer.art ? [layer.art] : layer.art : [];
      for (const art of arts) expect(art.width * art.frames, art.id).toBeLessThanOrEqual(2048);
    }
    for (const { curve, tiles } of effect.lights) {
      for (let i = 2; i < curve.length; i += 2) expect(curve[i]!).toBeGreaterThan(curve[i - 2]!);
      expect(tiles).toBeLessThanOrEqual(8);
    }
  }
});

it('shows each phase in its time only', () => {
  const cast = view('fire', 3); expect(spellPhaseTime(cast, 'charge')).toBe(3); expect(spellPhaseTime(cast, 'release')).toBe(-1);
  cast.tick = SPELL_CHARGE_TICKS + 1; expect(spellPhaseTime(cast, 'charge')).toBe(-1); expect(spellPhaseTime(cast, 'flight')).toBe(1);
  cast.tick = 15; expect(spellPhaseTime(cast, 'flight')).toBe(-1); expect(spellPhaseTime(cast, 'impact')).toBe(1);
  const broken = view('fire', 5); broken.release = broken.impact = -1; broken.cancelled = 4; expect(spellPhaseTime(broken, 'cancel')).toBe(1); expect(spellPhaseTime(broken, 'charge')).toBe(-1);
  expect(spellCurve([0, 1, 10, 0], 5)).toBeCloseTo(.5); expect(spellCurve([0, 1, 10, 0], 11)).toBe(0);
});

it.each(['fire', 'rain', 'wisp'])('draws %s the same for every viewer, in every phase', id => {
  for (const tick of [3, 7, 10, 16, 24, 40]) {
    const first = picture(view(id, tick)); expect(first.pixels.some(Boolean), `tick ${tick}`).toBe(true);
    expect(first.pixels).toEqual(picture(view(id, tick)).pixels);
  }
});

it('uses hard pixels: whole at 1x, halves at 2x, and no blend between two colours', () => {
  const cast = view('fire', 10.4); let solid = 0;
  for (const scale of [1, 2]) { const { pixels } = picture(cast, scale); for (let i = 3; i < pixels.length; i += 4) if (pixels[i] === 255) solid += 1; }
  expect(solid).toBeGreaterThan(100);
  // An enlarged 1x picture is not the 2x picture: that one has detail of its own.
  const small = picture(cast, 1), big = picture(cast, 2); let differs = 0;
  for (let y = 0; y < 180; y += 1) for (let x = 0; x < 280; x += 1) if (big.pixels[(y * 280 + x) * 4 + 3] !== small.pixels[((y >> 1) * 140 + (x >> 1)) * 4 + 3]) differs += 1;
  expect(differs).toBeGreaterThan(20);
});

it('stays on the pixel grid of the world while the camera moves by parts of a pixel', () => {
  const still = view('wisp', 30), a = picture(still, 2, true, { x: 4, y: 2 }), b = picture(still, 2, true, { x: 4.2, y: 2.2 });
  expect(a.pixels).toEqual(b.pixels);
});

it('flies from the tip to the point that is hit, and lifts a lob', () => {
  const bolt = view('fire', 6); expect(bolt.places.head).toEqual({ x: 30, y: 30 });
  bolt.tick = 14; placeSpellHead(bolt); expect(bolt.places.head).toEqual({ x: 96, y: 60 - fire.aimLift });
  const rain = view('rain', 14); expect(rain.places.head.y).toBe(60 - 46);
});

it('leaves out drifting motes for reduced motion but keeps the bolt, the hit and the mark', () => {
  for (const tick of [10, 16, 60]) { const calm = picture(view('fire', tick), 1, true); expect(calm.pixels.some(Boolean)).toBe(true); expect(calm.motes).toBeLessThanOrEqual(picture(view('fire', tick)).motes); }
  expect(picture(view('fire', 3), 1, true).motes).toBe(0);
});

it('never draws more loose motes than the picture allows', () => {
  const canvas = createCanvas(140, 90), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D, painter = new SpellPainter(), options = { calm: false, motes: 25 };
  painter.art.beginFrame(); for (let i = 0; i < 30; i += 1) painter.paint(context, view('fire', 16, undefined, undefined, i), 'front', false, { x: 0, y: 0, scale: 1 }, options);
  expect(options.motes).toBe(0);
});

it('paints a drawing once, a few in each picture, and forgets the oldest above its budget', () => {
  const art = (id: string): SpellArt => ({ id, width: 16, height: 16, anchorX: 8, anchorY: 8, frames: 4, shade: () => 1 }), ramp = ['#000000', '#ffffff'];
  const cache = new SpellArtCache(2, 16 * 16 * 4 * 4 * 2), a = art('a'), b = art('b'), c = art('c');
  cache.beginFrame(); cache.frame(a, ramp, 1, 0); cache.frame(a, ramp, 1, 0); expect(cache.baked).toBe(1);
  cache.frame(a, ramp, 1, 1); expect(cache.frame(a, ramp, 1, 3)?.frame).toBe(1);
  cache.beginFrame(); expect(cache.frame(a, ramp, 1, 3)?.frame).toBe(3);
  cache.beginFrame(); cache.frame(b, ramp, 1, 0); cache.beginFrame(); cache.frame(c, ramp, 1, 0); expect(cache.retainedBytes).toBe(16 * 16 * 4 * 4 * 2);
  const before = cache.baked; cache.beginFrame(); cache.frame(a, ramp, 1, 3); expect(cache.baked).toBe(before + 1);
});

const shine = { calm: false, centreX: 96, centreY: 60, elevation: 0, own: false };
it('bounds the lights, keeps the own and the near ones, and joins bolts on one spot', () => {
  const lights = new SpellLights(), list: PointLight[] = []; lights.begin();
  for (let i = 0; i < 30; i += 1) lights.add(view('fire', 10, { x: i * 70, y: 30 }, { x: i * 70 + 40, y: 60 }, i), { ...shine, own: i === 29 });
  lights.pushTo(list); expect(lights.wanted).toBeGreaterThanOrEqual(30); expect(list).toHaveLength(MAX_SPELL_LIGHTS);
  expect(list.some(light => light.worldX > 29 * 70)).toBe(true); expect(list.some(light => light.worldX < 96)).toBe(true); expect(list.some(light => light.worldX > 900 && light.worldX < 28 * 70)).toBe(false);
  lights.begin(); for (let i = 0; i < 12; i += 1) lights.add(view('fire', 10, undefined, undefined, i), shine); expect(lights.count).toBe(2);
});
it('stands its lights in front of the caster and of what is hit, so that neither is a dark shape in the Dynamic model', () => {
  const row = (cast: SpellView): number => { const lights = new SpellLights(), list: PointLight[] = []; lights.begin(); lights.add(cast, shine); lights.pushTo(list); return Math.min(...list.map(light => light.receiverDirectionWorldY!)); };
  const gathering = view('fire', 4), hit = view('fire', 20); expect(row(gathering)).toBeGreaterThan(gathering.places.caster.y + 8); expect(row(hit)).toBeGreaterThan(hit.places.ground.y + 8);
});
it('uses its lights again instead of making new ones', () => {
  const lights = new SpellLights(), first: PointLight[] = [], second: PointLight[] = [], cast = view('fire', 12);
  lights.begin(); lights.add(cast, shine); lights.pushTo(first); cast.tick = 13; lights.begin(); lights.add(cast, shine); lights.pushTo(second);
  expect(first).toHaveLength(1); expect(second[0]).toBe(first[0]);
});
it('gives a standing wisp a steady light, so nothing has to be worked out again', () => {
  const lights = new SpellLights(), cast = view('wisp', 40), seen = new Set<string>();
  for (let tick = 40; tick < 60; tick += .5) { const list: PointLight[] = []; cast.tick = tick; lights.begin(); lights.add(cast, shine); lights.pushTo(list); seen.add(JSON.stringify(list.map(({ worldX, worldY, radiusTiles, strengthPerMille, intensityPerMille }) => [worldX, worldY, radiusTiles, strengthPerMille, intensityPerMille]))); }
  expect(seen.size).toBe(1);
});
it('never lets more than three flashes through in any second', () => {
  const gate = new SpellFlashGate(), shown: number[] = [];
  for (let tick = 0; tick < 400; tick += 3) if (gate.allows(tick, tick)) shown.push(tick);
  expect(shown.length).toBeGreaterThan(20);
  for (const from of shown) expect(shown.filter(tick => tick >= from && tick < from + 20).length).toBeLessThanOrEqual(MAX_FLASHES_PER_SECOND);
  const again = new SpellFlashGate(); expect([again.allows(5, 10), again.allows(5, 10)]).toEqual([true, true]);
});
it('answers a hit with a slow glow instead of a flash when flashes are reduced', () => {
  const peak = (calm: boolean): number[] => [14, 15, 16, 18].map(tick => { const lights = new SpellLights(), list: PointLight[] = []; lights.begin(); lights.add(view('fire', tick), { ...shine, calm }); lights.pushTo(list); return Math.max(...list.map(light => light.intensityPerMille! * light.strengthPerMille! / 1000)); });
  const loud = peak(false), calm = peak(true);
  expect(loud[0]).toBeGreaterThan(1700); expect(Math.max(...calm)).toBeLessThanOrEqual(1400); expect(calm[0]).toBeLessThan(calm[2]!);
});
it('adds a faint pool by day and takes light away for a dark spell', () => {
  const dark = { ...fire, id: 'dark', lights: [{ phase: 'impact', at: 'aim', colour: [40, 44, 40], tiles: 2, curve: [0, 1, 20, 1], dark: true }] } as const, day = { r: 255, g: 255, b: 255 };
  const middle = (effect: typeof fire): number => {
    const canvas = createCanvas(140, 90), context = canvas.getContext('2d'); context.fillStyle = '#808080'; context.fillRect(0, 0, 140, 90);
    const lights = new SpellLights(), cast = view('fire', 16); cast.effect = effect; lights.begin(); lights.add(cast, shine);
    if (effect !== fire) { expect(lights.count).toBe(0); expect(lights.shades).toBe(1); }
    lights.compose(context as unknown as CanvasRenderingContext2D, { x: 0, y: 0, scale: 1 }, day, false); return context.getImageData(96, 53, 1, 1).data[0]!;
  };
  expect(middle(fire)).toBeGreaterThan(140); expect(middle(dark as never)).toBeLessThan(60); expect(MAX_SPELL_SHADES).toBe(4);
});

it('turns a drawing with the flight', () => {
  const seen: number[] = [], art: SpellArt = { id: 'arrow', width: 4, height: 4, anchorX: 2, anchorY: 2, frames: 8, shade: (_x, _y, _p, frame) => { seen.push(frame); return 0; } };
  const effect: SpellEffect = { ...fire, layers: [{ kind: 'sprite', phase: 'flight', at: 'head', depth: 'front', art, turn: true }] };
  for (const [to, frame] of [[{ x: 90, y: 30 }, 0], [{ x: 30, y: 80 }, 2], [{ x: 2, y: 30 }, 4], [{ x: 30, y: 2 }, 6]] as const) { const flying = view('fire', 8); flying.effect = effect; Object.assign(flying.places.aim, to); placeSpellHead(flying); seen.length = 0; picture(flying); expect(new Set(seen)).toEqual(new Set([frame])); }
});
it('lets a bolt jump from one creature to the next, and lights each as it is reached', () => {
  const effect: SpellEffect = { ...fire, layers: [{ kind: 'arc', phase: 'impact', at: 'aim', end: 'aim', depth: 'front', bend: 0, every: 2, width: 1, branches: 0, tone: [0, 1], hop: 3 }],
    lights: [0, 1].map(cell => ({ phase: 'impact', at: 'aim', cell, colour: [255, 255, 255], tiles: 3, curve: [cell * 3 + 2, 0, cell * 3 + 3, 1, 30, 1] })) };
  const jump = view('fire', 0); jump.effect = effect; jump.cells.set([110, 20, 20, 20]); jump.cellCount = 2;
  const reach = (tick: number): [boolean, boolean, number] => {
    jump.tick = tick; const { pixels, width } = picture(jump), at = (x: number, y: number): boolean => { for (let j = -2; j <= 2; j += 1) if (pixels[((y + j) * width + x) * 4 + 3]! > 0) return true; return false; };
    const lights = new SpellLights(); lights.begin(); lights.add(jump, { calm: false, centreX: 60, centreY: 40, elevation: 0, own: true }); return [at(110, 20), at(60, 20), lights.count];
  };
  expect(reach(15)).toEqual([false, false, 0]); expect(reach(17.5)).toEqual([true, false, 1]); expect(reach(20.5)).toEqual([true, true, 2]);
  // One target less: no light is left behind on a cell that is not there.
  jump.cellCount = 1; expect(reach(20.5)).toEqual([true, false, 1]);
});
