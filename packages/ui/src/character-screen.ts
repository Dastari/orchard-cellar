import type { Attributes, ContentRegistry, Direction, PlayerAppearanceChoices, PlayerAppearanceSelection, ProgressionContentDefinition, SkillTrack } from '@orchard/sim';
import { availableSkillPoints } from '@orchard/sim/skill-trees';
import type { LoadedAsset } from './assets.js';
import type { UiRect } from './geometry.js';
import type { UiKitArt } from './kit/components/art.js';
import { uiCharacter, type UiCharacterElement } from './kit/components/character.js';
import { uiGameBookPage, uiGameBookRect, type UiGameBookChapter, type UiGameBookNavigation } from './kit/components/character-book.js';
import { uiStanding, type StandingEntry } from './kit/components/local-standing.js';
import { uiLooks, type UiLooksElement } from './kit/components/looks.js';
import { LooksDraft } from './kit/components/looks/draft.js';
import { uiFixed } from './kit/layout/box.js';
import { UiRoot } from './kit/runtime/root.js';

export interface CharacterTrackProgress {
  readonly track: SkillTrack;
  readonly experience: bigint;
  readonly spentPoints?: number;
  readonly bonusPoints?: number;
}

/** Total unspent skill points across all tracks that report point spending. */
export function characterUnspentSkillPoints(model: Pick<CharacterScreenModel, 'tracks' | 'progression'>): number {
  let total = 0;
  for (const entry of model.tracks) {
    if (entry.spentPoints === undefined && entry.bonusPoints === undefined) continue;
    total += availableSkillPoints(entry.experience, entry.spentPoints ?? 0, entry.bonusPoints ?? 0, model.progression);
  }
  return total;
}

export interface CharacterEquipmentItem {
  readonly slot: number;
  readonly itemKind: string;
  readonly quantity: number;
  readonly durability?: number;
  readonly lit?: boolean;
  /** The colours it was dyed in, as `red/-/-/linen`. */ readonly dyes?: string;
}

/** Something that works on the player for a while. */
export interface CharacterEffect {
  readonly kind: string;
  readonly name: string;
  /** How long it still lasts. */
  readonly seconds: number;
  readonly harmful?: boolean;
}

export interface CharacterScreenModel {
  readonly standing?: readonly StandingEntry[];
  readonly progression?: ProgressionContentDefinition;
  readonly playerId: string;
  readonly displayName: string;
  readonly appearance: PlayerAppearanceSelection;
  readonly appearanceCatalog: PlayerAppearanceChoices;
  readonly baseAttributes: Attributes;
  readonly resolvedAttributes: Attributes;
  readonly health: number;
  readonly maxHealth: number;
  readonly mana: number;
  readonly maxMana: number;
  readonly vigour: number;
  readonly maxVigour: number;
  readonly tracks: readonly CharacterTrackProgress[];
  readonly effects: readonly CharacterEffect[];
  readonly equipment: readonly CharacterEquipmentItem[];
}

export interface CharacterScreenCallbacks {
  readonly setAppearance: (appearance: PlayerAppearanceSelection) => void | Promise<void>;
}

export function progressionWindowRect(width: number, height: number): UiRect {
  const windowWidth = Math.min(680, Math.max(0, width - 12));
  const windowHeight = Math.min(390, Math.max(0, height - 12));
  return { x: Math.round((width - windowWidth) / 2), y: Math.round((height - windowHeight) / 2), width: windowWidth, height: windowHeight };
}

export interface CharacterScreenNavigation extends UiGameBookNavigation {
  /** Turns to the Skills page, to the tree of a profession. */
  readonly onOpenSkills?: (track: SkillTrack) => void;
}
/** Pictures for the Character page that the host has. */
export interface CharacterScreenArt {
  readonly renderSign?: (context: CanvasRenderingContext2D, rect: UiRect, itemKind: string) => void;
  readonly skillIcons?: () => Readonly<Record<string, LoadedAsset>> | undefined;
  readonly renderEffect?: (context: CanvasRenderingContext2D, bounds: UiRect, effect: CharacterEffect) => void;
}

export type CharacterChapter = Extract<UiGameBookChapter, 'character' | 'look' | 'standing'>;
/** The two pages of the player's book about the player: Character and Looks. The host owns transport and subscriptions; this adapter owns
 * only presentation and the look that is being chosen, which stays when the page turns. */
export class CharacterScreen {
  readonly root: UiRoot;
  private view: UiCharacterElement | null = null;
  private standing: ReturnType<typeof uiStanding> | null = null;
  private looks: UiLooksElement | null = null;
  private draft: LooksDraft | null = null;
  private model: CharacterScreenModel | null = null;
  private page = uiGameBookPage(640, 400);
  private placed: UiRect | null = null;
  private shownChapter: CharacterChapter = 'character';
  /** The look when the book was opened, for whom. It outlives a visit to the other pages. */
  private opened: { readonly playerId: string; readonly look: PlayerAppearanceSelection } | null = null;
  constructor(art: UiKitArt, private readonly callbacks: CharacterScreenCallbacks,
    private readonly drawDoll: (context: CanvasRenderingContext2D, appearance: PlayerAppearanceSelection, facing: Direction, rect: UiRect) => void,
    private readonly drawItem: (context: CanvasRenderingContext2D, rect: UiRect, item: CharacterEquipmentItem) => void,
    private readonly navigation: CharacterScreenNavigation = {},
    private readonly contentRegistry?: () => ContentRegistry | undefined, private readonly pictures: CharacterScreenArt = {}) {
    this.root = new UiRoot({ art, scale: 1, label: 'Character' });
  }
  get active(): boolean { return this.model !== null; }
  get chapter(): CharacterChapter { return this.shownChapter; }
  /** The look the pages show: the one being chosen, before the server has answered. */
  get shown(): PlayerAppearanceSelection | null { return this.draft?.shown ?? null; }
  /** Turns to a page. Before the book is opened it says which page opens. */
  open(chapter: CharacterChapter): void {
    if (this.shownChapter === chapter) return;
    this.shownChapter = chapter;
    if (this.model) { this.unmount(); this.mountView(this.model); this.focus(); }
  }
  /** The book was closed, not only turned to a page of another host. */
  closed(): void { this.update(null); this.opened = null; }
  update(model: CharacterScreenModel | null): void {
    if (model === null) {
      if (this.model === null) return;
      this.root.input.cancelPointers(); this.root.focus.set(null); this.unmount(); this.draft?.dispose(); this.draft = null; this.model = null; this.shownChapter = 'character'; return;
    }
    if (this.model && this.model.playerId !== model.playerId) { this.root.input.cancelPointers(); this.draft?.dispose(); this.draft = null; }
    this.model = model;
    if (this.draft) this.draft.update(model.appearance);
    else {
      if (this.opened?.playerId !== model.playerId) this.opened = { playerId: model.playerId, look: model.appearance };
      this.draft = new LooksDraft(model.appearance, appearance => this.callbacks.setAppearance(appearance), () => { this.view?.refreshAppearance(); this.looks?.refreshLooks(); }, this.opened.look);
      this.looks?.dispose(); this.looks = null;
    }
    if (!this.view && !this.looks && !this.standing) this.mountView(model);
    else { this.view?.updateCharacter(model); this.looks?.updateLooks(model); this.standing?.updateEntries(model.standing ?? []); }
  }
  private unmount(): void { this.standing?.dispose(); this.standing = null; this.view?.dispose(); this.looks?.dispose(); this.view = null; this.looks = null; }
  private mountView(model: CharacterScreenModel): void {
    const { page, navigation } = this;
    const view = this.shownChapter === 'standing' ? this.standing = uiStanding(page, navigation, model.standing ?? [], this.pictures.renderSign) : this.shownChapter === 'look'
      ? this.looks = uiLooks({ model, draft: this.draft!, page, renderPortrait: this.drawDoll, ...navigation })
      : this.view = uiCharacter({ model, shown: () => this.draft?.shown ?? model.appearance,
        renderPortrait: this.drawDoll, renderEquipment: this.drawItem, contentRegistry: this.contentRegistry, page, ...this.pictures, ...navigation });
    this.root.mount(view); this.applyBounds();
  }
  private applyBounds(): void {
    const frame = this.placed;
    if (frame) (this.view ?? this.looks ?? this.standing)?.setStyle({ position: 'absolute', inset: { left: uiFixed(frame.x), top: uiFixed(frame.y) }, width: uiFixed(frame.width), height: uiFixed(frame.height) });
  }
  /** The book has one place for all its pages, in the middle of the screen, whatever room the host has in mind. */
  setBounds(_frame: UiRect, viewportWidth: number, viewportHeight: number): void {
    this.root.resize(viewportWidth, viewportHeight);
    // The book's leaves follow the viewport, resized in place so focus and drafts survive.
    const page = uiGameBookPage(viewportWidth, viewportHeight), frame = uiGameBookRect(viewportWidth, viewportHeight), { placed } = this;
    if (page.width !== this.page.width || page.height !== this.page.height || page.single !== this.page.single) { this.page = page; this.view?.setPage(page); this.looks?.setPage(page); this.standing?.setBookPage(page); }
    if (!placed || placed.x !== frame.x || placed.y !== frame.y || placed.width !== frame.width || placed.height !== frame.height) { this.placed = frame; this.applyBounds(); }
    this.root.arrange();
  }
  focus(): void {
    (this.view ?? this.looks ?? this.standing)?.setStyle({ visible: true }); this.view?.focusCharacter(); this.looks?.focusLooks(); this.standing?.focusPage(); this.root.arrange();
  }
  draw(context: CanvasRenderingContext2D): void { if (this.active) this.root.drawInContext(context); }
  dispose(): void { this.model = null; this.draft?.dispose(); this.draft = null; this.root.dispose(); }
}
