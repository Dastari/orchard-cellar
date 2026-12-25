import { DYE_PARTS, DYE_STATION, DYEABLE_SLOTS, EQUIPMENT_SLOTS, itemDefinition, missingForDye, placeableObjectDefinition, withDye, type ContentRegistry, type DyeCost, type DyePart } from '@orchard/sim';
import type { WorldPlaceable } from '@orchard/world-bindings/types';
import { onInterfaceSize } from '@orchard/ui/interface-size';
import { GameDyeWindow, loadUiKitArt, type GameDyeModel, type GameDyePart, type UiKitArt } from '@orchard/ui/game';
import { dyeableParts, dyesFor, useDyes, wardrobeArt, wornItemLook, type WardrobeColours } from '@orchard/ui/wardrobe';
import { windowUiScale } from './interface-scale.js';
import { ownDyes } from './gameplay-wardrobe.js';

const KIT_FAMILIES = ['frame', 'button', 'icon', 'meter', 'feedback', 'slot', 'cursor', 'kit'] as const;
const PART_NAMES: Readonly<Record<DyePart, string>> = { main: 'Main', trim: 'Trim', accent: 'Details', lining: 'Lining' };
export const isDyeVats = (registry: ContentRegistry, placeable: Pick<WorldPlaceable, 'kind' | 'definitionId'> | null): boolean =>
  placeable !== null && placeableObjectDefinition(registry, placeable)?.components.identity?.tags?.includes(DYE_STATION) === true;

export interface DyeView {
  readonly registry: ContentRegistry;
  /** What is worn, by equipment index. */ readonly worn: readonly { readonly index: number; readonly itemKind: string }[];
  readonly visibleGear: string | undefined; readonly held: (itemKind: string) => number;
}
/** The ramps are written without the `#` a canvas wants; without it every chip keeps the brown of its edge. */
const inks = (colours: WardrobeColours, colour: string): readonly [string, string, string] => { const [material, name] = colour.split('.') as [string, string], ramp = colours.ramps[material]?.[name] ?? []; return [`#${ramp[2] ?? '555555'}`, `#${ramp[4] ?? '888888'}`, `#${ramp[5] ?? 'aaaaaa'}`]; };
/** What the window shows: every worn piece with a part that takes dye. */
export function dyeModel(view: DyeView, pieces: Readonly<Record<string, { readonly way?: string }>>, colours: WardrobeColours): GameDyeModel {
  const words = (cost: readonly DyeCost[]): string => cost.map(({ item, count }) => `${count} ${view.registry.items.get(item)?.displayName ?? itemDefinition(item.slice(5))?.displayName ?? item}`).join(', '), dyes = ownDyes(view.visibleGear);
  return { pieces: DYEABLE_SLOTS.flatMap(slot => {
    const itemKind = view.worn.find(({ index }) => index === EQUIPMENT_SLOTS.find(({ id }) => id === slot)!.index)?.itemKind, look = itemKind === undefined ? undefined : wornItemLook(itemKind), made = look && (look[1].way ?? pieces[look[1].piece]?.way);
    if (itemKind === undefined || made === undefined) return [];
    const parts = dyeableParts(made, dyes.get(itemKind)).map(({ part, material, colour, dye }): GameDyePart => ({ part, name: PART_NAMES[part], inks: inks(colours, colour), dye,
      colours: dyesFor(material).map(one => ({ dye: one.id.slice(4), name: one.displayName, inks: inks(colours, `${material}.${material === 'leather' ? one.leather! : one.cloth}`), cost: words(one.cost), lacks: words(missingForDye(one.cost, view.held)) })) }));
    return parts.length === 0 ? [] : [{ slot, name: view.registry.items.get(`item:${itemKind}`)?.displayName ?? itemKind, parts }];
  }) };
}
/** The gear as it would be told with one bath more. */
export function triedGear(view: Pick<DyeView, 'worn' | 'visibleGear'>, tried: { readonly slot: string; readonly part: string; readonly dye: string } | null): string {
  const dyes = new Map(ownDyes(view.visibleGear)), kind = tried && view.worn.find(({ index }) => index === EQUIPMENT_SLOTS.find(({ id }) => id === tried.slot)?.index)?.itemKind;
  if (tried && kind && (DYE_PARTS as readonly string[]).includes(tried.part)) dyes.set(kind, withDye(dyes.get(kind) ?? '', tried.part as DyePart, tried.dye));
  return view.worn.map(({ itemKind }) => dyes.get(itemKind) ? `${itemKind}@${dyes.get(itemKind)}` : itemKind).join(',');
}

export interface DyeVatsHost {
  readonly root: HTMLElement; readonly view: () => DyeView | null;
  readonly dye: (slot: string, part: string, dye: string) => void;
  /** Draws the player in this gear, looking one of four ways. */
  readonly drawFigure: (context: CanvasRenderingContext2D, gear: string, facing: number, box: { x: number; y: number; width: number; height: number }) => void;
  readonly closed: () => void;
}
/** The window of the Dye Vats over the game, on a canvas of its own. */
export class DyeVats {
  private readonly overlay = document.createElement('div'); private readonly canvas = document.createElement('canvas');
  private art: UiKitArt | undefined; private window: GameDyeWindow | null = null; private release: (() => void) | null = null; private from: ContentRegistry['dyes'] | null = null;
  constructor(private readonly host: DyeVatsHost) {
    this.overlay.className = 'machine-overlay'; this.overlay.setAttribute('role', 'dialog'); this.overlay.setAttribute('aria-modal', 'true'); this.overlay.setAttribute('aria-label', 'Dye Vats'); this.overlay.hidden = true;
    this.canvas.className = 'enterprise-canvas'; this.overlay.append(this.canvas); host.root.append(this.overlay);
    this.overlay.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); this.host.closed(); } });
  }
  get modal(): boolean { return this.window !== null; }
  private model(view: DyeView): GameDyeModel { const wardrobe = wardrobeArt.wardrobe; return wardrobe === undefined ? { pieces: [] } : dyeModel(view, wardrobe.pieces, wardrobe.colours); }
  /** Once per frame: the colours of the content, and whether the player stands at the vats. */
  step(dyes: ContentRegistry['dyes'], open: boolean): void {
    if (dyes !== this.from) { this.from = dyes; useDyes(dyes); }
    if (!open) { this.close(); return; }
    const view = this.host.view(); if (view === null) return;
    if (this.window === null) this.open(view); else this.window.update(this.model(view));
  }
  private open(view: DyeView): void {
    const window = this.window = new GameDyeWindow({ model: this.model(view), ...(this.art === undefined ? {} : { art: this.art }), onDye: this.host.dye, onClose: this.host.closed,
      drawFigure: (context, tried, facing, box) => { const now = this.host.view(); if (now !== null) this.host.drawFigure(context, triedGear(now, tried), facing, box); } });
    this.overlay.hidden = false;
    const unbind = window.root.bindCanvas(this.canvas), fit = (): void => { const width = Math.max(320, globalThis.innerWidth), height = Math.max(240, globalThis.innerHeight); window.resize(width, height, globalThis.devicePixelRatio || 1, windowUiScale(width, height), matchMedia('(pointer: coarse)').matches); };
    globalThis.addEventListener('resize', fit); const stop = onInterfaceSize(fit), art = wardrobeArt.onChange(() => window.root.invalidate(true));
    this.release = () => { globalThis.removeEventListener('resize', fit); stop(); art(); unbind(); }; fit(); this.canvas.focus({ preventScroll: true });
    if (this.art === undefined) void loadUiKitArt({ families: [...KIT_FAMILIES], icons: [] }).then(kit => { this.art = kit; if (this.window !== null && !this.window.root.disposed) { this.window.root.art = kit; this.window.root.invalidate(true); } }).catch(() => this.host.closed());
  }
  close(): void { if (this.window === null) return; this.release?.(); this.release = null; this.window.dispose(); this.window = null; this.overlay.hidden = true; }
}
