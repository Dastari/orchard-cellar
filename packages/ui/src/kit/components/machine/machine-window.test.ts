import { beforeAll, describe, expect, it, vi } from 'vitest';
import { setPixelTextDensity, withPixelTextZoom } from '../../../pixel-ui.js';
import type { UiKitArt } from '../art.js';
import { UI_MACHINE_SAMPLES, uiMachineSample } from '../../lab/machine-samples.js';
import { uiTestArt } from '../../lab/testing/art.js';
import { UiElement } from '../../runtime/element.js';
import { UiRoot } from '../../runtime/root.js';
import { layoutUiMachine, UI_MACHINE_WIDTHS, uiMachineShape, type UiMachineArrangement } from './layout.js';
import { uiMachineSpan, type UiMachineWorldPicture } from './model.js';
import { standWorld, type UiMachinePaint } from './paint.js';
import { uiMachineWindow } from './window.js';

let art: UiKitArt;
beforeAll(async () => { art = await uiTestArt(); });
const samples = Object.entries(UI_MACHINE_SAMPLES).flatMap(([machine, states]) => Object.keys(states).map(state => [machine, state] as const));
type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
const meet = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Interface scale and screen: a desktop, a sharp screen at interface scale 1, and a plain one at scale 1. */
const DENSITIES = [[2, 1], [1, 2], [1, 1]] as const;
it.each(samples)('%s, %s: its parts stay clear of each other in every size of letters', (machine, state) => {
  const { model } = uiMachineSample(machine, state), found: string[] = [];
  try { for (const [scale, dpr] of DENSITIES) { setPixelTextDensity(scale, dpr); for (const arrangement of [model.size ?? 'full', 'phone', 'wide'] as UiMachineArrangement[]) {
    const layout = layoutUiMachine(model, arrangement, { bag: true }), boxes = [...layout.slots.map(s => ({ name: s.key, ...s.rect, height: Math.min(28, s.rect.height) })), ...layout.controls.map(c => ({ name: c.action.label, ...c.rect }))];
    boxes.forEach((a, k) => boxes.slice(k + 1).forEach(b => { if (meet(a, b)) found.push(`${scale}x${dpr} ${arrangement}: ${a.name} on ${b.name}`); }));
  } } } finally { setPixelTextDensity(2, 1); }
  expect(found).toEqual([]);
});

it('places its parts with the letters it is drawn in, also between two frames', () => {
  const { model } = uiMachineSample('furnace', 'working'), window = uiMachineWindow({ model, arrangement: 'phone', slot: () => new UiElement({ kind: 'slot' }) }), root = new UiRoot({ art, scale: 1 });
  try {
    setPixelTextDensity(1, 2); root.setZoom(2); root.resize(390, 844, 2); root.mount(window); root.arrange();
    const drawn = withPixelTextZoom(2, () => layoutUiMachine(window.machine, 'phone', {}));
    expect(window.machineLayout.controls).toEqual(drawn.controls);
    window.updateMachine({ ...model, inputNote: 'Bring more' }); expect(window.machineLayout.controls.map(c => c.rect.width)).toEqual(drawn.controls.map(c => c.rect.width));
  } finally { root.dispose(); setPixelTextDensity(2, 1); }
});

describe('one layout for every machine', () => {
  it.each(samples)('%s, %s: the slots and buttons stand inside the window and clear of each other', (machine, state) => {
    const { model } = uiMachineSample(machine, state);
    for (const arrangement of [model.size ?? 'full', 'phone', 'wide'] as UiMachineArrangement[]) {
      const layout = layoutUiMachine(model, arrangement), boxes = [...layout.slots.map(s => ({ name: s.key, ...s.rect, /* A slot's last rows are its shadow, which the next row of a grid may cover. */ height: Math.min(28, s.rect.height) })), ...layout.controls.map(c => ({ name: c.action.label, ...c.rect }))];
      expect(layout.width).toBeLessThanOrEqual(UI_MACHINE_WIDTHS[arrangement]);
      for (const box of boxes) {
        expect(box.x, `${arrangement} ${box.name}`).toBeGreaterThanOrEqual(0); expect(box.x + box.width, `${arrangement} ${box.name}`).toBeLessThanOrEqual(layout.width);
        expect(box.y, `${arrangement} ${box.name}`).toBeGreaterThanOrEqual(0); expect(box.y + box.height, `${arrangement} ${box.name}`).toBeLessThanOrEqual(layout.height);
      }
      boxes.forEach((a, k) => boxes.slice(k + 1).forEach(b => expect(meet(a, b), `${arrangement}: ${a.name} on ${b.name}`).toBe(false)));
      // Every item slot stays, whatever the screen leaves out.
      expect(new Set(layoutUiMachine(model, arrangement, { height: 120 }).slots.map(s => s.key).filter(key => /^(entity|crafting|result)/u.test(key)))).toEqual(new Set(layout.slots.map(s => s.key).filter(key => /^(entity|crafting|result)/u.test(key))));
    }
  });
  it.each(samples)('%s, %s: at most one green button, the one that helps now', (machine, state) => {
    const { model: m } = uiMachineSample(machine, state);
    expect([m.status.action, m.collect, m.made?.action, ...m.controls.left, ...m.controls.right].filter(a => a?.tone === 'green' && !a.disabled).length).toBeLessThanOrEqual(1);
  });
});

it('moves its bars and times by painting, without a new layout or a new element', () => {
  const { model } = uiMachineSample('furnace', 'working'), slot = vi.fn(() => new UiElement({ kind: 'slot' }));
  const window = uiMachineWindow({ model, slot }), root = new UiRoot({ art, scale: 1 }); root.resize(400, 400); root.mount(window); root.arrange();
  const layout = window.machineLayout, elements = root.entries().map(({ element }) => element), made = slot.mock.calls.length;
  const later = { ...model, status: { ...model.status, progress: .9, time: model.status.time?.replace(/\d/gu, '1') } };
  expect(uiMachineShape(later)).toBe(uiMachineShape(model));
  window.updateMachine(later); root.arrange();
  expect(window.machineLayout).toBe(layout); expect(root.entries().map(({ element }) => element)).toEqual(elements); expect(slot).toHaveBeenCalledTimes(made);
  expect(window.machine.status.progress).toBe(.9); root.dispose();
});

it('presses its buttons by the names in the model, and not the ones that are off', () => {
  const { model } = uiMachineSample('furnace', 'out-of-fuel'), pressed = vi.fn(), window = uiMachineWindow({ model, onAction: id => pressed(id), slot: () => undefined });
  const root = new UiRoot({ art, scale: 1 }); root.resize(400, 400); root.mount(window); root.arrange();
  for (const { action } of window.machineLayout.controls) {
    pressed.mockClear(); const button = root.entries().find(({ element }) => element.kind === 'button' && element.label === action.label)!.element, point = { x: button.rect.x + button.rect.width / 2, y: button.rect.y + button.rect.height / 2 };
    for (const type of ['down', 'up'] as const) root.pointer({ type, point, pointerId: 1, button: 0 });
    if (action.disabled) expect(pressed).not.toHaveBeenCalled(); else expect(pressed).toHaveBeenCalledExactlyOnceWith(action.id);
  }
  root.dispose();
});

it('tells a time under a second in tenths, never as nothing', () => {
  expect([0, 0.04, 0.4, 1, 59.6, 300].map(uiMachineSpan)).toEqual(['0 s', '0.1 s', '0.4 s', '1 s', '1 min', '5 min']);
});

it.each([
  ['a pose with one picture', { animations: {}, states: { idle_east: { x: 32, y: 0, width: 16, height: 32 } } }, 1],
  ['a pose that moves', { animations: { idle_east: [{ x: 32, y: 0, width: 16, height: 32 }] }, states: {} }, 1],
  ['a pose it has not', { animations: {}, states: {} }, 0],
])('stands a machine from the world in the well: %s', (_name, metadata, drawn) => {
  const drawImage = vi.fn(), context = { save() {}, beginPath() {}, rect() {}, clip() {}, restore() {}, drawImage } as unknown as CanvasRenderingContext2D;
  const world = { asset: { metadata, image: {}, anchor: [8, 31] }, animation: 'idle_east' } as unknown as UiMachineWorldPicture;
  standWorld({ context, now: 0, still: false } as UiMachinePaint, { art: 'world', world, state: 'idle' }, 50, 90, { x: 0, y: 0, width: 100, height: 100 }, false);
  expect(drawImage).toHaveBeenCalledTimes(drawn);
});
