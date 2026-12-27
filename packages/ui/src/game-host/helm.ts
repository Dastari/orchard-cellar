import type { UiRect } from '../geometry.js';
import type { UiKitArt } from '../kit/components/art.js';
import { uiHelm, uiHelmSize, type UiHelmModel } from '../kit/components/helm-game.js';
import { uiFixed } from '../kit/layout/box.js';
import { UiElement } from '../kit/runtime/element.js';
import { UiRoot } from '../kit/runtime/root.js';
import { touchControlsUseCompactLayout, touchHelmLayout, type TouchControlPreferences } from '../touch-control-layout.js';
import type { GameHudPlaces } from './hud.js';

/** `SHIP`: so far the ship reaches below the middle of the picture. `PROMPT`: half the width of a long prompt. */
const GAP = 5, SHIP = 34, PROMPT = 110;
export interface GameHelmScreen {
  readonly width: number; readonly height: number; readonly touch: boolean; readonly preferences: TouchControlPreferences; readonly hud: GameHudPlaces | null;
  /** What else stands on the screen, like the list of quests. */ readonly others?: readonly UiRect[];
}
const meet = (a: UiRect, b: UiRect): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Where the helm stands: in the middle over the hotbar, between the thumbs, as low as the rest of the HUD lets it. Where that would cover the ship it
 * stands over the purse, or in the other corner. Null on a screen too small for it.
 * `slim` leaves out the two plaques for sail and anchor, as on a touch screen, where the thumbs have them. */
export function gameHelmPlace(screen: GameHelmScreen, slim = screen.touch): UiRect | null {
  const { width, height, touch, preferences, hud } = screen;
  if (hud === null || (touch && touchControlsUseCompactLayout(width, height))) return null;
  const size = uiHelmSize(slim), thumbs = touch ? Object.values(touchHelmLayout(width, height, preferences)) as UiRect[] : [];
  const middle = (r: UiRect): number => r.x + r.width / 2;
  const left = Math.max(0, ...thumbs.filter(r => middle(r) < width / 2).map(r => r.x + r.width)), right = Math.min(width, ...thumbs.filter(r => middle(r) >= width / 2).map(r => r.x));
  const taken = [...thumbs, hud.bars, hud.target, hud.map, hud.effects, ...hud.rest, ...screen.others ?? []].filter((r): r is UiRect => r !== null && r.width > 0 && r.height > 0);
  const lowest = (centre: number): UiRect => {
    let place: UiRect = { x: Math.round(centre - size.width / 2), y: height - GAP - size.height, ...size };
    for (let blocked = taken.filter(r => meet(place, r)); blocked.length > 0; blocked = taken.filter(r => meet(place, r))) place = { ...place, y: Math.floor(Math.min(...blocked.map(r => r.y))) - GAP - size.height };
    return place;
  };
  // A hotbar pushed aside by a full purse takes the middle with it.
  const middles = [right - left >= size.width ? (left + right) / 2 : width / 2, ...hud.rest.slice(0, 1).map(middle)].map(lowest);
  // Beside the row of slots with its switch and the frames above it.
  const slots = hud.rest[0] ?? hud.bars, end = (r: UiRect): number => r.x + r.width, row = [slots, hud.bars, ...(hud.target === null ? [] : [hud.target]), ...hud.rest.filter(r => r.width > 0 && r.x >= end(slots) && r.x < end(slots) + 8)];
  const from = Math.min(...row.map(r => r.x)), to = Math.max(...row.map(end)), wide = size.width + 2 * GAP;
  // Last, close beside the thumbs, over an end of the row: there it is clear of the frames on a short screen.
  const beside = right - left >= wide ? [right - GAP - size.width / 2, left + GAP + size.width / 2] : [];
  const corners = [...(right - to >= wide ? [(to + right) / 2] : []), ...(from - left >= wide ? [(left + from) / 2] : []), ...beside].map(lowest), clear = (place: UiRect): boolean => place.y >= height / 2 + SHIP;
  return middles.filter(clear).sort((a, b) => b.y - a.y)[0] ?? corners.find(clear) ?? null;
}

/** The helm of a ship over the game: compass or deck, sail and anchor. It only shows; keys and thumbs steer. */
export class GameHelm {
  readonly root: UiRoot;
  private model: UiHelmModel | null = null;
  private place: UiRect | null = null;
  private readonly views: Readonly<Record<'roomy' | 'slim', UiElement>>;
  constructor(art: UiKitArt) {
    this.root = new UiRoot({ art, scale: 1, label: 'Helm' });
    this.views = { roomy: uiHelm({ model: () => this.model }), slim: uiHelm({ model: () => this.model, touch: true }) };
    this.root.mount(new UiElement({ style: { display: 'stack', width: 'grow', height: 'grow' }, children: Object.values(this.views) }));
  }
  /** Where it is now, for what has to keep clear of it. */
  get bounds(): UiRect | null { return this.place; }
  /** Lifts the prompt and the notice over the helm, at their usual distance from each other. In a far corner it is not in their way. */
  keepClear<Label extends { readonly side?: 'right'; readonly anchor: { readonly x: number; readonly y: number } }, Hud extends { readonly prompt: Label | null; readonly toast: Label | null }>(hud: Hud): Hud {
    const lowest = hud.prompt ?? (hud.toast?.side === undefined ? hud.toast : null), lift = this.place === null || lowest === null || Math.abs(this.place.x + this.place.width / 2 - lowest.anchor.x) > this.place.width / 2 + PROMPT ? 0 : Math.max(0, lowest.anchor.y - this.place.y + 4);
    if (lift === 0) return hud;
    const lifted = (label: Label | null): Label | null => label === null ? null : { ...label, anchor: { ...label.anchor, y: label.anchor.y - lift } };
    return { ...hud, prompt: lifted(hud.prompt), toast: hud.toast?.side === undefined ? lifted(hud.toast) : hud.toast };
  }
  update(model: UiHelmModel | null, screen: GameHelmScreen): void {
    const roomy = model === null || screen.touch ? null : gameHelmPlace(screen), slim = roomy === null;
    this.model = model; this.place = model === null ? null : roomy ?? gameHelmPlace(screen, true);
    this.root.resize(screen.width, screen.height);
    for (const [kind, view] of Object.entries(this.views)) {
      const visible = this.place !== null && (kind === 'slim') === slim;
      view.setStyle({ visible, ...(visible ? { position: 'absolute', inset: { left: uiFixed(this.place!.x), top: uiFixed(this.place!.y) } } : {}) });
    }
    this.root.arrange();
  }
  draw(context: CanvasRenderingContext2D): void { if (this.place !== null) this.root.drawInContext(context); }
  dispose(): void { this.root.dispose(); }
}
