import { fitText } from './brush.js';
import { behind, type CampBehind } from './cards.js';
import { footnotes, wordmark, type Backdrop } from './choose.js';
import type { CampScreen } from './host.js';
import { campShape, footRoom, sideRoom } from './model.js';
import { BENCH, beamHeight, bench, button, dock, namePlate, panel, say, tube } from './parts.js';
import { LOOK } from './tones.js';
import type { CampUi } from './ui.js';

export interface CampLoadingModel extends CampBehind {
  /** What is done right now, in a few words. */
  readonly step: string;
  /** 0 to 100. */
  readonly value: number;
  /** It takes long: offers the way back, when there is one. */
  readonly slow?: boolean;
  readonly account?: string; readonly version?: string;
}
const SLOW = 'This takes longer than usual', BACK = 'Back to characters';
const down = (value: number): number => Math.floor(value / 2) * 2, even = (value: number): number => Math.round(value / 2) * 2;

/** On the way into the world: the same camp, and one bar. */
export function loadingScreen(back: Backdrop, model: CampLoadingModel, deeds: { readonly back?: () => void } = {}): CampScreen {
  const { hero } = model, slow = model.slow === true, step = slow ? SLOW : model.step, part = Math.max(0, Math.min(1, model.value / 100)), percent = `${Math.round(part * 100)} %`, way = slow && deeds.back ? deeds.back : undefined;
  const desk = (c: CampUi): void => {
    const m = even(c.width / 2), top = c.height - BENCH;
    behind(c, back, model, top); wordmark(c, back.pictures, m, 8, { zoom: 2, center: true });
    if (hero) namePlate(c, m, Math.min((back.scene.spots[0]?.y ?? top) + 21, top - 55), hero.name, hero.line);
    const b = bench(c), room = way ? 200 : 0, w = Math.min(640, c.width - 80 - room * 2), x = Math.round(m - w / 2);
    say(c, x, b.y + 13, step, { face: 'title' }); say(c, x + w, b.y + 13, percent, { face: 'title', colour: LOOK.beam, align: 'right' }); tube(c, x, b.y + 36, w, part);
    if (way) button(c, { id: 'back', label: BACK, x: c.width - 16 - 192 - c.width % 2, y: even(b.mid - 21), w: 192, h: 44, run: way }, { icon: 'left' });
    footnotes(c, b.foot, model.account ? `Signed in as ${model.account}` : '', model.version ?? '');
  };
  const upright = (c: CampUi): void => {
    const w = Math.min(c.width - 32, 440), x = Math.round((c.width - w) / 2), foot = c.height - footRoom(c), top = even(foot - 78 - (way ? 56 : 0)), plate = c.height >= 560 ? 158 : 120;
    behind(c, back, model, hero ? top - plate : top); wordmark(c, back.pictures, c.width / 2, c.height >= 760 ? 52 : 14, { center: true });
    if (hero) namePlate(c, even(Math.min(c.width - 100, back.scene.spots[0]?.x ?? c.width / 2)), top - plate + 14, hero.name, hero.line);
    dock(c, top);
    say(c, x, top + 30, step, { face: 'title' }); say(c, x + w, top + 30, percent, { face: 'title', colour: LOOK.gold, align: 'right' }); tube(c, x, top + 58, w, part);
    if (way) button(c, { id: 'back', label: BACK, x: even(x), y: even(top + 82), w: down(w), h: 44, run: way }, { icon: 'left' });
  };
  const flat = (c: CampUi): void => {
    const B = beamHeight(c), side = sideRoom(c), w = down(Math.min(330, c.width - side * 2)), h = B + 66 + (way ? 52 : 0), x = even(c.width - side - w), y = even(Math.max(6, c.height - 28 - h));
    behind(c, back, model, 0); wordmark(c, back.pictures, Math.max(8, Math.min(144, x - 200)), 8);
    const f = panel(c, x, y, w, h, { title: hero ? hero.line : 'Loading', see: .9 }), W = w - 40;
    say(c, x + 20, f.y + 6, fitText(step, W - 50)); say(c, x + 20 + W, f.y + 6, percent, { face: 'bold', colour: LOOK.gold, align: 'right' }); tube(c, x + 20, f.y + 28, W, part);
    if (way) button(c, { id: 'back', label: BACK, x: even(x + 20), y: even(f.y + 48), w: down(W), h: 44, run: way }, { icon: 'left' });
  };
  return { name: 'loading', first: 'back', layers: [c => { const shape = campShape(c.width, c.height); (shape === 'desk' ? desk : shape === 'upright' ? upright : flat)(c); }] };
}
