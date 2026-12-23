import { changeInterfaceSize, interfacePercent, sizePlace, type InterfaceSizeModel } from '../../interface-size.js';
import { changeReducedFlashes, readReducedFlashes } from '../../reduced-flashes-setting.js';
import { measureText } from './brush.js';
import type { Backdrop } from './choose.js';
import type { CampScreen } from './host.js';
import { beamButton, beamHeight, panel, quiet, roundButton, say, slider, switchRow } from './parts.js';
import { LOOK } from './tones.js';
import type { CampUi } from './ui.js';

/** The few settings that matter before the world is there. One small button on every camp screen opens them. */
export type CampVolume = 'master' | 'music' | 'sfx';
/** The sound settings of the page: they are saved where the game saves them. */
export interface CampSound { volumes(): Readonly<Record<CampVolume, number>>; setVolume(bus: CampVolume, value: number): void }
interface Box { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
const WORDS: Readonly<Record<CampVolume, string>> = { master: 'All sound', music: 'Music', sfx: 'Effects' };
const COG = 44, WIDTH = 344, NUDGE = .05;
const even = (value: number): number => Math.round(value / 2) * 2;

export class CampSettings {
  private shown = false;
  /** Everything was silent when the panel opened, so it has a slider for that as well. */
  private silent = false;
  /** Where the size slider is held. It is used once it is let go: the panel grows and shrinks with it. */
  private held: number | null = null;
  /** Where the button was drawn last. */
  private at: Box = { x: 0, y: 0, w: COG, h: COG };
  constructor(private readonly sound: CampSound, private readonly sizes: () => InterfaceSizeModel, private readonly changed: () => void) {}
  get open(): boolean { return this.shown; }
  toggle(open = !this.shown): void {
    if (open === this.shown) return;
    this.shown = open; this.held = null; this.silent = open && this.sound.volumes().master <= .001; this.changed();
  }
  /** The button. x and y are its left top corner on the open picture. */
  cog(c: CampUi, x: number, y: number): void {
    this.at = { x: even(x), y: even(y), w: COG, h: COG };
    roundButton(c, { id: 'cog', label: 'Settings', x: this.at.x, y: this.at.y, d: COG, run: () => this.toggle(true) }, 'gear');
  }
  /** The same button in the beam of a panel that reaches into the corner. Answers its width. */
  readonly inBeam = (c: CampUi, right: number, top: number): number => {
    const w = beamButton(c, right, top, { id: 'cog', label: 'Settings', run: () => this.toggle(true) }, '', 'gear');
    this.at = { x: even(right - w), y: even(top - 6), w, h: COG };
    return w;
  };

  private get buses(): readonly CampVolume[] { return this.silent ? ['master', 'music', 'sfx'] : ['music', 'sfx']; }
  /** The panel hangs from its button, so that it stays under the hand when the interface changes its size. */
  box(c: CampUi): Box {
    const row = this.row(c), w = even(Math.min(WIDTH, c.width - 16)), h = even(beamHeight(c) + 10 + 22 + (this.sizes().sizes.length > 1 ? row : 24) + (this.buses.length + 1) * row + 12);
    return { x: even(Math.max(8, Math.min(c.width - w - 8, this.at.x + this.at.w - w))), y: even(Math.max(4, Math.min(c.height - h - 6, this.at.y + this.at.h + 8))), w, h };
  }
  private row(c: CampUi): number { return c.touch ? 46 : 38; }
  private draw(c: CampUi): void {
    const { x, y, w, h } = this.box(c), row = this.row(c), close = () => this.toggle(false), X = even(x + 18), W = even(w - 36);
    c.press({ id: 'settings-away', label: 'Close', x: 0, y: 0, w: c.width - c.width % 2, h: c.height - c.height % 2, pointerOnly: true, run: close });
    c.veil(0, 0, c.width, c.height, LOOK.veil, .3);
    c.press({ id: 'settings-panel', label: 'Settings', x, y, w, h, pointerOnly: true });
    let q = panel(c, x, y, w, h, { title: 'Settings', see: 1, beam: (right, top) => beamButton(c, right, top, { id: 'settings-close', label: 'Close settings', run: close }, 'Close', 'cross') }).y;

    const model = this.sizes(), { sizes } = model, last = sizes.length - 1, place = this.held ?? sizePlace(sizes, model.now), size = this.held === null ? model.now : sizes[this.held]!;
    say(c, X, q + 3, 'Interface size', { face: 'bold' });
    say(c, X + W, q + 3, last > 0 ? `${interfacePercent(size)}%` : 'Auto', { colour: LOOK.gold, align: 'right' });
    q += 22;
    if (last > 0) {
      const auto = 62, choose = (at: number): void => { this.held = null; changeInterfaceSize(sizes[Math.max(0, Math.min(last, at))]!); this.changed(); };
      slider(c, { id: 'settings-size', label: `Interface size, ${interfacePercent(size)}%`, x: X, y: even(q), w: W - auto - 10, h: row,
        // from an Auto between two steps to the very next one
        nudge: way => choose(way > 0 ? Math.floor(place + 1e-6) + 1 : Math.ceil(place - 1e-6) - 1),
        slide: (part, done) => { const at = part === null ? null : Math.round(part * last); if (done && at !== null) choose(at); else { this.held = done ? null : at; this.changed(); } },
      }, place / last, last);
      quiet(c, { id: 'settings-auto', label: 'Automatic interface size', x: X + W - auto, y: even(q + 2), w: auto, h: row - 4, run: () => { changeInterfaceSize(null); this.changed(); } }, { words: 'Auto', see: .5, ...(model.auto && this.held === null && { line: LOOK.gold }) });
      q += row;
    } else { say(c, X, q + 4, 'Only this size fits the screen.', { colour: LOOK.muted }); q += 24; }
    for (const bus of this.buses) {
      const value = this.sound.volumes()[bus], label = even(Math.max(...this.buses.map(each => measureText(WORDS[each], 'bold')))) + 12, set = (next: number): void => { this.sound.setVolume(bus, Math.round(Math.max(0, Math.min(1, next)) * 100) / 100); this.changed(); };
      say(c, X, q + (row >> 1) - 5, WORDS[bus], { face: 'bold' }); say(c, X + W, q + (row >> 1) - 5, `${Math.round(value * 100)}%`, { colour: LOOK.gold, align: 'right' });
      slider(c, { id: `settings-${bus}`, label: `${WORDS[bus]}, ${Math.round(value * 100)}%`, x: X + label, y: even(q), w: W - label - 46, h: row, nudge: way => set(value + way * NUDGE), slide: part => { if (part !== null) set(part); } }, value);
      q += row;
    }
    switchRow(c, { id: 'settings-flashes', label: 'Reduced flashes', x: X, y: even(q), w: W, h: row, run: () => { changeReducedFlashes(!readReducedFlashes()); this.changed(); } }, readReducedFlashes());
  }
  /** The screen with the open panel over it. */
  over(screen: CampScreen): CampScreen {
    if (!this.shown) return screen;
    return { name: screen.name, layers: [...screen.layers, c => { this.draw(c); }], first: this.sizes().sizes.length > 1 ? 'settings-size' : 'settings-music', escape: () => { this.toggle(false); return true; } };
  }
}
/** The button in the corner of a screen, where the settings are offered. */
export const cog = (c: CampUi, { settings }: Backdrop, x: number, y: number): void => settings?.cog(c, x, y);
