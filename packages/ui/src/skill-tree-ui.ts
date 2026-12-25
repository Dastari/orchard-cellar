import type { EquipmentSkillResolution, ProgressionContentDefinition, SkillNodeDefinition, SkillTrack } from '@orchard/sim';
import type { SpellBarEntry } from './spell-bar.js';
import type { LoadedAsset } from './assets.js';
import type { UiRect } from './geometry.js';
import type { UiKitArt } from './kit/components/art.js';
import { skillsMemory, uiSkills, type SkillsMemory, type SkillSpellBar, type UiSkillsElement } from './kit/components/skills/chapter.js';
import { uiGameBookPage, uiGameBookRect, type UiGameBookNavigation, type UiGameBookPage } from './kit/components/character-book.js';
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
  readonly spells?: readonly Pick<SpellBarEntry, 'spell' | 'row' | 'slot'>[];
}

export interface SkillTreeCallbacks {
  readonly prioritize?: (nodeId:string)=>void;
  /** Asks the server for one rank. A promise that rejects means it refused; the host has told the player why. */
  readonly purchase: (nodeId: string) => void | Promise<void>;
  readonly reset: (track: SkillTrack) => void;
  /** The hotbar, for spells. `dropAt` gets a point in the host's pixels. */
  readonly spellBar?: SkillSpellBar;
}

export interface SkillTreeNavigation extends UiGameBookNavigation {
  readonly artwork?: Readonly<Record<string, LoadedAsset>>;
}

/** Authority remains in subscriptions and callbacks; this host retains presentation only. */
export class SkillTreeUi {
  readonly root: UiRoot;
  private view: UiSkillsElement | null = null;
  /** The open track, the choice and the plan stay while the book is closed. */
  private readonly memory: SkillsMemory = skillsMemory();
  private page: UiGameBookPage = uiGameBookPage(640, 360); private rect: UiRect = uiGameBookRect(640, 360);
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
      this.view = uiSkills({ model, page: this.page, memory: this.memory, ...this.callbacks, ...this.navigation });
      this.root.mount(this.view); this.place();
    } else this.view.updateSkills(model);
    this.root.arrange();
    if (focused && focused !== this.root.focus.current) {
      const previous = this.root.entries().find(entry => entry.element.id === focused.id)?.element;
      if (!previous || !this.root.focus.set(previous)) this.root.focus.set(this.view.focusTarget(), 'pointer');
      this.root.arrange();
    }
  }
  private place(): void {
    const { x, y, width, height } = this.rect;
    this.view?.setStyle({ position: 'absolute', inset: { left: uiFixed(x), top: uiFixed(y) }, width: uiFixed(width), height: uiFixed(height) });
  }
  /** The book stands where it stands on every tab. */
  setBounds(_bookFrame: UiRect, viewportWidth: number, viewportHeight: number): void {
    this.root.resize(viewportWidth, viewportHeight); this.page = uiGameBookPage(viewportWidth, viewportHeight); this.rect = uiGameBookRect(viewportWidth, viewportHeight);
    this.view?.setPage(this.page); this.place(); this.root.arrange();
  }
  /** Opens on the chosen skill, without a keyboard ring until a key is used. */
  focus(): void { this.root.arrange(); if (this.view) this.root.focus.set(this.view.focusTarget(), 'pointer'); this.root.arrange(); }
  draw(context: CanvasRenderingContext2D): void { if (this.active) this.root.drawInContext(context); }
  dispose(): void { this.view = null; this.root.dispose(); }
}
