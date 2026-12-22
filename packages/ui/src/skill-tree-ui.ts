import type { EquipmentSkillResolution, ProgressionContentDefinition, SkillNodeDefinition, SkillTrack } from '@orchard/sim';
import type { Spell } from '@orchard/sim/pixel-magic';
import type { LoadedAsset } from './assets.js';
import type { UiRect } from './geometry.js';
import type { UiKitArt } from './kit/components/art.js';
import { skillWindowMemory, skillWindowPlace, skillWindowZoom, uiSkills, type SkillSpellBar, type SkillWindowMemory, type UiSkillsElement } from './kit/components/skills/window.js';
import type { UiGameBookChapter } from './kit/components/character-book.js';
import { uiFixed } from './kit/layout/box.js';
import { UiRoot } from './kit/runtime/root.js';

export interface SkillTrackProgressModel {
  readonly track: SkillTrack;
  readonly experience: bigint;
  readonly spentPoints: number;
  readonly bonusPoints: number;
  readonly respecCount: number;
}

export interface SkillRankModel {
  readonly nodeId: string;
  readonly rank: number;
}

export interface SkillTreeModel {
  readonly progression?: ProgressionContentDefinition;
  readonly nodes: readonly SkillNodeDefinition[];
  readonly tracks: readonly SkillTrackProgressModel[];
  readonly ranks: readonly SkillRankModel[];
  readonly balanceBronze: bigint;
  readonly skillPriority?: readonly string[];
  readonly equipmentSkills?: EquipmentSkillResolution;
  /** The spells the player can cast, each with its slot on the hotbar, or -1. */
  readonly spells?: readonly { readonly spell: Spell; readonly slot: number }[];
}

export interface SkillTreeCallbacks {
  readonly prioritize?: (nodeId:string)=>void;
  /** Asks the server for one rank. A promise that rejects means it refused; the host has told the player why. */
  readonly purchase: (nodeId: string) => void | Promise<void>;
  readonly reset: (track: SkillTrack) => void;
  /** The hotbar, for spells. `dropAt` gets a point in the host's pixels. */
  readonly spellBar?: SkillSpellBar;
}

export interface SkillTreeNavigation {
  readonly onKey?: (key: string, repeat: boolean) => boolean;
  readonly artwork?: Readonly<Record<string, LoadedAsset>>;
  readonly onNavigate?: (page: UiGameBookChapter) => void;
  readonly onClose?: () => void;
}

/** The place of the window in the host's pixels. */
export function skillWindowRect(width: number, height: number, touch = false): UiRect {
  const zoom = skillWindowZoom(width, height, touch), place = skillWindowPlace(Math.floor(width / zoom), Math.floor(height / zoom));
  return { x: place.x * zoom, y: place.y * zoom, width: place.width * zoom, height: place.height * zoom };
}

/** Authority remains in subscriptions and callbacks; this host retains presentation only. */
export class SkillTreeUi {
  readonly root: UiRoot;
  private view: UiSkillsElement | null = null;
  /** The open track, the choice and the plan stay while the window is closed. */
  private readonly memory: SkillWindowMemory = skillWindowMemory();
  private bounds: UiRect | undefined;
  private catalogKey = '';
  private catalog: SkillTreeModel['nodes'] | undefined;

  constructor(art: UiKitArt, private readonly callbacks: SkillTreeCallbacks, private readonly navigation: SkillTreeNavigation = {}) {
    this.root = new UiRoot({ art, scale: 1, label: 'Skills' });
  }
  get active(): boolean { return this.view !== null; }
  get selectedTrack(): SkillTrack { return this.view?.selectedTrack ?? ((this.memory.track ?? 'combat') as SkillTrack); }
  selectTrack(track: SkillTrack): void {
    this.memory.track = track; this.root.input.cancelPointers(); this.view?.selectTrack(track); this.root.arrange();
  }
  update(model: SkillTreeModel | null): void {
    if (model === null) {
      this.root.input.cancelPointers(); this.root.focus.set(null);
      this.view?.dispose(); this.view = null; this.catalogKey = ''; this.catalog = undefined; return;
    }
    const catalogKey = this.catalog === model.nodes ? this.catalogKey : JSON.stringify(model.nodes);
    this.catalog = model.nodes;
    const focused = this.root.focus.current;
    if (this.view && this.catalogKey !== catalogKey) this.root.input.cancelPointers();
    this.catalogKey = catalogKey;
    if (!this.view) {
      const { spellBar } = this.callbacks;
      this.view = uiSkills({ model, memory: this.memory, ...this.callbacks, ...this.navigation,
        ...(spellBar ? { spellBar: { ...spellBar, dropAt: ({ x, y }) => spellBar.dropAt({ x: x * this.root.zoom, y: y * this.root.zoom }) } } : {}) });
      this.root.mount(this.view); this.applyBounds();
    } else this.view.updateSkills(model);
    this.root.arrange();
    if (focused && focused !== this.root.focus.current) {
      const previous = this.root.entries().find(entry => entry.element.id === focused.id)?.element;
      if (!previous || !this.root.focus.set(previous)) this.root.focus.set(this.view.focusTarget(), 'pointer');
      this.root.arrange();
    }
  }
  private applyBounds(): void {
    if (!this.view || !this.bounds) return;
    const frame = this.bounds;
    this.view.setStyle({ position: 'absolute', inset: { left: uiFixed(frame.x), top: uiFixed(frame.y) }, width: uiFixed(frame.width), height: uiFixed(frame.height) });
    this.view.setBleed(frame.x === 0 && frame.width === this.root.viewport.width);
  }
  setBounds(_bookFrame: UiRect, viewportWidth: number, viewportHeight: number, touch = false): void {
    this.root.resize(viewportWidth, viewportHeight); this.root.setZoom(skillWindowZoom(viewportWidth, viewportHeight, touch));
    const { width, height } = this.root.viewport, frame = skillWindowPlace(width, height), changed = !this.bounds || Object.keys(frame).some(key => frame[key as keyof UiRect] !== this.bounds![key as keyof UiRect]);
    if (changed) { this.bounds = frame; this.applyBounds(); }
    this.root.arrange();
  }
  /** Opens on the chosen skill, without a keyboard ring until a key is used. */
  focus(): void { this.root.arrange(); if (this.view) this.root.focus.set(this.view.focusTarget(), 'pointer'); this.root.arrange(); }
  draw(context: CanvasRenderingContext2D): void { if (this.active) this.root.drawInContext(context); }
  dispose(): void { this.view = null; this.root.dispose(); }
}
