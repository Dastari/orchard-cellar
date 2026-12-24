import { fitText } from './brush.js';
import { behind, type CampBehind } from './cards.js';
import { wordmark, type Backdrop } from './choose.js';
import type { CampScreen } from './host.js';
import { campShape, footRoom, sideRoom } from './model.js';
import { BENCH, beamHeight, bench, button, dock, middle, namePlate, over, panel, plank, say, tube } from './parts.js';
import { LOOK } from './tones.js';
import type { CampUi } from './ui.js';

export interface CampLoadingModel extends CampBehind {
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
  const { hero } = model, slow = model.slow === true, part = Math.max(0, Math.min(1, model.value / 100)), percent = `${Math.round(part * 100)} %`, way = slow && deeds.back ? deeds.back : undefined;
  /** The bar with its per cent at the right end, and nothing beside them. */
  const bar = (c: CampUi, x: number, mid: number, w: number, colour: string = LOOK.gold): void => { tube(c, x, mid - 6, w - 58, part); say(c, x + w, middle(mid - 7, 14, 'title'), percent, { face: 'title', colour, align: 'right' }); };
  const desk = (c: CampUi): void => {
    const m = even(c.width / 2), top = c.height - BENCH;
    behind(c, back, model, top); wordmark(c, back.pictures, m, 8, { zoom: 2, center: true });
    if (hero) namePlate(c, m, Math.min((back.scene.spots[0]?.y ?? top) + 21, top - 55), hero.name, hero.line);
    const b = bench(c), room = way ? 200 : 0, w = Math.min(640, c.width - 80 - room * 2), x = Math.round(m - w / 2);
    if (slow) { say(c, x, b.y + 13, SLOW, { face: 'title' }); say(c, x + w, b.y + 13, percent, { face: 'title', colour: LOOK.beam, align: 'right' }); tube(c, x, b.y + 36, w, part); }
    else bar(c, x, b.mid, w, LOOK.beam);
    if (way) button(c, { id: 'back', label: BACK, x: c.width - 16 - 192 - c.width % 2, y: even(b.mid - 21), w: 192, h: 44, run: way }, { icon: 'left' });
    if (model.version) over(c, 18, b.y - 20, model.version, { face: 'small' });
  };
  const upright = (c: CampUi): void => {
    const w = Math.min(c.width - 32, 440), x = Math.round((c.width - w) / 2), foot = c.height - footRoom(c), top = even(foot - (slow ? 78 : 50) - (way ? 56 : 0)), plate = c.height >= 560 ? 158 : 120;
    behind(c, back, model, hero ? top - plate : top); wordmark(c, back.pictures, c.width / 2, c.height >= 760 ? 52 : 14, { center: true });
    if (hero) namePlate(c, even(Math.min(c.width - 100, back.scene.spots[0]?.x ?? c.width / 2)), top - plate + 14, hero.name, hero.line);
    dock(c, top);
    if (slow) { say(c, x, top + 30, SLOW, { face: 'title' }); say(c, x + w, top + 30, percent, { face: 'title', colour: LOOK.gold, align: 'right' }); tube(c, x, top + 58, w, part); }
    else bar(c, x, top + 36, w);
    if (way) button(c, { id: 'back', label: BACK, x: even(x), y: even(top + 82), w: down(w), h: 44, run: way }, { icon: 'left' });
  };
  const flat = (c: CampUi): void => {
    if (!slow) {
      // on a board of its own at the side, so that whoever stands by the fire keeps their feet
      const w = down(Math.min(330, c.width - sideRoom(c) * 2)), h = 40, x = even(c.width - sideRoom(c) - w), y = even(c.height - 28 - h);
      behind(c, back, model, 0); wordmark(c, back.pictures, Math.max(8, Math.min(144, x - 200)), 8); plank(c, x, y, w, h); bar(c, x + 18, y + (h >> 1), w - 36, LOOK.beam); return;
    }
    const B = beamHeight(c), side = sideRoom(c), w = down(Math.min(330, c.width - side * 2)), h = B + 66 + (way ? 52 : 0), x = even(c.width - side - w), y = even(Math.max(6, c.height - 28 - h));
    behind(c, back, model, 0); wordmark(c, back.pictures, Math.max(8, Math.min(144, x - 200)), 8);
    const f = panel(c, x, y, w, h, { title: hero ? hero.line : 'Loading', see: .9 }), W = w - 40;
    say(c, x + 20, f.y + 6, fitText(SLOW, W - 50)); say(c, x + 20 + W, f.y + 6, percent, { face: 'bold', colour: LOOK.gold, align: 'right' }); tube(c, x + 20, f.y + 28, W, part);
    if (way) button(c, { id: 'back', label: BACK, x: even(x + 20), y: even(f.y + 48), w: down(W), h: 44, run: way }, { icon: 'left' });
  };
  return { name: 'loading', first: 'back', layers: [c => { const shape = campShape(c.width, c.height); (shape === 'desk' ? desk : shape === 'upright' ? upright : flat)(c); }] };
}
