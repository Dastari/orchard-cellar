import type { UiKitArt } from '../kit/components/art.js';
import { uiButton } from '../kit/components/button.js';
import { uiFlex } from '../kit/components/layout.js';
import { uiText } from '../kit/components/text.js';
import { uiWindow } from '../kit/components/window.js';
import { uiFixed } from '../kit/layout/box.js';
import { UiElement } from '../kit/runtime/element.js';
import { UiRoot } from '../kit/runtime/root.js';
import { UI_GROUNDS } from '../kit/skin/grounds.js';
import { inventoryMenuZoom } from './inventory-menus.js';

export interface GameDyeColour { readonly dye: string; readonly name: string; /** Dark, middle and light. */ readonly inks: readonly [string, string, string]; readonly cost: string; /** What is still missing, empty when all is at hand. */ readonly lacks: string }
export interface GameDyePart { readonly part: string; readonly name: string; readonly inks: readonly [string, string, string]; /** The dye on it now, `-` for none. */ readonly dye: string; readonly colours: readonly GameDyeColour[] }
export interface GameDyePiece { readonly slot: string; readonly name: string; readonly parts: readonly GameDyePart[] }
export interface GameDyeModel { readonly pieces: readonly GameDyePiece[] }
export interface GameDyeWindowOptions {
  readonly model: GameDyeModel; readonly art?: UiKitArt;
  /** Draws the wearer as they would look with this one colour more. */
  readonly drawFigure: (context: CanvasRenderingContext2D, tried: { readonly slot: string; readonly part: string; readonly dye: string } | null, facing: number, box: { x: number; y: number; width: number; height: number }) => void;
  readonly onDye: (slot: string, part: string, dye: string) => void; readonly onClose: () => void;
}
const GROUND = UI_GROUNDS.paper, FIGURE = { width: 88, height: 124 };
/** A chip of dyed cloth: three shades with a fold. */
function chip(context: CanvasRenderingContext2D, inks: readonly [string, string, string], x: number, y: number, size: number): void {
  const [dark, middle, light] = inks; context.fillStyle = GROUND.edge; context.fillRect(x + 1, y, size - 2, size); context.fillRect(x, y + 1, size, size - 2);
  context.fillStyle = middle; context.fillRect(x + 1, y + 1, size - 2, size - 2); context.fillStyle = light; context.fillRect(x + 1, y + 1, size - 2, 2); context.fillRect(x + 1, y + 1, 2, size - 3);
  context.fillStyle = dark; context.fillRect(x + 2, y + size - 3, size - 3, 2); context.fillRect(x + size - 3, y + 2, 2, size - 3);
}
/** The Dye Vats: a piece that is worn, one of its parts, a colour. What it will look like is seen before it is paid for. */
export class GameDyeWindow {
  readonly root: UiRoot;
  private readonly side = uiFlex({ direction: 'column', gap: 6, width: uiFixed(196), shrink: 0 });
  private readonly mirror: UiElement;
  private model: GameDyeModel; private shown = ''; private slot = ''; private part = ''; private dye = ''; private facing = 0;
  constructor(private readonly options: GameDyeWindowOptions) {
    this.model = options.model;
    this.mirror = new UiElement({ kind: 'dye-mirror', label: 'You, as you would look', style: { width: uiFixed(FIGURE.width), height: uiFixed(FIGURE.height), shrink: 0 },
      paint: (element, { context }) => {
        const { x, y } = element.rect, { width, height } = FIGURE; context.fillStyle = GROUND.edge; context.fillRect(x, y, width, height); context.fillStyle = '#efcf9a'; context.fillRect(x + 1, y + 1, width - 2, height - 2);
        context.fillStyle = '#dcb27a'; context.fillRect(x + 1, y + height - 18, width - 2, 17);
        this.options.drawFigure(context, this.dye === '' ? null : { slot: this.slot, part: this.part, dye: this.dye }, this.facing, { x: x + 4, y: y + 2, width: width - 8, height: height - 8 });
      } });
    const turn = uiButton({ id: 'dye.turn', label: 'Turn', ariaLabel: 'Turn round', size: 'sm', onPress: () => { this.facing = (this.facing + 1) % 4; this.root.invalidate(true); } });
    const window = uiWindow({ id: 'dye', title: 'Dye Vats', onClose: options.onClose, layout: { gap: 8 }, children: [uiFlex({ direction: 'row', gap: 10 }, [uiFlex({ direction: 'column', gap: 4, align: 'center', shrink: 0 }, [this.mirror, turn]), this.side])] });
    this.root = new UiRoot({ art: options.art, label: 'Dye Vats' });
    this.root.mount(uiFlex({ width: 'grow', height: 'grow', align: 'center', justify: 'center' }, [window])); this.build();
  }
  private pick(what: { slot?: string; part?: string; dye?: string }): void {
    if (what.slot !== undefined && what.slot !== this.slot) { this.slot = what.slot; this.part = ''; this.dye = ''; }
    if (what.part !== undefined && what.part !== this.part) { this.part = what.part; this.dye = ''; }
    if (what.dye !== undefined) this.dye = this.dye === what.dye ? '' : what.dye;
    this.build();
  }
  private build(): void {
    const { pieces } = this.model, piece = pieces.find(one => one.slot === this.slot) ?? pieces[0], part = piece?.parts.find(one => one.part === this.part) ?? piece?.parts[0], held = this.root.focus.current?.id;
    this.slot = piece?.slot ?? ''; this.part = part?.part ?? ''; const colour = part?.colours.find(one => one.dye === this.dye); if (colour === undefined) this.dye = '';
    const line = (text: string, ink: string = GROUND.muted): UiElement => { const words = uiText(text, { overflow: 'wrap', layout: { alignSelf: 'stretch' } }); words.setProps({ ink }); return words; };
    const wrap = (children: readonly UiElement[]): UiElement => uiFlex({ direction: 'row', gap: 3, wrap: true, alignSelf: 'stretch', shrink: 0 }, children);
    if (piece === undefined || part === undefined) this.side.replaceChildren([line('You wear nothing that takes a dye. Put on a piece of cloth or leather first.')]);
    else {
      const says = colour === undefined ? part.dye === '-' ? 'Pick a colour.' : 'Pick a colour, or wash it out for nothing.' : colour.lacks === '' ? `${colour.name}: ${colour.cost}` : `${colour.name} still needs ${colour.lacks}`;
      this.side.replaceChildren([
        wrap(pieces.map(one => uiButton({ id: `dye.piece.${one.slot}`, label: one.name, size: 'sm', tone: one === piece ? 'primary' : 'neutral', onPress: () => this.pick({ slot: one.slot }) }))),
        wrap(piece.parts.map(one => uiButton({ id: `dye.part.${one.part}`, label: one.name, size: 'sm', tone: one === part ? 'primary' : 'neutral', onPress: () => this.pick({ part: one.part }),
          leading: new UiElement({ kind: 'dye-chip', style: { width: uiFixed(9), height: uiFixed(9), shrink: 0 }, paint: (element, { context }) => chip(context, one.inks, element.rect.x, element.rect.y, 9) }) }))),
        wrap(part.colours.map(one => uiButton({ id: `dye.colour.${one.dye}`, label: one.name, ariaLabel: `${one.name}, ${one.lacks === '' ? one.cost : `needs ${one.lacks}`}`, layout: { width: uiFixed(24), height: uiFixed(24), shrink: 0 }, onPress: () => this.pick({ dye: one.dye }),
          face: (element, { context, hovered, focused }) => {
            const { x, y } = element.rect, on = this.dye === one.dye, worn = part.dye === one.dye;
            if (on || focused || hovered) { context.fillStyle = on ? GROUND.accent : GROUND.line; context.fillRect(x, y, 24, 24); context.fillStyle = GROUND.face; context.fillRect(x + 1, y + 1, 22, 22); }
            context.globalAlpha = one.lacks === '' || on ? 1 : .45; chip(context, one.inks, x + 3, y + 3, 18); context.globalAlpha = 1;
            if (worn) { context.fillStyle = GROUND.lineLight; context.fillRect(x + 9, y + 9, 6, 6); context.fillStyle = GROUND.edge; context.fillRect(x + 10, y + 10, 4, 4); }
          } }))),
        line(says, colour !== undefined && colour.lacks !== '' ? GROUND.bad : GROUND.text),
        uiFlex({ direction: 'row', gap: 6, shrink: 0 }, [
          uiButton({ id: 'dye.dip', label: 'Dye', ariaLabel: colour === undefined ? 'Dye' : `Dye the ${part.name.toLowerCase()} ${colour.name.toLowerCase()} for ${colour.cost}`, tone: 'success', disabled: colour === undefined || colour.lacks !== '' || colour.dye === part.dye, layout: { width: uiFixed(64) }, onPress: () => { const { slot, part: which, dye } = this; this.dye = ''; this.options.onDye(slot, which, dye); this.build(); } }),
          uiButton({ id: 'dye.wash', label: 'Wash out', ariaLabel: `Wash the dye out of the ${part.name.toLowerCase()}`, disabled: part.dye === '-', layout: { width: uiFixed(84) }, onPress: () => { this.dye = ''; this.options.onDye(this.slot, this.part, '-'); } })]),
      ]);
    }
    this.root.arrange(); const again = held === undefined ? undefined : this.root.entries().find(({ element }) => element.id === held)?.element; if (again !== undefined && !again.disabled) this.root.focus.set(again);
    this.root.invalidate(true);
  }
  update(model: GameDyeModel): void { const wants = JSON.stringify(model); if (wants === this.shown) return; this.shown = wants; this.model = model; this.build(); }
  resize(width: number, height: number, dpr: number, scale: number, touch: boolean): void {
    const { root } = this; root.setScale(scale); root.setZoom(inventoryMenuZoom(touch, Math.floor(width / scale), Math.floor(height / scale), true)); root.resize(width, height, dpr); root.arrange();
  }
  dispose(): void { this.root.dispose(); }
}
