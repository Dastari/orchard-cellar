import { SPELL_EFFECTS, SPELL_STATE_EFFECTS } from '@orchard/engine/spell-effect-catalogue';
import { FOCUS_SIGNS } from '@orchard/engine/spell-effects-focus';
import { createSpellView, MAX_SPELL_CELLS, placeSpellHead, spellChance, SPELL_CHARGE_TICKS, SPELL_END_TICKS, SPELL_MOTE_BUDGET, SpellPainter, spellPhaseTime,
  type SpellDepth, type SpellEffect, type SpellPoint, type SpellView } from '@orchard/engine/spell-effects';
import { SpellLights } from '@orchard/engine/spell-lights';
import { terrainProjectedSortOffset } from '@orchard/engine/terrain-sampling';
import type { PointLight, RgbColor } from '@orchard/engine/lighting';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { AUTHORITY_TICK_MS, FIXED_UNITS_PER_PIXEL as U, TILE_SIZE_FIXED, type SpellBook, type SpellContentDefinition, type SpellSoundPhase } from '@orchard/sim';
import { readIce } from '@orchard/sim/spell-ice';
import { focuses, readStrikes, wallPlaces, WIDE_RAIN, type Point } from '@orchard/sim/pixel-magic';
import type { MagicCast, SpellState } from '@orchard/world-bindings/types';

/** Projected world pixels. `holding`: the staff or wand is already part of the drawn character. */
export type MagicAnchor = Point & { /** How far the height of the ground raises it. */ lift?: number; hand?: Point; tip?: Point; holding?: boolean };
/** Casts and states on show at once, and the marks of earlier ones that are still fading. */
export const MAX_STAGED_SPELLS = 56;

export interface SpellSceneInput {
  readonly rows: Iterable<MagicCast>;
  /** Casts whose row went since the last picture: a burst can come and go between two of them. */
  readonly passed?: Iterable<MagicCast>;
  /** What spells left on someone: wet, slowed, mending. */
  readonly states?: Iterable<SpellState>;
  /** What each spell looks and sounds like. */
  readonly book: SpellBook;
  readonly space: number;
  /** The smooth clock of everything else that moves, and the newest tick the server told us. */
  readonly tick: number;
  readonly anchors: ReadonlyMap<string, MagicAnchor>;
  /** How far a ground point is lifted on the screen by its height. */
  readonly project: (x: number, y: number) => number;
  readonly elevationAt?: (x: number, y: number) => number;
  /** Where a creature is now, unprojected. `fallen`: also when it has just been defeated. */
  readonly target?: (id: bigint, fallen?: boolean) => Point | undefined;
  /** Further places that a spell touches, in projected pixels: for drawings that are only tried out. */
  readonly points?: (id: bigint) => readonly (Point & { readonly at?: number })[] | undefined;
  /** Hidden casts are neither drawn nor lit. */
  readonly visible?: (x: number, y: number) => boolean;
  readonly own?: string | undefined;
  /** Whoever is just travelling is not drawn, and neither is what they hold. */
  readonly passing?: (id: string) => boolean;
  /** Middle of the view, projected. */
  readonly centreX: number;
  readonly centreY: number;
  /** Reduced motion: what is only for show stays away. */
  readonly calm: boolean;
  /** No flash and no flicker; `calm` says that too. */
  readonly reducedFlashes?: boolean;
}
type Mutable<T> = { -readonly [K in keyof T]: T[K] };
interface Slot {
  key: bigint | string; used: boolean; /** Of a state; a cast has none. */ subject: string | null; seen: number; owner: string; focus: string; scroll: boolean; sounds: StageSounds | undefined; /** What a state counted last. */ amount: number; hidden: boolean; space: number;
  /** Of something that goes about: where it is drawn, unprojected. */
  readonly roam: SpellPoint;
  /** Foot of the caster at the cast, its last anchor, and the tip relative to that anchor, projected. */
  readonly foot: SpellPoint; readonly tipOffset: SpellPoint; tipKnown: boolean; /** The staff has come down in the throw, and the spell starts from there. */ thrown: boolean; actor: MagicAnchor | undefined;
  readonly view: SpellView;
  /** Unprojected ground rows of caster and target, for the painter's order; and the lift of each. */
  casterX: number; casterY: number; targetY: number; targetX: number; casterLevel: number; targetLevel: number; side: number;
  readonly items: readonly Mutable<WorldDepthItem>[];
}

/**
 * Turns the replicated casts into pictures, light and sound. The rows decide all that matters; what is kept here is
 * only what a row cannot tell: that a charge was broken off, and the traces that outlive the row.
 */
export class SpellStage {
  readonly painter = new SpellPainter();
  readonly lights = new SpellLights();
  private readonly slots: Slot[] = [];
  private passing: SpellSceneInput['passing'];
  private frame = 0;
  private space = -1;
  private tick = 0;
  /** Ticks since the last picture. */
  private step = 0;
  private calm = false;
  private readonly options: { calm: boolean; motes: number; lift?: number } = { calm: false, motes: 0 };
  private readonly shine = { calm: false, centreX: 0, centreY: 0, elevation: 0, own: false };
  private anchors: ReadonlyMap<string, MagicAnchor> = new Map();
  private readonly heard = new Map<string, number>();
  private context: CanvasRenderingContext2D | null = null;
  private readonly camera = { x: 0, y: 0, scale: 1 };
  private receiver: ((x: number, y: number, draw: () => void, face: 'flat' | 'south') => void) | undefined;
  /** Called once for each phase that begins and has a sound. */
  sound: ((name: string, view: SpellView) => void) | undefined;
  constructor(private readonly effects: ReadonlyMap<string, SpellEffect> = SPELL_EFFECTS) {}

  clear(): void { for (const slot of this.slots) slot.used = false; this.lights.begin(); this.lights.gate.clear(); }
  /** The casts now on show, for tests and the debug panel. */
  *views(): Iterable<SpellView> { for (const slot of this.slots) if (slot.used && !slot.hidden) yield slot.view; }

  update(input: SpellSceneInput): void {
    if (input.space !== this.space) { this.clear(); this.space = input.space; }
    const before = this.tick; this.tick = input.tick; this.step = Math.min(10, input.tick - before); this.calm = input.calm; this.anchors = input.anchors; this.passing = input.passing; this.frame += 1; this.painter.art.beginFrame();
    this.options.calm = input.calm; this.options.motes = SPELL_MOTE_BUDGET;
    for (const rows of input.passed === undefined ? [input.rows] : [input.passed, input.rows]) for (const row of rows) {
      const spell = row.spaceId === input.space ? input.book.spells.get(row.spell) : undefined, effect = spell && this.effects.get(spell.effect); if (effect === undefined) continue;
      const slot = this.slot(row, effect, spell!, input.book.scrolls.has(row.focus)); if (slot !== undefined) this.follow(slot, row, input, spell!.numbers.warnTicks ?? 0);
    }
    if (input.states !== undefined) for (const row of input.states) {
      const effect = row.spaceId === input.space ? SPELL_STATE_EFFECTS.get(row.kind) : undefined; if (effect === undefined || input.tick >= Number(row.until)) continue;
      const slot = this.claim(row.id, effect); if (slot !== undefined) this.attend(slot, row, input);
    }
    this.lights.begin();
    for (const slot of this.slots) {
      if (!slot.used) continue;
      const { view } = slot, { effect } = view; view.tick = input.tick;
      if (slot.seen !== this.frame) this.lost(slot, input);
      if (!slot.used) continue;
      this.place(slot, input);
      const done = view.cancelled >= 0 ? view.tick - view.cancelled > SPELL_END_TICKS : view.ended >= 0 ? view.tick - view.ended > SPELL_END_TICKS : view.impact >= 0 && view.tick - view.impact > effect.after + view.stay;
      if (done) { if (slot.seen !== this.frame) slot.used = false; continue; }
      if (slot.hidden) continue;
      const { shine } = this; shine.calm = input.calm || input.reducedFlashes === true; shine.centreX = input.centreX; shine.centreY = input.centreY; shine.own = slot.owner === input.own; shine.elevation = spellPhaseTime(view, 'impact') >= 0 && effect.path !== 'none' ? slot.targetLevel : slot.casterLevel;
      this.lights.add(view, shine);
      if (this.sound !== undefined && slot.sounds !== undefined && before > 0) for (const phase of PHASES) {
        const name = slot.sounds[phase]; if (name === undefined) continue;
        const now = spellPhaseTime(view, phase); if (now < 0 || now >= view.tick - before + .001 || now >= 4) continue;
        // Near ones only, and many casts at once are one sound.
        const { x, y } = view.places[phase === 'impact' ? 'aim' : 'caster'], near = shine.own || Math.hypot(x - input.centreX, y - input.centreY) < HEARD;
        if (near && Math.abs(input.tick - (this.heard.get(name) ?? -99)) > 2) { this.heard.set(name, input.tick); this.sound(name, view); }
      }
    }
  }
  private slot(row: MagicCast, effect: SpellEffect, spell: SpellContentDefinition, scroll: boolean): Slot | undefined {
    // A row that is new to us but long over has nothing left to show.
    const over = row.expires && this.tick >= Number(row.expires), slot = this.claim(row.id, effect, !over); if (slot === undefined || slot.view.start >= 0) return slot;
    slot.owner = row.owner.toHexString(); slot.focus = row.focus; slot.scroll = scroll; slot.sounds = spell.sounds; slot.space = row.spaceId; slot.view.charge = spell.castTicks || SPELL_CHARGE_TICKS; slot.view.reach = spell.numbers.reachPixels ?? (spell.numbers.radiusTiles ?? 0) * 16 + 8; slot.view.id = Number(row.id % 65536n); slot.view.start = Number(row.start);
    return slot;
  }
  /** The slot of a row, or a fresh one whose view has not started. */
  private claim(key: bigint | string, effect: SpellEffect, fresh = true): Slot | undefined {
    let free: Slot | undefined;
    for (const slot of this.slots) if (slot.used && slot.key === key) return slot; else if (!slot.used) free ??= slot;
    if (!fresh) return undefined;
    if (free === undefined) {
      if (this.slots.length < MAX_STAGED_SPELLS) { free = this.create(this.slots.length); this.slots.push(free); }
      else { let oldest: Slot | undefined; for (const slot of this.slots) if (slot.seen !== this.frame && (oldest === undefined || slot.view.start < oldest.view.start)) oldest = slot; if (oldest === undefined) return undefined; free = oldest; }
    }
    const { view } = free;
    free.used = true; free.key = key; free.subject = null; free.sounds = undefined; free.amount = 0; free.tipKnown = free.thrown = false; free.actor = undefined; free.roam.x = Number.NaN;
    view.effect = effect; view.start = view.release = view.impact = view.cancelled = view.ended = view.hit = -1; view.charge = SPELL_CHARGE_TICKS; view.stay = view.reach = 0; view.wide = view.walking = false; view.heading = 1; view.cellCount = 0;
    view.places.follower.x = view.places.origin.x = Number.NaN;
    return free;
  }
  /** Keeps a state on the one who has it. */
  private attend(slot: Slot, row: SpellState, input: SpellSceneInput): void {
    const { view } = slot, since = Number(row.since);
    // The same state anew begins again; less of it than before is a blow.
    if (view.start !== since) { view.hit = -1; slot.sounds = STATE_SOUNDS[row.kind]; } else if (row.amount < slot.amount) view.hit = input.tick;
    slot.amount = row.amount; view.ended = -1;
    slot.seen = this.frame; slot.subject = row.subject; slot.space = row.spaceId; view.start = view.release = view.impact = since;
    view.id = since % 65536; this.stand(slot, input);
    // Neighbouring tiles that caught fire together do not burn in step.
    if (row.subject.startsWith('grass:')) { const own = spellChance(...tileOf(row.subject.slice(6))); view.id = Math.floor(own * 65536); view.impact = since - Math.floor(own * 8); }
  }
  private stand(slot: Slot, input: SpellSceneInput): void {
    const subject = slot.subject!, name = subject.slice(subject.indexOf(':') + 1), { places } = slot.view;
    if (subject.startsWith('player:')) {
      const anchor = input.anchors.get(name); slot.hidden = anchor === undefined; if (anchor === undefined) return;
      slot.foot.x = slot.casterX = anchor.x; slot.foot.y = anchor.y; slot.casterY = anchor.y + (anchor.lift ?? 0); slot.casterLevel = input.elevationAt?.(slot.casterX, slot.casterY - SHOES) ?? 0;
    } else {
      const at = subject.startsWith('npc:') ? input.target?.(BigInt(name)) : subject.startsWith('grass:') ? tileMiddle(name) : undefined; slot.hidden = at === undefined || input.visible !== undefined && !input.visible(at.x, at.y); if (at === undefined) return;
      slot.foot.x = at.x; slot.foot.y = at.y - input.project(at.x, at.y) + SHOES; slot.casterX = at.x; slot.casterY = at.y + SHOES; slot.casterLevel = input.elevationAt?.(at.x, at.y) ?? 0;
    }
    places.caster.x = slot.foot.x; places.caster.y = slot.foot.y - SHOES;
  }
  /** Takes over what the row says. */
  private follow(slot: Slot, row: MagicCast, input: SpellSceneInput, warn: number): void {
    const { view } = slot, { places, effect } = view, x = row.x / U, y = row.y / U; let aimX = row.aimX / U, aimY = row.aimY / U;
    if (effect.roams && row.release && input.tick >= Number(row.impact)) ({ x: aimX, y: aimY } = this.roam(slot, row, aimX, aimY, input));
    slot.seen = this.frame; slot.hidden = input.visible !== undefined && !input.visible(x, y);
    slot.foot.x = x; slot.foot.y = y - input.project(x, y); slot.casterX = x; slot.casterY = y; slot.targetX = aimX; slot.targetY = aimY; slot.side = aimX < x ? -1 : 1;
    slot.casterLevel = input.elevationAt?.(x, y) ?? 0; slot.targetLevel = input.elevationAt?.(aimX, aimY) ?? 0;
    places.aim.x = places.ground.x = aimX; places.ground.y = aimY - input.project(aimX, aimY); places.aim.y = places.ground.y - effect.aimLift;
    if (row.release) { view.release = Number(row.release); view.impact = Number(row.impact); view.stay = effect.stays ? Math.max(0, Number(row.expires) - view.impact) : 0; }
    view.wide = row.cells === WIDE_RAIN; view.cellCount = 0;
    if (effect.aim === 'area') {
      const mask = view.wide ? row.power : row.cells, radius = view.wide ? 2 : 1, width = radius * 2 + 1;
      for (let i = 0; i < width * width; i += 1) if (mask & 1 << i) {
        const cellX = aimX + (i % width - radius) * 16, cellY = aimY + (Math.floor(i / width) - radius) * 16;
        view.cells[view.cellCount * 2] = cellX; view.cells[view.cellCount * 2 + 1] = cellY - input.project(cellX, cellY); view.cellCount += 1;
      }
    }
    if (effect.path === 'none' && effect.tiles) for (const { x: tileX, y: tileY } of readIce(row.subject)) this.cell(view, tileX * 16 + 8, tileY * 16 + 8, input);
    if (effect.aim === 'line') for (const place of wallPlaces(row, { x: row.aimX, y: row.aimY }, TILE_SIZE_FIXED)) this.cell(view, place.x / U, place.y / U, input);
    // Each strike is told `warn` ticks before it falls, and its drawings begin then.
    if (effect.strikes && view.impact >= 0) for (const strike of readStrikes(row.subject)) this.cell(view, strike.x, strike.y, input, strike.tick - warn - view.impact);
    // The first one struck is the target itself.
    if (effect.jumps && view.impact >= 0 && row.subject !== '') for (const id of row.subject.split(',').slice(1)) {
      const at = input.target?.(BigInt(id), true); if (at !== undefined) this.cell(view, at.x, at.y, input);
    }
    // Friends are named by who they are, and stand where they are drawn.
    if (effect.friends && view.impact >= 0 && row.subject !== '') for (const id of row.subject.split(',').slice(1)) {
      const at = input.anchors.get(id); if (at === undefined || view.cellCount >= MAX_SPELL_CELLS) continue;
      view.cells[view.cellCount * 2] = at.x; view.cells[view.cellCount * 2 + 1] = at.y - SHOES; view.cellAt[view.cellCount] = 0; view.cellCount += 1;
    }
    const points = input.points?.(row.id);
    if (points !== undefined) for (const point of points) if (view.cellCount < MAX_SPELL_CELLS) { view.cells[view.cellCount * 2] = point.x; view.cells[view.cellCount * 2 + 1] = point.y; view.cellAt[view.cellCount] = point.at ?? 0; view.cellCount += 1; }
    const actor = input.anchors.get(slot.owner); slot.actor = actor;
    const target = input.target?.(row.target);
    if (target !== undefined && Math.hypot(target.x - aimX, target.y - aimY) < 64) { places.target.x = target.x; places.target.y = target.y - input.project(target.x, target.y); } else { places.target.x = places.ground.x; places.target.y = places.ground.y; }
  }
  /** The server moves it in steps; here it walks between them, looks where it goes or at its enemy, and bites when the count of its bites rises. */
  private roam(slot: Slot, row: MagicCast, goalX: number, goalY: number, input: SpellSceneInput): SpellPoint {
    const { view, roam } = slot;
    if (Number.isNaN(roam.x) || input.calm || Math.hypot(goalX - roam.x, goalY - roam.y) > 96) { roam.x = goalX; roam.y = goalY; slot.amount = row.cells; }
    const away = Math.hypot(goalX - roam.x, goalY - roam.y), step = Math.min(away, Math.max(1.4, away * .3) * this.step);
    view.walking = away > .8;
    if (view.walking) { const aside = goalX - roam.x; roam.x += (goalX - roam.x) / away * step; roam.y += (goalY - roam.y) / away * step; if (Math.abs(aside) > 1) view.heading = aside < 0 ? -1 : 1; }
    else { roam.x = goalX; roam.y = goalY; const enemy = row.target ? input.target?.(row.target) : undefined; if (enemy !== undefined && Math.abs(enemy.x - roam.x) > 1) view.heading = enemy.x < roam.x ? -1 : 1; }
    if (row.cells > slot.amount) view.hit = input.tick; slot.amount = row.cells;
    return roam;
  }
  /** One more place that the spell touches. */
  private cell(view: SpellView, x: number, y: number, input: SpellSceneInput, at = 0): void {
    const n = view.cellCount; if (n >= MAX_SPELL_CELLS) return;
    view.cells[n * 2] = x; view.cells[n * 2 + 1] = y - input.project(x, y); view.cellAt[n] = at; view.cellCount = n + 1;
  }
  /** The row is gone: a charge was broken off, a wisp was let go, anything else simply burns out. */
  private lost(slot: Slot, input: SpellSceneInput): void {
    const { view } = slot; if (slot.subject === null) slot.actor = input.anchors.get(slot.owner);
    if (view.release < 0) { if (view.cancelled < 0) view.cancelled = view.tick; }
    else if (!Number.isFinite(view.effect.after) && view.ended < 0) view.ended = Math.max(view.tick, view.impact);
  }
  private place(slot: Slot, input: SpellSceneInput): void {
    if (slot.subject !== null) { if (slot.seen !== this.frame) this.stand(slot, input); return; }
    const { view, actor } = slot, { places, effect } = view, charging = view.release < 0 || view.tick < view.release;
    places.caster.x = actor?.x ?? slot.foot.x; places.caster.y = (actor?.y ?? slot.foot.y) - SHOES;
    // Someone who comes in the middle of a flight has not seen where it began.
    const late = Number.isNaN(places.origin.x);
    if (charging && view.cancelled < 0 || late) this.tip(slot, actor);
    if (charging || late) { const from = effect.start === 'caster' ? places.caster : places.tip; places.origin.x = from.x; places.origin.y = from.y; }
    placeSpellHead(view);
    if (effect.path === 'none' && !charging) {
      // It leaves the tip for its place behind the shoulder and lags a little when its owner walks.
      const { follower } = places, goalX = places.caster.x - slot.side * 17, goalY = places.caster.y - 25;
      if (Number.isNaN(follower.x)) { const settled = view.tick - view.release > 20; follower.x = settled ? goalX : places.origin.x; follower.y = settled ? goalY : places.origin.y; }
      if (view.ended < 0 && actor !== undefined) {
        const pull = input.calm || Math.hypot(goalX - follower.x, goalY - follower.y) > 96 ? 1 : 1 - .75 ** Math.max(0, this.step);
        follower.x += (goalX - follower.x) * pull; follower.y += (goalY - follower.y) * pull;
        if (Math.abs(goalX - follower.x) < .3) follower.x = goalX; if (Math.abs(goalY - follower.y) < .3) follower.y = goalY;
      }
      slot.hidden ||= actor === undefined && view.ended < 0;
    }
  }
  /** The tip is measured while the figure is drawn, after the lights: use the offset of the last picture. */
  private tip(slot: Slot, actor: MagicAnchor | undefined): void {
    const { tip } = slot.view.places, lift = Math.min(1, Math.max(0, slot.view.tick - slot.view.start) / SPELL_CHARGE_TICKS);
    if (actor?.tip !== undefined || actor?.hand !== undefined) {
      const point = actor.tip ?? focusTip(slot, actor.hand!, lift); slot.tipOffset.x = point.x - actor.x; slot.tipOffset.y = point.y - actor.y; slot.tipKnown = true;
    }
    const base = actor ?? slot.foot;
    if (slot.tipKnown) { tip.x = base.x + slot.tipOffset.x; tip.y = base.y + slot.tipOffset.y; }
    else { const hand = { x: base.x + slot.side * 5, y: base.y - 7 - lift * 3 }, point = focusTip(slot, hand, lift); tip.x = point.x; tip.y = point.y; }
  }

  /** Puts what is on show into the painter's queue: marks below everyone, flames behind and in front of what they touch. */
  enqueue(items: WorldDepthItem[], context: CanvasRenderingContext2D, cameraX: number, cameraY: number, scale: number, groundFootY: number, receiver?: SpellStage['receiver'],
    /** The row on the map of a foot as it is drawn on a height; it puts the item before or behind hills. */
    mapY?: (worldX: number, drawnFootY: number, level: number, lying: boolean) => number): void {
    this.context = context; this.camera.x = cameraX; this.camera.y = cameraY; this.camera.scale = scale; this.receiver = receiver;
    for (const slot of this.slots) {
      if (!slot.used || slot.hidden) continue;
      const { view } = slot, { places } = view, hit = spellPhaseTime(view, 'impact') >= 0 && view.effect.path !== 'none', flying = spellPhaseTime(view, 'flight') >= 0 && view.effect.path !== 'none';
      const p = flying && view.impact > view.release ? (view.tick - view.release) / (view.impact - view.release) : 0;
      // The row on which it stands: the caster, the ground below the bolt, or what was hit.
      const centre = hit ? places.ground.y : flying ? places.caster.y + SHOES + (places.ground.y - places.caster.y - SHOES) * p : places.caster.y + SHOES, level = hit || p > .5 ? slot.targetLevel : slot.casterLevel, area = !hit ? 0 : view.effect.aim === 'area' ? view.wide ? 40 : 24 : view.effect.aim === 'ring' && !view.effect.strikes ? view.reach * .45 : 0;
      for (let i = 0; i < DEPTHS.length; i += 1) {
        const depth = DEPTHS[i]!; if (!this.painter.has(view, depth, false, this.options) && !this.painter.has(view, depth, true, this.options) && !(depth === 'front' && spellPhaseTime(view, 'charge') >= 0)) continue;
        const item = slot.items[i]!;
        item.footY = depth === 'ground' ? groundFootY : depth === 'behind' ? centre - area - .5 : centre + area + (hit ? BLAST : 1.5); item.elevationLayer = Math.ceil(Math.max(0, level - .001)); item.depthOffset = terrainProjectedSortOffset(level);
        item.mapY = mapY?.(places.ground.x, depth === 'ground' ? places.ground.y : item.footY, level, depth === 'ground');
        // A prepared item keeps last picture's keys; start clean.
        item.tie = TIES[slotIndex(item)]!; const prepared = item as Partial<Mutable<WorldDepthItem>>; delete prepared.sortKey; delete prepared.sortIdentity; delete prepared.debugTie;
        items.push(item);
      }
    }
  }
  private create(index: number): Slot {
    const items = DEPTHS.map((depth, i) => {
      const item: Mutable<WorldDepthItem> = { footY: 0, tie: TIES[index * 3 + i]!, elevationLayer: 0, depthPhase: depth === 'ground' ? 'surface' : 'entity', draw: () => this.draw(slot, depth) };
      indices.set(item, index * 3 + i); return item;
    });
    const slot: Slot = { key: 0n, used: false, subject: null, seen: 0, amount: 0, owner: '', focus: '', scroll: false, sounds: undefined, hidden: false, space: 0, foot: { x: 0, y: 0 }, tipOffset: { x: 0, y: 0 }, tipKnown: false, thrown: false, actor: undefined, roam: { x: Number.NaN, y: 0 },
      view: createSpellView(SPELL_EFFECTS.values().next().value!), casterX: 0, casterY: 0, targetY: 0, targetX: 0, casterLevel: 0, targetLevel: 0, side: 1, items };
    return slot;
  }
  private draw(slot: Slot, depth: SpellDepth): void {
    const context = this.context; if (context === null) return;
    const { view } = slot, { painter, options, camera } = this;
    context.save(); context.imageSmoothingEnabled = false;
    if (depth === 'front' && spellPhaseTime(view, 'charge') >= 0) {
      // The figure has been drawn by now, so its hand is known to the pixel.
      const { tip, origin } = view.places; if (view.cancelled < 0) { slot.actor = this.anchors.get(slot.owner) ?? slot.actor; this.tip(slot, slot.actor); if (view.effect.start !== 'caster') { origin.x = tip.x; origin.y = tip.y; } }
      this.focus(context, slot);
    } else if (depth === 'front' && slot.subject === null && !slot.thrown && view.release >= 0 && view.tick < view.release + 3) {
      // The staff swings as the spell leaves it: flash and flight begin at the tip as it is now, not where it was raised.
      const anchor = this.anchors.get(slot.owner);
      if (anchor?.tip !== undefined || anchor?.hand !== undefined) {
        slot.thrown = true; this.tip(slot, anchor);
        if (view.effect.start !== 'caster') { const { tip, origin } = view.places; origin.x = tip.x; origin.y = tip.y; placeSpellHead(view); }
      }
    }
    if (painter.has(view, depth, true, options)) {
      const hit = spellPhaseTime(view, 'impact') >= 0 && view.effect.path !== 'none';
      options.lift = hit ? slot.targetY - view.places.ground.y : slot.casterY - slot.foot.y;
      if (this.receiver) this.receiver(hit ? slot.targetX : slot.casterX, hit ? slot.targetY : slot.casterY, () => painter.paint(context, view, depth, true, camera, options), depth === 'ground' ? 'flat' : 'south');
      else painter.paint(context, view, depth, true, camera, options);
    }
    painter.paint(context, view, depth, false, camera, options);
    this.sign(context, slot, depth);
    context.restore();
  }
  /** A higher staff or wand shows its own sign at the tip, whatever the spell. */
  private sign(context: CanvasRenderingContext2D, { view, focus, subject }: Slot, depth: SpellDepth): void {
    const sign = subject === null ? FOCUS_SIGNS.get(focus) : undefined; if (sign === undefined || spellPhaseTime(view, 'release') > SIGN_TICKS) return;
    const { effect } = view; view.effect = sign; this.painter.paint(context, view, depth, false, this.camera, this.options); view.effect = effect;
  }
  /** Corners round the ground that will be touched; they close in while the spell gathers. */
  private marker(context: CanvasRenderingContext2D, view: SpellView): void {
    const { scale } = this.camera, { ground } = view.places, { aim } = view.effect, area = aim !== 'point', ring = aim === 'ring' && view.reach > 0, line = aim === 'line' && view.cellCount > 1, t = spellPhaseTime(view, 'charge'), unit = scale > 1 ? scale / 2 : 1;
    const wide = line ? Math.abs(view.cells[view.cellCount * 2 - 2]! - view.cells[0]!) / 2 + 8 : ring ? view.reach : area ? 24 : 8, tall = line ? Math.abs(view.cells[view.cellCount * 2 - 1]! - view.cells[1]!) / 2 + 8 : wide;
    const closing = this.calm ? 0 : Math.max(0, 1 - t / 4) * 5, half = Math.round(wide + closing), high = Math.round(tall + closing), arm = area ? 6 : 4, x = Math.round(ground.x * scale) - Math.round(this.camera.x * scale), y = Math.round(ground.y * scale) - Math.round(this.camera.y * scale), flat = area ? 1 : .55;
    for (const [grow, colour] of [[unit, view.effect.ramp[0]!], [0, view.effect.ramp[view.effect.ramp.length - 3]!]] as const) {
      context.fillStyle = colour;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        const cx = x + sx * half * scale, cy = y + Math.round(sy * high * flat * scale);
        box(context, sx > 0 ? cx - arm * scale : cx, cy - (sy > 0 ? scale : 0), arm * scale, scale, grow);
        box(context, sx > 0 ? cx - scale : cx, sy > 0 ? cy - arm * scale * flat : cy, scale, arm * scale * flat, grow);
      }
    }
  }
  /** A figure without a wardrobe holds nothing, and nobody is drawn holding a scroll: show the thing itself. */
  private focus(context: CanvasRenderingContext2D, slot: Slot): void {
    const { actor, focus, scroll, side } = slot; if (!scroll && actor?.holding || this.passing?.(slot.owner) === true) return;
    const { tip } = slot.view.places, { scale } = this.camera, hand = actor?.hand ?? { x: tip.x - side * 4, y: tip.y + (scroll ? 3 : isStaff(focus) ? 15 : 8) };
    const px = (x: number, y: number, w: number, h: number, colour: string): void => { context.fillStyle = colour; context.fillRect(Math.round(x * scale) - Math.round(this.camera.x * scale), Math.round(y * scale) - Math.round(this.camera.y * scale), w * scale, h * scale); };
    if (scroll) { px(hand.x - 5, hand.y - 5, 11, 8, '#5a2726'); px(hand.x - 4, hand.y - 4, 9, 6, '#fde3b0'); px(hand.x - 2, hand.y - 3, 5, 1, '#1fa4cf'); px(hand.x - 2, hand.y - 1, 4, 1, '#1fa4cf'); px(hand.x - 5, hand.y - 6, 11, 2, '#cf9450'); return; }
    const steps = Math.max(1, Math.ceil(Math.hypot(tip.x - hand.x, tip.y - hand.y))), below = isStaff(focus) ? 9 : 2;
    for (const [grow, colour] of [[1, '#260f1c'], [0, '#b06436']] as const) for (let i = -below; i <= steps; i += 1) px(Math.round(hand.x + (tip.x - hand.x) * i / steps) - grow, Math.round(hand.y + (tip.y - hand.y) * i / steps) - grow, 1 + grow * 2, 1 + grow * 2, colour);
  }
  pushLights(lights: PointLight[]): void { this.lights.pushTo(lights); }
  /** After the light pass of the frame. `smooth`: the light layer is filtered, as in Classic and Dynamic. */
  compose(context: CanvasRenderingContext2D, cameraX: number, cameraY: number, scale: number, ambient: RgbColor, smooth: boolean): void {
    this.camera.x = cameraX; this.camera.y = cameraY; this.camera.scale = scale; this.lights.compose(context, this.camera, ambient, smooth);
    // Where a spell will land is information: night must not hide it.
    for (const slot of this.slots) if (slot.used && !slot.hidden && slot.view.effect.aim !== undefined && spellPhaseTime(slot.view, 'charge') >= 0) this.marker(context, slot.view);
  }
}
const isStaff = (focus: string): boolean => Object.hasOwn(focuses, focus) && focuses[focus]!.hands === 2;
/** A player's anchor lies this far below the soles, see `terrainContactWorldYForPlayer`. */
const SHOES = 8;
/** For so long after the release the sign of a staff or wand is still seen. */
const SIGN_TICKS = 14;
/** What is hit stands inside the blast: a figure's anchor may lie a little in front of the point. */
const BLAST = 10;
const DEPTHS: readonly SpellDepth[] = ['ground', 'behind', 'front'];
type StageSounds = Readonly<Partial<Record<SpellSoundPhase | 'hit', string>>>;
const PHASES: readonly (SpellSoundPhase | 'hit')[] = ['charge', 'cancel', 'release', 'impact', 'hit', 'end'];
/** States that can be heard. */
const STATE_SOUNDS: Readonly<Record<string, StageSounds>> = { warded: { hit: 'spell_ward_hit', end: 'spell_ward_break' }, mirrored: { hit: 'spell_ward_hit', end: 'spell_ward_break' },
  stoneskin: { end: 'spell_root_snare' }, frozen: { impact: 'spell_frost_hit' }, jolted: { impact: 'spell_spark' }, reflected: { impact: 'spell_ward_hit' }, ablaze: { impact: 'spell_kindle' } };
/** Of `<space>:<tileX>:<tileY>`. */
const tileOf = (name: string): [number, number] => { const [, x, y] = name.split(':').map(Number); return [x!, y!]; };
/** The middle of a tile, a little aside, so that a burning field is no grid. */
function tileMiddle(name: string): SpellPoint { const [x, y] = tileOf(name); return { x: x * 16 + 8 + (spellChance(x, y, 1) - .5) * 9, y: y * 16 + 8 + (spellChance(x, y, 2) - .5) * 7 }; }
/** Pixels from the middle of the view. */
const HEARD = 190;
const TIES: readonly string[] = Array.from({ length: MAX_STAGED_SPELLS * 3 }, (_, index) => `spell:${index}`);
const indices = new WeakMap<object, number>();
const slotIndex = (item: object): number => indices.get(item)!;
function box(context: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, grow: number): void { context.fillRect(Math.round(x - grow), Math.round(y - grow), Math.round(w + grow * 2), Math.round(h + grow * 2)); }
function focusTip(slot: { side: number; focus: string; scroll: boolean }, hand: Point, lift: number): Point {
  const { scroll } = slot;
  return { x: hand.x + slot.side * (scroll ? 1 : 3 + lift * 4), y: hand.y - (scroll ? 5 : isStaff(slot.focus) ? 15 : 8) };
}

/** The paths of ice in this place that still carry somebody, each as its list of tiles. */
export function frozenPaths(states: Iterable<{ readonly kind: string; readonly subject: string; readonly spaceId: number; readonly until: bigint }>, space: number, tick: bigint): string[] {
  const paths: string[] = [];
  for (const row of states) if (row.kind === 'ice' && row.spaceId === space && row.until > tick) paths.push(row.subject.slice('ice:'.length));
  return paths;
}

/**
 * Delay in milliseconds before a jumping spell's arc reaches `targetId`,
 * matching `SpellPainter`'s arc `hop` cadence so damage numbers and hit
 * feedback appear as each lightning jump arrives instead of all on tick 0.
 */
export function spellJumpImpactDelayMs(
  rows: Iterable<MagicCast>,
  book: SpellBook,
  spaceId: number,
  targetId: bigint,
  authorityTick?: bigint,
  effects: ReadonlyMap<string, SpellEffect> = SPELL_EFFECTS,
): number {
  const targetKey = targetId.toString();
  let delayMs = 0;
  for (const row of rows) {
    if (row.spaceId !== spaceId || row.impact <= 0n || row.subject === '') continue;
    if (authorityTick !== undefined && Math.abs(Number(row.impact - authorityTick)) > 4) continue;
    const spell = book.spells.get(row.spell);
    const effect = spell === undefined ? undefined : effects.get(spell.effect);
    if (effect?.jumps !== true) continue;
    const arc = effect.layers.find((layer) => layer.kind === 'arc' && layer.hop !== undefined);
    if (arc === undefined || arc.kind !== 'arc' || arc.hop === undefined) continue;
    const jumpIndex = row.subject.split(',').slice(1).indexOf(targetKey);
    if (jumpIndex < 0) continue;
    const candidateMs = Math.round(((arc.from ?? 0) + (jumpIndex + 1) * arc.hop) * AUTHORITY_TICK_MS);
    if (candidateMs > delayMs) delayMs = candidateMs;
  }
  return delayMs;
}
