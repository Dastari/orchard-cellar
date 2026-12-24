import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { GameUiRuntime } from './game-host/runtime.js';
import type { UiPoint, UiRect } from './geometry.js';
import type { UiKitArt } from './kit/components/art.js';
import type { UiHelmModel } from './kit/components/helm-game.js';
import { uiTestArt } from './kit/lab/testing/art.js';
import { TouchControls, touchControlLayout, touchHelmLayout } from './touch-controls.js';

let art: UiKitArt;
beforeAll(async () => { art = await uiTestArt(); });
const cleanup: (() => void)[] = [];
afterEach(() => { cleanup.splice(0).forEach(done => done()); });
const helm: UiHelmModel = { heading: 0, windFrom: .5, sail: 1, steer: 0, anchor: 'up', compass: false, words: 'Half sail, wind from behind' };
function fixture() {
  const onAction = vi.fn(), onSail = vi.fn(), controls = new TouchControls(art, onAction, true), runtime = new GameUiRuntime(); controls.onSail = onSail;
  controls.setBounds(844, 390); runtime.register({ id: 'touch', root: controls.root, priority: 10, active: () => controls.visible, blocking: () => false });
  cleanup.push(() => { runtime.dispose(); controls.dispose(); });
  const finger = (type: 'down' | 'move' | 'up' | 'cancel', point: UiPoint, pointerId = 1) => runtime.pointer({ type, point, pointerId, pointerType: 'touch', isPrimary: pointerId === 1, button: 0 }, { hostId: 'touch' });
  return { controls, onAction, onSail, finger };
}
const centre = (r: UiRect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

describe('thumbs at the helm', () => {
  const at = touchHelmLayout(844, 390), tiller = centre(at.tiller);
  it('steers with the tiller and lets it spring back', () => {
    const { controls, finger } = fixture(); controls.setHelm(helm);
    finger('down', tiller); expect(controls.direction).toBe('idle');
    finger('move', { x: tiller.x + 30, y: tiller.y }); expect(controls.direction).toBe('right');
    finger('move', { x: tiller.x - 200, y: tiller.y - 90 }); expect(controls.direction).toBe('left');
    finger('up', { x: tiller.x - 200, y: tiller.y }); expect(controls.direction).toBe('idle');
  });
  it('sets the sails with the other thumb while the tiller is pulled', () => {
    const { controls, onAction, onSail, finger } = fixture(); controls.setHelm(helm);
    finger('down', { x: tiller.x + 30, y: tiller.y }); finger('down', centre(at.more), 2);
    expect(onSail.mock.calls).toEqual([['up']]); expect(controls.direction).toBe('upRight');
    finger('up', centre(at.more), 2); expect(controls.direction).toBe('right');
    finger('down', centre(at.less), 3); expect(onSail).toHaveBeenLastCalledWith('down'); expect(controls.direction).toBe('downRight');
    finger('cancel', centre(at.less), 3); finger('up', tiller); expect(controls.direction).toBe('idle'); expect(onAction).not.toHaveBeenCalled();
  });
  it('sends anchor and tying up the way their keys go, once for a press', () => {
    const { controls, onAction, finger } = fixture(); controls.setHelm(helm);
    finger('down', centre(at.anchor)); finger('move', tiller); finger('up', tiller); finger('down', centre(at.leave)); finger('up', centre(at.leave));
    expect(onAction.mock.calls).toEqual([['dodge'], ['interact']]);
  });
  it('gives the corners back to stick and actions on land, and drops what a finger still holds', () => {
    const { controls, onAction, onSail, finger } = fixture(), land = touchControlLayout(844, 390); controls.setHelm(helm);
    finger('down', { x: tiller.x + 30, y: tiller.y }); expect(controls.direction).toBe('right');
    controls.setHelm(null); expect(controls.direction).toBe('idle'); finger('up', tiller);
    finger('down', centre(land.jumpButton)); finger('up', centre(land.jumpButton)); expect(onAction.mock.calls).toEqual([['jump']]); expect(onSail).not.toHaveBeenCalled();
    finger('down', land.joystickCenter); finger('move', { x: land.joystickCenter.x, y: land.joystickCenter.y - 25 }); expect(controls.direction).toBe('up');
    controls.setHelm(helm); expect(controls.direction).toBe('idle');
  });
  it('keeps the parts apart and on the screen, for either hand and on small screens', () => {
    for (const [width, height] of [[844, 390], [390, 844], [360, 740], [320, 180], [422, 195], [568, 320]] as const) for (const swapped of [false, true]) for (const bottomOffset of [0, 120]) {
      const parts = Object.entries(touchHelmLayout(width, height, { swapped, bottomOffset })) as [string, UiRect][], name = `${width}x${height} ${swapped} ${bottomOffset}`;
      for (const [part, r] of parts) expect(r.x >= 0 && r.y >= 28 && r.x + r.width <= width && r.y + r.height <= height, `${name} ${part} ${JSON.stringify(r)}`).toBe(true);
      parts.forEach(([one, a], index) => parts.slice(index + 1).forEach(([other, b]) =>
        expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height, `${name} ${one} ${other}`).toBe(false)));
    }
  });
});
