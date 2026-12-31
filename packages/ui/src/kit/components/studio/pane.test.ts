import { createCanvas } from '@napi-rs/canvas';
import { expect, it, vi } from 'vitest';
import { uiTestArt } from '../../lab/testing/art.js';
import { UI_GROUNDS } from '../../skin/grounds.js';
import { uiElementGround, uiElementTextContrast } from '../art.js';
import { ui } from '../index.js';
import { UiRoot } from '../../runtime/root.js';
import { paintStudioPicture } from './picture.js';

it('is as large as it is said to be, rim and all, also when it takes the height that is left', () => {
  const root = new UiRoot({ scale: 1 }); root.resize(400, 300);
  const fixed = ui.studio.pane({ id: 'fixed', title: 'A house', width: 180, height: 120, children: [] }), tall = ui.studio.pane({ id: 'tall', title: 'A house', width: 150, height: 'grow', children: [] });
  root.mount(ui.flex({ direction: 'row', width: 'grow', height: 'grow' }, [fixed, tall])); root.arrange();
  expect(ui.studio.paneWidth(fixed), 'before it is laid out too').toBe(180); expect(ui.studio.paneWidth(ui.flex({}, []))).toBe(0);
  expect(fixed.rect).toMatchObject({ width: 180, height: 120 }); expect(tall.rect).toMatchObject({ width: 150, height: 300 });
});
it('puts what stands in it on the dark glass, and other windows not', () => {
  const root = new UiRoot({ scale: 1 }); root.resize(400, 300); const inside = ui.text('Oak'), outside = ui.text('Oak');
  root.mount(ui.flex({ direction: 'row' }, [ui.studio.pane({ id: 'pane', title: 'Wood', children: [inside] }), ui.window({ id: 'letter', title: 'Wood', children: [outside] })])); root.arrange();
  expect(uiElementGround(inside)).toBe(UI_GROUNDS.pane); expect(uiElementGround(outside)).not.toBe(UI_GROUNDS.pane);
});
/** The mean light of one button, 0 to 255. */
async function light(ground: 'pane' | 'window'): Promise<number> {
  const root = new UiRoot({ art: await uiTestArt(), scale: 1 }); root.resize(240, 120); const button = ui.button({ id: 'line', label: 'Name', children: [ui.text('Name')], layout: { width: 'grow' } }), rest = { id: 'w', title: 'Facts', children: [button] };
  root.mount(ground === 'pane' ? ui.studio.pane({ ...rest, width: 200 }) : ui.window(rest)); const canvas = createCanvas(240, 120), context = canvas.getContext('2d'); root.draw(context as unknown as CanvasRenderingContext2D);
  const { x, y, width, height } = button.rect, { data } = context.getImageData(x + 3, y + 3, width - 6, height - 6); let sum = 0; for (let at = 0; at < data.length; at += 4) sum += data[at]! + data[at + 1]! + data[at + 2]!; return sum / (data.length / 4 * 3);
}
it('has no light slabs for the lines of a form', async () => { expect(await light('pane')).toBeLessThan(90); expect(await light('window')).toBeGreaterThan(await light('pane')); });
it('keeps the words of such a line light, and quieter where it cannot be pressed', () => {
  const root = new UiRoot({ scale: 1 }); root.resize(300, 200); const live = ui.text('Name'), off = ui.text('Name'), line = (id: string, text: typeof live, disabled = false) => ui.button({ id, label: 'Name', disabled, children: [text] });
  root.mount(ui.studio.pane({ id: 'w', title: 'Facts', children: [line('live', live), line('off', off, true)] })); expect(uiElementTextContrast(live).color).toBe(UI_GROUNDS.pane.text); expect(uiElementTextContrast(off).color).toBe(UI_GROUNDS.pane.muted);
});
it('gives a word the same width whether it is chosen or not, so its neighbours stay', () => {
  const width = (chosen: boolean) => { const root = new UiRoot({ scale: 1 }); root.resize(300, 40); const word = root.mount(ui.studio.word({ id: 'word', label: 'Furniture', chosen, onPress: () => undefined })); root.arrange(); return word.rect.width; };
  expect(width(true)).toBe(width(false));
});
it('shows a large picture where the finest art falls whole on the screen', () => {
  const drawn = (screen: number, room: number) => {
    const canvas = createCanvas(16, 16), context = createCanvas(room * screen, room * screen).getContext('2d'); context.scale(screen, screen); const seen = vi.spyOn(context, 'drawImage');
    paintStudioPicture(context as unknown as CanvasRenderingContext2D, {} as never, { image: canvas as unknown as CanvasImageSource, frame: { x: 0, y: 0, width: 16, height: 16 }, density: 1 }, { x: 0, y: 0, width: room, height: room }, '#fff'); return Number(seen.mock.calls[0]![7 as never]) * screen / 16;
  };
  expect(drawn(2, 90)).toBe(8); expect(drawn(3, 90)).toBe(16);
  // Below eight pixels for one the step would be too large, and half steps are even enough.
  expect(drawn(1, 110)).toBe(6.5);
});
