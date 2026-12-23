import { UiElement } from '../runtime/element.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import { UI_ITEM_INKS } from '../tokens.js';
import { paintUiDarkFrame } from './feedback-game.js';
import { uiText } from './text.js';

/** The small picture of the farm a place would give, in logical pixels. */
export interface UiFarmDeedPicture { readonly image: CanvasImageSource; readonly width: number; readonly height: number }
export interface UiFarmDeedModel {
  readonly title: string;
  /** What this place has, or why no farm can lie here. */
  readonly lines: readonly string[];
  readonly refused: boolean;
  /** Null while it is being drawn. */
  readonly picture: UiFarmDeedPicture | null;
}
/** Side of the square of land in the picture, and the most room above it for treetops and heights. */
export const UI_FARM_DEED_LAND = 120, UI_FARM_DEED_HEAD = 18, UI_FARM_DEED_WIDTH = UI_FARM_DEED_LAND + 16;

const inked = (text: string, ink: string): UiElement => { const node = uiText(text, { wrap: true, layout: { width: 'grow' } }); node.setProps({ ink }); return node; };
function parts(model: UiFarmDeedModel): UiElement[] {
  const { picture } = model, lines = model.lines.map(line => inked(line, model.refused ? UI_ITEM_INKS.unmet : UI_ITEM_INKS.body));
  const title = inked(model.title, model.refused ? UI_ITEM_INKS.unmet : UI_ITEM_INKS.flavour);
  if (model.refused) return [title, ...lines];
  const height = Math.min(picture?.height ?? UI_FARM_DEED_LAND, UI_FARM_DEED_LAND + UI_FARM_DEED_HEAD);
  return [title, new UiElement({ kind: 'farm-deed-picture', label: 'The farm this place gives', style: { width: uiFixed(UI_FARM_DEED_LAND), height: uiFixed(height), shrink: 0 },
    paint({ rect }, { context }) {
      if (picture === null) { context.fillStyle = 'rgba(255, 255, 255, 0.06)'; context.fillRect(rect.x, rect.y, UI_FARM_DEED_LAND, UI_FARM_DEED_LAND); return; }
      context.save();
      context.beginPath(); context.rect(rect.x, rect.y, rect.width, rect.height); context.clip();
      context.imageSmoothingEnabled = false;
      context.drawImage(picture.image, rect.x, rect.y + height - picture.height, picture.width, picture.height);
      context.restore();
    } }), ...lines];
}

/** What the deed shows while the player looks for a place: the farm in small and a short list, or the reason why no farm can lie there. */
export function uiFarmDeed(options: UiFarmDeedModel & { readonly id?: string; readonly layout?: UiStyle }) {
  let model: UiFarmDeedModel = options;
  const element = new UiElement({ id: options.id, kind: 'farm-deed', label: options.title, props: { itemInks: true },
    style: { width: uiFixed(UI_FARM_DEED_WIDTH), height: 'fit', display: 'flex', direction: 'column', gap: 4, padding: 8, shrink: 0, ...options.layout }, children: parts(options),
    paint(self, { context, art }) { paintUiDarkFrame(self, context, art, model.refused ? 'tooltip_dark.poor' : 'tooltip_dark.neutral'); } });
  return Object.assign(element, {
    updateFarmDeed(next: UiFarmDeedModel) {
      if (next === model) return;
      model = next; element.label = next.title;
      const previous = [...element.children];
      element.replaceChildren(parts(next));
      for (const child of previous) child.dispose();
    },
  });
}
