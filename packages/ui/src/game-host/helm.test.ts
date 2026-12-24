import { mkdirSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { barSlot } from '@orchard/sim/inventory-layout';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { UiRect } from '../geometry.js';
import type { UiKitArt } from '../kit/components/art.js';
import { uiHelmSize, uiHelmWords, type UiHelmModel } from '../kit/components/helm-game.js';
import { uiTestArt } from '../kit/lab/testing/art.js';
import { touchHelmLayout } from '../touch-control-layout.js';
import { TouchControls } from '../touch-controls.js';
import { GameHelm, gameHelmPlace } from './helm.js';
import { GameHud, type GameHudModel } from './hud.js';

let art: UiKitArt;
beforeAll(async () => { art = await uiTestArt(); });
const meet = (a: UiRect, b: UiRect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const helm: UiHelmModel = { heading: .25, windFrom: .8, sail: 1, steer: 1, anchor: 'up', compass: true, words: 'Half sail, wind from the side' };
/** Everything a captain can have on screen: both bars, compass and Field Map, marks on the rim, and an effect. */
const laden: Partial<GameHudModel> = { instruments: { compass: true, fieldMap: true }, mapMarks: [], spellBars: { shown: 0, upper: 1, both: true, armedSlot: null, stacks: [{ slot: barSlot(1, 0), stack: { itemKind: 'spell:fire', quantity: 1 } }] } };
const hudModel = (touch: boolean, preferences: { swapped: boolean; bottomOffset: number }, target: boolean, full = false): GameHudModel => ({
  sessionKey: 'a', zone: { title: 'Orchard', onlineCount: 1 }, minimapTrackingEnabled: true, touchControls: { enabled: touch, preferences },
  inventory: { hotbar: [], mainHand: null, selectedSlot: 0, balanceBronze: 34_673n }, controls: { build: true }, effects: [], ticksPerSecond: 20,
  player: { id: 'self', values: { health: 80, maxHealth: 100, mana: 20, maxMana: 100, vigour: 30, maxVigour: 100 }, hunger: { current: 20, maximum: 100 } },
  ...(target ? { target: { id: 't', name: 'Pike', values: { health: 8, maxHealth: 10 } } } : {}),
  ...(full ? laden : {}),
});
function hud(width: number, height: number, model: GameHudModel) {
  const nothing = vi.fn(), host = new GameHud(art, { selectHotbar: nothing, toggleInventory: nothing, toggleCrafting: nothing, toggleBuild: nothing, openSystem: nothing, openOnlinePlayers: nothing, clearTarget: nothing },
    { itemLabel: stack => stack.itemKind, drawItem: nothing, drawPlayerHead: nothing, drawTargetPortrait: nothing, drawMinimap: nothing, drawMoon: nothing, drawEffect: nothing });
  host.resize(width, height); host.update(model);
  return host;
}

/** The second bar, where both are on screen. */
const upperBar = (host: GameHud): UiRect | null => host.twoBars ? host.roots.hotbarVitals.entries().find(({ element }) => element.id === 'game.hud.spell-bar')!.element.rect : null;

describe('the helm over the game', () => {
  const screens = [[640, 360, false], [960, 540, false], [844, 390, true], [667, 375, true], [390, 844, true], [360, 740, true], [1180, 820, true]] as const;
  it.each(screens)('stands clear of the HUD and the thumbs at %i x %i, touch %s', (width, height, touch) => {
    for (const swapped of touch ? [false, true] : [false]) for (const bottomOffset of touch ? [0, 60, 120] : [0]) for (const target of [false, true]) for (const full of [false, true]) {
      const preferences = { swapped, bottomOffset }, host = hud(width, height, hudModel(touch, preferences, target, full)), places = host.places, name = JSON.stringify({ width, height, swapped, bottomOffset, target, full });
      const screen = { width, height, touch, preferences, hud: places }, place = (gameHelmPlace(screen) ?? gameHelmPlace(screen, true))!;
      expect(place, name).not.toBeNull();
      expect(place.x >= 0 && place.x + place.width <= width && place.y >= height / 2 + 30, name).toBe(true);
      for (const other of [places.bars, places.target, places.map, places.effects, upperBar(host), ...places.rest, ...(touch ? Object.values(touchHelmLayout(width, height, preferences)) as UiRect[] : [])])
        if (other !== null) expect(other.width > 0 && meet(place, other), `${name} ${JSON.stringify([place, other])}`).toBe(false);
      // The thumbs keep off the slots and the switch of the bars.
      if (touch && bottomOffset === 0) for (const thumb of Object.values(touchHelmLayout(width, height, preferences)) as UiRect[]) for (const other of [places.bars, places.target, places.map, ...places.rest])
        if (other !== null) expect(meet(thumb, other), `${name} thumb ${JSON.stringify([thumb, other])}`).toBe(false);
      const out = process.env['ORCHARD_HELM_EVIDENCE'];
      if (out) {
        const canvas = createCanvas(width * 2, height * 2), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D, controls = new TouchControls(art, vi.fn(), touch), shown = new GameHelm(art);
        context.fillStyle = '#1e96e4'; context.fillRect(0, 0, width * 2, height * 2); context.scale(2, 2); context.imageSmoothingEnabled = false;
        controls.setPreferences(preferences); controls.setBounds(width, height); controls.setHelm(helm); controls.draw(context); host.draw(context);
        shown.update(helm, { width, height, touch, preferences, hud: places }); shown.draw(context);
        mkdirSync(out, { recursive: true }); writeFileSync(`${out}/${width}x${height}-${swapped ? 'swapped' : 'plain'}-${bottomOffset}${target ? '-target' : ''}${full ? '-full' : ''}.png`, canvas.toBuffer('image/png'));
        controls.dispose(); shown.dispose();
      }
      host.dispose();
    }
  });
  it('leaves screens without room to the line of words, and paints nothing on land', () => {
    const preferences = { swapped: false, bottomOffset: 0 }, host = hud(422, 195, hudModel(true, preferences, false)), view = new GameHelm(art);
    view.update(helm, { width: 422, height: 195, touch: true, preferences, hud: host.places }); expect(view.bounds).toBeNull();
    view.update(null, { width: 640, height: 360, touch: false, preferences, hud: host.places }); expect(view.bounds).toBeNull();
    const canvas = createCanvas(640, 360), context = canvas.getContext('2d'); view.draw(context as unknown as CanvasRenderingContext2D);
    expect(context.getImageData(0, 0, 640, 360).data.every(value => value === 0)).toBe(true);
    host.dispose(); view.dispose();
  });
  it('never cuts the line of words: where the letters are wide only the wind is left', () => {
    for (const touch of [false, true]) for (const wind of ['from behind', 'from ahead', 'from the side']) for (const sail of ['Sails down', 'Half sail', 'Pushing astern']) {
      const { width } = uiHelmSize(touch), line = `${sail}, wind ${wind}`;
      expect(uiHelmWords(line, width, text => text.length * 3)).toBe(line);
      const short = uiHelmWords(line, width, text => text.length * 6.5); expect(short).toBe(`Wind ${wind}`); expect(short.length * 6.5).toBeLessThanOrEqual(width);
    }
    expect(uiHelmWords('Anchor coming up', 60, text => text.length * 6)).toBe('Anchor coming up');
  });
  it('lifts prompt and notice over the helm, and leaves them alone without one', () => {
    const preferences = { swapped: false, bottomOffset: 0 }, host = hud(390, 844, hudModel(true, preferences, false)), view = new GameHelm(art);
    const at = (y: number, x = 195) => ({ text: 'a', anchor: { x, y } }), labels = { prompt: at(740), toast: at(720), tooltip: null };
    expect(view.keepClear(labels)).toBe(labels);
    view.update(helm, { width: 390, height: 844, touch: true, preferences, hud: host.places });
    const top = view.bounds!.y, lifted = view.keepClear(labels);
    expect([lifted.prompt!.anchor.y, lifted.toast!.anchor.y]).toEqual([top - 4, top - 24]);
    expect(view.keepClear({ ...labels, prompt: null }).toast!.anchor.y).toBe(top - 4);
    const high = { ...labels, prompt: at(80), toast: at(60) }; expect(view.keepClear(high)).toBe(high);
    // Over the purse it is not in their way.
    const wide = hud(640, 360, hudModel(false, preferences, false)), low = { ...labels, prompt: at(280, 320), toast: at(260, 320) };
    view.update(helm, { width: 640, height: 360, touch: false, preferences, hud: wide.places }); expect(view.bounds!.x).toBeGreaterThan(480); expect(view.keepClear(low)).toBe(low);
    wide.dispose(); host.dispose(); view.dispose();
  });
  it('shows no north to a captain without a compass: turning ship and wind together changes nothing', () => {
    const host = hud(640, 360, hudModel(false, { swapped: false, bottomOffset: 0 }, false)), view = new GameHelm(art);
    const picture = (model: UiHelmModel) => {
      const canvas = createCanvas(640, 360), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
      view.update(model, { width: 640, height: 360, touch: false, preferences: { swapped: false, bottomOffset: 0 }, hud: host.places }); view.draw(context);
      return Buffer.from(context.getImageData(0, 0, 640, 360).data.buffer).toString('base64');
    };
    const turned = { ...helm, heading: helm.heading + .25, windFrom: helm.windFrom + .25 };
    expect(picture({ ...turned, compass: false })).toBe(picture({ ...helm, compass: false }));
    expect(picture(turned)).not.toBe(picture(helm));
    host.dispose(); view.dispose();
  });
});
