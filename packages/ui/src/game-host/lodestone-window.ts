import type { UiKitArt } from '../kit/components/art.js';
import { uiButton } from '../kit/components/button.js';
import { uiFlex } from '../kit/components/layout.js';
import { uiFact } from '../kit/components/parts.js';
import { uiText } from '../kit/components/text.js';
import { uiWindow } from '../kit/components/window.js';
import { uiFixed } from '../kit/layout/box.js';
import { UiElement } from '../kit/runtime/element.js';
import { UiRoot } from '../kit/runtime/root.js';
import { UI_GROUNDS } from '../kit/skin/grounds.js';
import { releaseFile } from '../release-file.js';
import { inventoryMenuZoom } from './inventory-menus.js';

/** The pictures of the lands stand side by side in one strip: with the stone awake first, then the same without. */
export const FAR_LANDS = { source: releaseFile('/ui/travel/far-lands.png'), width: 128, height: 122, order: ['grass', 'sand', 'fern', 'falls', 'ash'] } as const;
export type FarLandLook = typeof FAR_LANDS['order'][number];
export interface GameLodestoneRow {
  readonly id: string; readonly name: string; readonly look: FarLandLook;
  /** What the way costs, or why it is shut. */ readonly note: string; readonly shut: boolean;
  /** Found and woken: its land can be seen. */ readonly known: boolean;
  /** Its picture: the land with its lodestone if not said, the land alone, or an empty memory stone. */ readonly picture?: 'land' | 'stone';
  /** What its button says, when it is not the word of all the others. */ readonly action?: string;
}
/** A memory stone in the bag that can be filled or wiped here. */
export interface GameMemoryStone {
  readonly id: string; readonly name: string; readonly look: FarLandLook | null; readonly note: string;
  /** Null: it is full, or it cannot be filled. */ readonly fill: { readonly price: number; readonly shut: boolean } | null; readonly wipe: boolean;
}
export interface GameLodestoneModel {
  readonly title: string; readonly essence: number; readonly rows: readonly GameLodestoneRow[];
  /** What holds for every way from here now, such as the rest that is still to be waited. */ readonly notice: string; readonly warns: boolean;
  /** What the button beside a way says; `Go` if not said. */ readonly action?: string;
  /** The memory stones that can be tended here, below the ways. */ readonly stones?: readonly GameMemoryStone[];
}
export interface GameLodestoneWindowOptions {
  readonly model: GameLodestoneModel; readonly art?: UiKitArt; readonly pictures?: CanvasImageSource;
  readonly onTravel: (stone: string) => void; readonly onTend?: (stone: string, wipe: boolean) => void; readonly onClose: () => void;
}
const PICTURE = { width: 46, height: 26 };

type Pictured = Pick<GameLodestoneRow, 'look' | 'known' | 'picture'>;
function picture(row: Pictured, strip: () => CanvasImageSource | undefined): UiElement {
  return new UiElement({ kind: 'far-land', style: { width: uiFixed(PICTURE.width), height: uiFixed(PICTURE.height), shrink: 0 },
    paint(element, { context }) {
      const { x, y } = element.rect, { width, height } = PICTURE, image = strip(), ground = UI_GROUNDS.rune;
      context.fillStyle = ground.edge; context.fillRect(x, y, width, height); context.fillStyle = row.known ? ground.accent : ground.line;
      context.fillRect(x + 1, y, width - 2, 1); context.fillRect(x + 1, y + height - 1, width - 2, 1); context.fillRect(x, y + 1, 1, height - 2); context.fillRect(x + width - 1, y + 1, 1, height - 2);
      if (row.picture === 'stone') {
        // A river stone with a hole, and nothing in it.
        const middle = x + (width >> 1), centre = y + (height >> 1), oval = (rx: number, ry: number, ink: string): void => { context.fillStyle = ink; for (let up = -ry; up <= ry; up += 1) { const half = Math.round(rx * Math.sqrt(1 - (up / (ry + .5)) ** 2)); context.fillRect(middle - half, centre + up, half * 2, 1); } };
        oval(12, 10, ground.muted); oval(11, 8, ground.line); oval(5, 4, ground.edge); return;
      }
      if (!row.known || image === undefined) {
        // A stone with its eye shut, where nobody has been yet.
        const middle = x + (width >> 1), foot = y + height - 3; context.fillStyle = ground.line;
        for (let up = 0; up < 18; up += 1) { const half = up > 15 ? 3 : up > 13 ? 4 : 5; context.fillRect(middle - half, foot - up, half * 2, 1); } context.fillRect(middle - 9, foot + 1, 18, 1);
        context.fillStyle = ground.edge; context.fillRect(middle - 2, foot - 13, 4, 5); context.fillRect(middle - 3, foot - 12, 6, 3); return;
      }
      const wide = (width - 2) * 2, high = (height - 2) * 2;
      context.drawImage(image, (FAR_LANDS.order.indexOf(row.look) + (row.picture === 'land' ? FAR_LANDS.order.length : 0)) * FAR_LANDS.width + (FAR_LANDS.width - wide) / 2, 26, wide, high, x + 1, y + 1, width - 2, height - 2);
    } });
}
/** The ways that lead from a lodestone: every stone, what it costs to go there and why not. */
export class GameLodestoneWindow {
  readonly root: UiRoot;
  private readonly list: UiElement; private readonly foot: UiElement; private readonly body: UiElement; private readonly held: UiElement;
  private shown = ''; private said = ''; private model: GameLodestoneModel;
  pictures: CanvasImageSource | undefined;
  constructor(private readonly options: GameLodestoneWindowOptions) {
    this.pictures = options.pictures; this.model = options.model;
    this.list = uiFlex({ direction: 'column', gap: 4, alignSelf: 'stretch', shrink: 0 });
    this.held = uiFact({ name: 'Essence in your bag', value: '0', tone: 'accent' });
    this.foot = uiText('', { overflow: 'wrap', layout: { alignSelf: 'stretch' } });
    // Why no way is open stands above the stones, because on a phone the end of the list is out of sight.
    this.body = uiFlex({ direction: 'column', gap: 8, alignSelf: 'stretch', shrink: 0 });
    const window = uiWindow({ id: 'lodestone', title: options.model.title, frame: 'arcane', onClose: options.onClose, layout: { gap: 8, width: uiFixed(236) }, children: [this.held, this.body] });
    this.root = new UiRoot({ art: options.art, label: options.model.title });
    this.root.mount(uiFlex({ width: 'grow', height: 'grow', align: 'center', justify: 'center' }, [window])); this.update(options.model);
  }
  /** Asks once more before a place is lost. */ private sure = '';
  private tended(stone: GameMemoryStone): UiElement {
    const ground = UI_GROUNDS.rune, note = uiText(stone.note, { overflow: 'ellipsis', layout: { alignSelf: 'stretch' } }), name = uiText(stone.name, { role: 'label', overflow: 'wrap', maxLines: 2, layout: { alignSelf: 'stretch' } }), asks = this.sure === stone.id; note.setProps({ ink: ground.muted });
    const button = (id: string, label: string, ariaLabel: string, tone: 'success' | 'danger' | 'neutral', disabled: boolean, wide: number, press: () => void): UiElement => uiButton({ id: `memory.${id}.${stone.id}`, label, ariaLabel, tone, size: 'sm', disabled, layout: { width: uiFixed(wide), shrink: 0 }, onPress: press });
    return uiFlex({ direction: 'row', align: 'center', gap: 8, alignSelf: 'stretch', shrink: 0 }, [picture(stone.look === null ? { look: 'grass', known: true, picture: 'stone' } : { look: stone.look, known: true, picture: 'land' }, () => this.pictures), uiFlex({ direction: 'column', gap: 2, width: 'grow' }, [name, note]),
      ...(stone.fill === null ? [] : [button('fill', 'Fill', `Fill ${stone.name} for ${stone.fill.price} Essence`, 'success', stone.fill.shut, 32, () => this.options.onTend?.(stone.id, false))]),
      ...(stone.wipe ? [button('wipe', asks ? 'Sure?' : 'Wipe', asks ? `Forget ${stone.name} for good` : `Wipe ${stone.name}`, asks ? 'danger' : 'neutral', false, 38, () => { if (asks) { this.sure = ''; this.options.onTend?.(stone.id, true); } else { this.sure = stone.id; this.shown = ''; this.update(this.model); } })] : [])]);
  }
  private row(row: GameLodestoneRow, common = 'Go'): UiElement {
    const action = row.action ?? common, ground = UI_GROUNDS.rune, name = uiText(row.name, { role: 'label', overflow: 'ellipsis', layout: { alignSelf: 'stretch' } }), note = uiText(row.note, { overflow: 'wrap', maxLines: 2, layout: { alignSelf: 'stretch' } });
    name.setProps({ ink: row.known ? ground.text : ground.muted }); note.setProps({ ink: row.shut && row.known ? ground.bad : ground.muted });
    return uiFlex({ direction: 'row', align: 'center', gap: 8, alignSelf: 'stretch', shrink: 0 }, [picture(row, () => this.pictures), uiFlex({ direction: 'column', gap: 2, width: 'grow' }, [name, note]),
      ...(row.known ? [uiButton({ id: `lodestone.go.${row.id}`, label: action, ariaLabel: action === 'Go' ? `Travel to ${row.name}` : action === 'Open' ? `Open a door to ${row.name}` : `${action} ${row.name}`, tone: 'success', size: 'sm', disabled: row.shut, layout: { width: uiFixed(action.length > 5 ? 52 : action.length > 2 ? 40 : 30), shrink: 0 }, onPress: () => this.options.onTravel(row.id) })] : [])]);
  }
  update(model: GameLodestoneModel): void {
    this.model = model; const { stones = [], rows, action, warns } = model, wants = JSON.stringify([rows, stones, action, warns]), said = `${model.essence} ${model.notice}`;
    if (wants === this.shown && said === this.said) return; this.said = said;
    this.held.setProps({ value: String(model.essence) }); this.foot.setProps({ text: model.notice, ink: warns ? UI_GROUNDS.rune.warn : UI_GROUNDS.rune.muted });
    // A notice may count seconds. The buttons stay as they are meanwhile, or a press would be lost.
    if (wants !== this.shown) {
      this.shown = wants; const held = this.root.focus.current?.id; this.list.replaceChildren(rows.map(row => this.row(row, action)));
      const price = stones.find(stone => stone.fill !== null)?.fill?.price;
      const tended = stones.length === 0 ? [] : [uiText(price === undefined ? 'Your memory stones' : `Your memory stones. Filling one costs ${price} Essence.`, { overflow: 'wrap', layout: { alignSelf: 'stretch' } }), uiFlex({ direction: 'column', gap: 4, alignSelf: 'stretch', shrink: 0 }, stones.map(stone => this.tended(stone)))];
      this.body.replaceChildren([...(warns ? [this.foot, this.list] : [this.list, this.foot]), ...tended]); this.root.arrange();
      const again = held === undefined ? undefined : this.root.entries().find(({ element }) => element.id === held)?.element; if (again !== undefined && !again.disabled) this.root.focus.set(again);
    }
    this.root.invalidate(true);
  }
  resize(width: number, height: number, dpr: number, scale: number, touch: boolean): void {
    const { root } = this; root.setScale(scale); root.setZoom(inventoryMenuZoom(touch, Math.floor(width / scale), Math.floor(height / scale), true)); root.resize(width, height, dpr); root.arrange();
  }
  dispose(): void { this.root.dispose(); }
}
