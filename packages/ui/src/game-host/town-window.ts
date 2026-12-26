import { drawArt } from '../art-density.js';
import type { LoadedAsset } from '../assets.js';
import type { UiKitArt } from '../kit/components/art.js';
import { uiButton } from '../kit/components/button.js';
import { uiFlex, uiScrollArea } from '../kit/components/layout.js';
import { uiText } from '../kit/components/text.js';
import { uiWindow } from '../kit/components/window.js';
import { uiFixed } from '../kit/layout/box.js';
import { UiElement } from '../kit/runtime/element.js';
import { UiRoot } from '../kit/runtime/root.js';
import { UI_GROUNDS } from '../kit/skin/grounds.js';
import { selectAtlasFrame } from '../sprite.js';
import { inventoryMenuZoom } from './inventory-menus.js';

export interface GameTownAction { readonly id: string; readonly label: string; /** The whole sentence, for who cannot see the row. */ readonly says: string; readonly shut?: boolean; readonly tone?: 'success' | 'neutral' }
export interface GameTownRow { readonly id: string; /** The kind of the thing, for its picture. */ readonly item?: string; readonly name: string; readonly note: string; /** None for what is only read out. Those rows scroll when there are many, and the answers stay in sight. */ readonly actions: readonly GameTownAction[] }
/** Somebody of the town speaks, and there are a few things one can answer. */
export interface GameTownModel { readonly title: string; readonly words: string; readonly rows: readonly GameTownRow[]; /** What holds for all of it. */ readonly notice: string }
export interface GameTownWindowOptions {
  readonly model: GameTownModel; readonly art?: UiKitArt; readonly picture: (item: string) => LoadedAsset | undefined;
  readonly onAction: (row: string, action: string) => void; readonly onClose: () => void;
}
/** Room for four things that are read out, and what the rest of the window needs beside them. */
const ICON = 16, FACTS_HEIGHT = 118, REST_HEIGHT = 168, LEAST_FACTS = 30;

/** The window in which a guard asks for things back, and in which somebody buys at night. */
export class GameTownWindow {
  readonly root: UiRoot;
  private readonly words: UiElement; private readonly facts: UiElement; private readonly list: UiElement; private readonly notice: UiElement; private shown = '';
  constructor(private readonly options: GameTownWindowOptions) {
    const { model } = options, line = () => uiText('', { overflow: 'wrap', layout: { alignSelf: 'stretch' } });
    this.words = line(); this.notice = line(); this.facts = uiScrollArea({ id: 'town:facts', width: 'grow', height: 'fit', gap: 6, maxHeight: uiFixed(FACTS_HEIGHT) }); this.list = uiFlex({ direction: 'column', gap: 6, alignSelf: 'stretch', shrink: 0 });
    this.root = new UiRoot({ art: options.art, label: model.title });
    this.root.mount(uiFlex({ width: 'grow', height: 'grow', align: 'center', justify: 'center' }, [uiWindow({ id: 'town', title: model.title, onClose: options.onClose, layout: { gap: 8, width: uiFixed(248), maxWidth: { mode: 'percent', fraction: 1 } }, children: [this.words, this.facts, this.list, this.notice] })]));
    this.update(model);
  }
  private row(row: GameTownRow): UiElement {
    const name = uiText(row.name, { role: 'label', overflow: 'wrap', maxLines: 2, layout: { alignSelf: 'stretch' } }), note = uiText(row.note, { overflow: 'wrap', layout: { alignSelf: 'stretch' } });
    note.setProps({ ink: UI_GROUNDS.paper.muted });
    const { item } = row, picture = item === undefined ? [] : [new UiElement({ kind: 'town-good', style: { width: uiFixed(ICON), height: uiFixed(ICON), shrink: 0 }, paint: (element, { context }) => {
      const asset = this.options.picture(item), frame = asset && selectAtlasFrame(asset.metadata, 'base', 0);
      if (asset && frame) drawArt(context, asset.image, frame.x, frame.y, frame.width, frame.height, element.rect.x, element.rect.y, ICON, ICON);
    } })];
    return uiFlex({ direction: 'row', align: 'center', gap: 6, alignSelf: 'stretch', shrink: 0 }, [...picture, uiFlex({ direction: 'column', gap: 2, width: 'grow' }, [name, note]),
      ...row.actions.map(({ id, label, says, shut = false, tone = 'neutral' }) => uiButton({ id: `town.${id}.${row.id}`, label, ariaLabel: says, tone, size: 'sm', disabled: shut, layout: { width: uiFixed(label.length > 5 ? 48 : 34), shrink: 0 }, onPress: () => this.options.onAction(row.id, id) }))]);
  }
  update(model: GameTownModel): void {
    this.words.setProps({ text: model.words }); this.notice.setProps({ text: model.notice, ink: UI_GROUNDS.paper.muted });
    // The seconds count in the notice. The buttons stay meanwhile, or a press would be lost.
    const wants = JSON.stringify(model.rows);
    if (wants !== this.shown) {
      this.shown = wants; const held = this.root.focus.current?.id; const facts = model.rows.filter(({ actions }) => actions.length === 0); this.facts.setStyle({ display: facts.length === 0 ? 'none' : 'flex' }); this.facts.replaceChildren(facts.map(row => this.row(row))); this.list.replaceChildren(model.rows.filter(({ actions }) => actions.length > 0).map(row => this.row(row))); this.root.arrange();
      const again = held === undefined ? undefined : this.root.entries().find(({ element }) => element.id === held)?.element; if (again !== undefined && !again.disabled) this.root.focus.set(again);
    }
    this.root.invalidate(true);
  }
  resize(width: number, height: number, dpr: number, scale: number, touch: boolean): void {
    const { root } = this; root.setScale(scale); root.setZoom(inventoryMenuZoom(touch, Math.floor(width / scale), Math.floor(height / scale), true)); this.facts.setStyle({ maxHeight: uiFixed(Math.max(LEAST_FACTS, Math.min(FACTS_HEIGHT, Math.floor(height / (scale * root.zoom)) - REST_HEIGHT))) }); root.resize(width, height, dpr); root.arrange();
  }
  dispose(): void { this.root.dispose(); }
}
