import { createCanvas, ImageData } from '@napi-rs/canvas';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SPELL_EFFECTS, SPELL_STATE_EFFECTS } from './spell-effect-catalogue.js';
import { crackArt, foxArt } from './spell-effect-forms.js';
import { CHARM_STATES, CHARMS } from './spell-effects-charms.js';
import { createSpellView, placeSpellHead, SPELL_MOTE_BUDGET, SpellArtCache, SpellPainter, STRIDE_TICKS, type SpellArt, type SpellView } from './spell-effects.js';
import { SpellLights } from './spell-lights.js';
import { installCanvasDetail } from './world-detail.js';

beforeAll(() => { vi.stubGlobal('ImageData', ImageData); vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) }); });
afterAll(() => vi.unstubAllGlobals());

const painter = (): SpellPainter => new SpellPainter(new SpellArtCache(1000));
let own: SpellPainter | undefined;
function pixels(view: SpellView): Uint8ClampedArray {
  const canvas = createCanvas(200, 160), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D, options = { calm: false, motes: SPELL_MOTE_BUDGET };
  own ??= painter(); context.imageSmoothingEnabled = false; installCanvasDetail(context, 1); own.art.beginFrame();
  for (const depth of ['ground', 'behind', 'front'] as const) for (const lit of [true, false]) own.paint(context, view, depth, lit, { x: 0, y: 0, scale: 1 }, options);
  return canvas.getContext('2d').getImageData(0, 0, 200, 160).data;
}
function at(id: string, tick: number, change: Partial<SpellView> = {}): SpellView {
  const view = createSpellView((SPELL_EFFECTS.get(id) ?? SPELL_STATE_EFFECTS.get(id))!), { places } = view;
  Object.assign(view, { id: 3, start: 0, release: 6, impact: 10, tick }, change);
  for (const place of ['tip', 'origin'] as const) Object.assign(places[place], { x: 50, y: 60 });
  for (const place of ['caster', 'follower'] as const) Object.assign(places[place], { x: 46, y: 84 });
  for (const place of ['ground', 'target', 'aim'] as const) Object.assign(places[place], { x: 110, y: 90 }); places.aim.y -= view.effect.aimLift;
  placeSpellHead(view); return view;
}
const shine = { calm: false, centreX: 100, centreY: 80, elevation: 0, own: false };
const looks = (art: SpellArt, frame: number): number[] => { const out: number[] = []; for (let y = -art.anchorY; y < art.height - art.anchorY; y += 1) for (let x = -art.anchorX; x < art.width - art.anchorX; x += 1) out.push(art.shade!(x + .5, y + .5, frame / art.frames, frame)); return out; };

describe('the spells of the books of charms', () => {
  it('knows all fourteen and the eight things they leave on somebody', () => {
    expect(CHARMS.map(effect => effect.id)).toEqual(['warm_breeze', 'calm', 'hanging_lantern', 'lift', 'root_bridge', 'fair_wind', 'arrow_shell', 'mist_veil', 'stone_skin', 'chain_of_light', 'mirror', 'spirit_friend', 'quake', 'starfall']);
    for (const effect of CHARMS) expect(SPELL_EFFECTS.get(effect.id)).toBe(effect);
    for (const state of CHARM_STATES) expect(SPELL_STATE_EFFECTS.get(state.id)).toBe(state);
  });

  it.each(CHARMS.map(effect => effect.id))('%s shows something while it gathers, as it goes and where it lands', id => {
    for (const tick of [4, 7, 14]) expect(pixels(at(id, tick)).some(Boolean), `tick ${tick}`).toBe(true);
  });

  it.each(CHARMS.map(effect => effect.id))('%s throws light at the hand and where it lands', id => {
    // The bridge grows from tile to tile and stars fall one by one, the others light one place.
    for (const tick of [3, id === 'starfall' ? 26 : 14]) { const lights = new SpellLights(), view = at(id, tick); if (id === 'root_bridge' || id === 'starfall') { view.cellCount = 5; view.cells.fill(100); }
      lights.begin(); lights.add(view, shine); expect(lights.count, `tick ${tick}`).toBeGreaterThan(0); }
  });
});

describe('something that goes about', () => {
  it('looks where it goes: the second half of the frames is the first one turned round', () => {
    const fox = foxArt('test-fox', 'walk', [0, 5]), half = fox.frames / 2;
    for (let frame = 0; frame < half; frame += 1) {
      const right = looks(fox, frame), left = looks(fox, frame + half), mirrored: number[] = [];
      for (let row = 0; row < right.length; row += fox.width) mirrored.push(...right.slice(row, row + fox.width).reverse());
      expect(left).toEqual(mirrored);
    }
  });

  it('stands, walks and bites, one at a time', () => {
    const rest = { tick: 40 }, stand = pixels(at('spirit_friend', 40, rest)), walk = pixels(at('spirit_friend', 40, { walking: true })), bite = pixels(at('spirit_friend', 40, { hit: 38 }));
    expect(walk).not.toEqual(stand); expect(bite).not.toEqual(stand);
    // A bite ends the step: it looks the same whether it walked or stood.
    expect(pixels(at('spirit_friend', 40, { hit: 38, walking: true }))).toEqual(bite);
    expect(pixels(at('spirit_friend', 40, { hit: 40 - STRIDE_TICKS, walking: true }))).toEqual(walk);
    expect(pixels(at('spirit_friend', 40, { heading: -1 }))).not.toEqual(stand);
  });
});

it('keeps what stays until its row goes, and then lets it end', () => {
  for (const id of ['hanging_lantern', 'mist_veil', 'spirit_friend']) {
    expect(pixels(at(id, 4000)).some(Boolean), id).toBe(true);
    expect(pixels(at(id, 4004, { ended: 4000 })).some(Boolean), id).toBe(true);
    expect(pixels(at(id, 4100, { ended: 4000 })).some(Boolean), id).toBe(false);
  }
});

it('breaks the ground into plates from the middle outwards and closes it again', () => {
  const open = crackArt('test-open', 40, 5, [0, 4], 'open'), close = crackArt('test-close', 40, 5, [0, 4], 'close'), count = (art: SpellArt, frame: number): number => looks(art, frame).filter(tone => tone >= 0).length;
  for (let frame = 1; frame < open.frames; frame += 1) expect(count(open, frame)).toBeGreaterThanOrEqual(count(open, frame - 1));
  expect(count(close, close.frames - 1)).toBeLessThan(count(close, 0));
  expect(looks(open, open.frames - 1)).toEqual(looks(crackArt('again', 40, 5, [0, 4], 'open'), open.frames - 1));
});
