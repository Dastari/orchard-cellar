import { beforeAll, expect, it, vi } from 'vitest';
import { createCanvas } from '@napi-rs/canvas';
import { uiTestArt } from '../lab/testing/art.js';
import { UiRoot } from '../runtime/root.js';
import type { UiElement } from '../runtime/element.js';
import { uiText } from './text.js';
import { uiButton } from './button.js';
import { uiWindow } from './window.js';
import { uiChoiceButton } from './social.js';
import { uiDialogue } from './dialogue.js';
import type { UiKitArt } from './art.js';
import * as pixel from '../../pixel-ui.js';

let art: UiKitArt;
beforeAll(async () => { art = await uiTestArt(); });

/** Every string the pixel font draws while the tree paints. */
function painted(view: UiElement): string[] {
  vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
  const drawn: string[] = [];
  const plain = vi.spyOn(pixel, 'drawPixelText').mockImplementation((_c, _p, text) => { drawn.push(String(text)); });
  const outlined = vi.spyOn(pixel, 'drawOutlinedPixelText').mockImplementation((_c, _p, text) => { drawn.push(String(text)); });
  const root = new UiRoot({ art, scale: 1 }); root.resize(640, 360); root.mount(view); root.arrange();
  root.drawInContext(createCanvas(640, 360).getContext('2d') as unknown as CanvasRenderingContext2D, 0);
  root.dispose(); plain.mockRestore(); outlined.mockRestore();
  return drawn;
}

it('paints every word as it was written, in windows and outside them', () => {
  const view = uiWindow({ id: 'case', title: 'Update ready', children: [uiText('Recipe book'), uiText('Reload to update.', { wrap: true }),
    uiButton({ label: 'Place in grid', onPress: () => {} }), uiChoiceButton({ label: 'Sign out', onPress: () => {} })] });
  expect(painted(view)).toEqual(expect.arrayContaining(['Update ready', 'Recipe book', 'Reload to update.', 'Place in grid', 'Sign out']));
});

it('paints a conversation as it was written', () => {
  const drawn = painted(uiDialogue({ model: { id: 'greeting', speaker: 'Marlow', body: 'Well met, traveller.', choices: [{ id: 'shop', label: 'Let me see what you have to offer.' }] },
    choose: () => {}, onClose: () => {} }));
  expect(drawn).toContain('Let me see what you have to offer.');
  expect(drawn.join('')).toContain('Well met, traveller.');
});
