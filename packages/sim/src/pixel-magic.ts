import { advanceVitals, createBaseAttributes, createFullVitalState, resolveStats } from './stats.js';
// Local encounter, in world pixels and 20 Hz authority ticks. Tuning is provisional.
export type Point = { x: number; y: number };
export type Caster = Point & { facing: 1 | -1; tip?: Point };
/** Every spell in the game, in bar order. The hotbar, the learned-spell rows and the server read this table, so a new
 * spell needs an entry here, its effect in the caster, and nothing else to be learned, put on the bar and cast.
 * `target`: `enemy` and `ground` spells are armed first and cast at the next target; `self` spells cast at once.
 * `icon`: the skill node whose icon stands for the spell. */
export const spells = {
  fire: { name: 'Firebolt', cost: 1200, cooldown: 28, range: 224, target: 'enemy', icon: 'magic_fire_mastery' },
  rain: { name: 'Summon Rain', cost: 2400, cooldown: 60, range: 208, target: 'ground', icon: 'magic_rain_mastery' },
  wisp: { name: 'Wisp Light', cost: 800, cooldown: 40, range: 0, target: 'self', icon: 'magic_wisp_mastery' },
} as const;
export type Spell = keyof typeof spells;
export const spellIds = Object.keys(spells) as readonly Spell[];
export const isSpell = (id: string): id is Spell => Object.hasOwn(spells, id);

/** What each primer teaches when it is read. */
export const primers: Readonly<Record<string, readonly Spell[]>> = { aether_primer: ['fire', 'rain', 'wisp'] };
/** The spell each scroll casts once, for anyone, without a staff or wand. */
export const scrolls: Readonly<Record<string, Spell>> = { wisp_scroll: 'wisp' };
/** Staffs, wands and spell books. A two-handed focus counts only while the off hand is empty. The tier is a tenth of
 * the item level. */
export const focuses: Readonly<Record<string, { readonly hands: 1 | 2; readonly tier: number }>> = {
  ash_staff: { hands: 2, tier: 0 },
  ash_wand: { hands: 1, tier: 0 },
  wand_bone: { hands: 1, tier: 0 },
  staff_crook: { hands: 2, tier: 0 },
  wand_spiral: { hands: 1, tier: 1 },
  staff_ringed: { hands: 2, tier: 1 },
  wand_crystal: { hands: 1, tier: 1 },
  spell_book: { hands: 1, tier: 2 },
  staff_orb: { hands: 2, tier: 2 },
  wand_star: { hands: 1, tier: 3 },
  staff_winged: { hands: 2, tier: 3 },
  staff_crystal: { hands: 2, tier: 3 },
};
export type CarriedFocus = Readonly<{
  itemKind: string; quantity: number; durability?: number | undefined; container: string; index: number;
}>;
/** The staff or wand a caster draws, from the cells they carry (main hand first, then hotbar, then bag). In order: the
 * highest tier, the one already in the main hand, a staff before a wand, the most durability left, the first cell. */
export function bestFocus<T extends CarriedFocus>(carried: readonly T[], offHandFree: boolean): T | undefined {
  const inHand = (cell: T) => (cell.container === 'equipment' ? 1 : 0);
  let best: T | undefined;
  for (const cell of carried) {
    const rule = Object.hasOwn(focuses, cell.itemKind) ? focuses[cell.itemKind] : undefined;
    if (!rule || !cell.quantity || !cell.durability || (rule.hands === 2 && !offHandFree)) continue;
    const than = best && focuses[best.itemKind]!;
    const better = !best || !than ? 1
      : rule.tier - than.tier || inHand(cell) - inHand(best) || rule.hands - than.hands
        || cell.durability - (best.durability ?? 0);
    if (better > 0) best = cell;
  }
  return best;
}
// Wide rain uses the cast power field for its 25-bit mask. Old 3×3 rows only use bits 0–8 of cells.
export const WIDE_RAIN = 1 << 15;
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const copy = ({ x, y }: Point) => ({ x, y });
export type Plot = Point & { wet: boolean; eligible: boolean };
export type Body = Point & { radius: number; hp?: number; burnUntil?: number };
export type Cast = {
  id: number;
  spell: Spell;
  start: number;
  origin: Point;
  aim: Point;
  head: Point;
  release?: number;
  impact?: number;
  cells: Point[];
};
export class MagicEncounter {
  tick = 0;
  readonly stats = resolveStats(createBaseAttributes({ int: 6, wis: 12 }));
  private vitals = createFullVitalState(this.stats);
  get mana() {
    return this.vitals.manaCenti;
  }
  ready = { fire: 0, rain: 0, wisp: 0 };
  casts: Cast[] = [];
  message = 'Ready';
  private serial = 0;
  constructor(
    public caster: Caster,
    public plots: Plot[],
    public bodies: Body[],
  ) {}
  get light() {
    const cast = this.casts.find(
      (c) => c.spell === 'wisp' && c.impact !== undefined && this.tick < c.impact + 200,
    );
    if (!cast) return;
    return {
      x: this.caster.x - this.caster.facing * 14,
      y: this.caster.y - 25,
      radius: 54,
      until: cast.impact! + 200,
    };
  }
  get tip() {
    return copy(
      this.caster.tip ?? { x: this.caster.x + this.caster.facing * 10, y: this.caster.y - 16 },
    );
  }
  footprint(aim: Point) {
    return this.plots.filter(
      (p) => p.eligible && Math.abs(p.x - aim.x) < 24 && Math.abs(p.y - aim.y) < 24,
    );
  }
  private reason(spell: Spell, aim: Point) {
    const rule = spells[spell];
    if (this.ready[spell] > this.tick) return 'Cooling down';
    if (this.mana < rule.cost) return 'Low mana';
    if (spell !== 'wisp' && !(distance(this.caster, aim) <= rule.range)) return 'Out of range';
    if (spell === 'rain' && !this.footprint(aim).length) return 'Aim at soil';
  }
  preview(spell: Spell, target: Point) {
    const aim =
      spell === 'wisp'
        ? copy(this.caster)
        : spell === 'rain'
          ? { x: Math.floor(target.x / 16) * 16 + 8, y: Math.floor(target.y / 16) * 16 + 8 }
          : copy(target);
    const reason = this.casts.some((c) => c.release === undefined)
      ? 'Charging'
      : this.reason(spell, aim);
    return { aim, reason };
  }
  begin(spell: Spell, target: Point) {
    const { aim, reason } = this.preview(spell, target);
    if (reason) {
      this.message = reason;
      return false;
    }
    this.casts.push({
      id: ++this.serial,
      spell,
      start: this.tick,
      origin: this.tip,
      head: this.tip,
      aim,
      cells: [],
    });
    this.message = 'Charging ' + spells[spell].name;
    return true;
  }
  cancel() {
    if (!this.casts.some((c) => c.release === undefined)) return;
    this.casts = this.casts.filter((c) => c.release !== undefined);
    this.message = 'Charge cancelled';
  }
  step() {
    this.tick++;
    this.vitals = advanceVitals(this.vitals, this.stats, BigInt(this.tick));
    for (const b of this.bodies) {
      if (b.hp && b.burnUntil && b.burnUntil >= this.tick && (b.burnUntil - this.tick) % 10 === 0)
        b.hp = Math.max(0, b.hp - 3);
    }
    const active: Cast[] = [];
    for (const c of this.casts) {
      if (this.advanceCast(c)) {
        if (c.spell === 'wisp' && c.impact === this.tick) {
          const old = active.findIndex((a) => a.spell === 'wisp');
          if (old >= 0) active.splice(old, 1);
        }
        active.push(c);
      }
    }
    this.casts = active;
  }
  private advanceCast(c: Cast) {
    if (c.impact !== undefined) return this.tick - c.impact < (c.spell === 'wisp' ? 200 : 32);
    if (c.release === undefined) {
      c.origin = this.tip;
      c.head = this.tip;
      if (this.tick - c.start < 6) return true;
      const failure = this.reason(c.spell, c.aim);
      if (failure) {
        this.message = failure;
        return false;
      }
      this.vitals = { ...this.vitals, manaCenti: this.mana - spells[c.spell].cost };
      this.ready[c.spell] = this.tick + spells[c.spell].cooldown;
      c.release = this.tick;
      this.message = spells[c.spell].name + ' released';
      if (c.spell === 'wisp') {
        c.impact = this.tick;
      }
      return true;
    }
    // Sweep at most one pixel per sample so thin obstacles cannot be skipped.
    const d = distance(c.head, c.aim),
      steps = Math.ceil(Math.min(12, d));
    const from = copy(c.head);
    for (let i = 1; i <= Math.max(1, steps); i++) {
      const t = d ? Math.min(1, i / d) : 1;
      c.head = { x: from.x + (c.aim.x - from.x) * t, y: from.y + (c.aim.y - from.y) * t };
      const hit =
        c.spell === 'fire' && this.bodies.find((b) => b.hp !== 0 && distance(c.head, b) <= b.radius);
      if (hit) {
        if (hit.hp !== undefined) {
          hit.hp = Math.max(0, hit.hp - 24);
          hit.burnUntil = this.tick + 30;
        }
        c.impact = this.tick;
        this.message = hit.hp === undefined ? 'Blocked' : 'Hit · burning';
        break;
      }
      if (t === 1) {
        c.impact = this.tick;
        if (c.spell === 'rain') {
          const cells = this.footprint(c.aim);
          for (const p of cells) p.wet = true;
          c.cells = cells.map(copy);
          this.message = cells.length + ' cells watered';
        } else this.message = 'Miss';
        break;
      }
    }
    return true;
  }
}
