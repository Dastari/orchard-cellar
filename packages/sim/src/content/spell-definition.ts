import type { ItemDefinitionId, ItemQuantity } from './definitions.js';
import { ContentParseError } from './parse-contract.js';

/**
 * Spells as content (wiki: Systems/Spells). One `spell` row says what a spell costs, whom it may be aimed at, how long
 * it takes, what its numbers are, how training changes them and how it looks and sounds. The server runs every spell
 * through one path and knows only the kinds below; the client looks up the row and the named effect. A new spell of a
 * kind that exists needs a row and an effect, no code.
 */
export type SpellDefinitionId = `spell:${string}`;

/** What a spell does. Each kind has one behaviour on the server (`packages/world/src/spell-kinds.ts`) and says which
 * numbers its rows must give. */
export const SPELL_KINDS = {
  /** Flies to one enemy, strikes it and may burn on. */
  bolt: ['damageCenti', 'speed'],
  /** Waters dry crops in a square. */
  rain: ['radiusTiles', 'speed'],
  /** A light that follows the caster. A new one takes the place of the old. */
  light: ['durationTicks'],
  /** Lights a placed fire and feeds it. */
  kindle: ['fuelTicks'],
  /** Gives Health back to a player, a part each second. */
  mend: ['healCenti', 'durationTicks'],
  /** Strikes an enemy at once and jumps on to the next one. */
  arc: ['damageCenti', 'jumpCenti', 'targets', 'radiusTiles'],
  /** Lets crops on wet soil grow one stage. */
  growth: ['targets', 'radiusTiles'],
  /** Strikes everyone in a ring at once. */
  burst: ['damageCenti', 'targets', 'reachPixels'],
  /** Keeps enemies in a ring where they stand. */
  trap: ['holdTicks', 'durationTicks', 'reachPixels', 'dexterity', 'constitution'],
  snare: ['holdTicks', 'targets', 'reachPixels'],
  /** Takes the next blows on a player. */
  ward: ['healCenti', 'durationTicks'],
  /** Stands in a line across the way and burns who is in it. */
  wall: ['damageCenti', 'durationTicks', 'strikeEveryTicks', 'strikesPerTarget', 'targets'],
  /** Strikes one place after another inside a ring; each is announced before it falls. */
  storm: ['damageCenti', 'targets', 'strikesPerTarget', 'strikeEveryTicks', 'warnTicks', 'reachPixels'],
  /** Fills storm jars. */
  charge: ['jars', 'jarTicks'],
  /** Lets every crop of a field give one more, once a season, or once a night where a day is longer than 46 minutes. */
  moon: ['radiusTiles', 'durationTicks'],
  /** Freezes a path over still fresh water, for whoever walks. */
  ice: ['targets', 'durationTicks'],
  /** Moves the caster a few tiles at once, as far as the range goes. */
  blink: [],
  /** Takes the caster home to their own hearth. */
  home: [],
  /** A door of light to the lodestone chosen in a window. */
  portal: [],
  /** Puts the place the caster stands on into a memory stone chosen in a window. */
  mark: [],
  /** Takes the caster to the place in a memory stone. */
  recall: [],
  /** Hangs a light over one place, for everybody. A new one takes the place of the old. */
  lantern: ['durationTicks'],
  /** Lifts an enemy off its feet, and lets loose goods that lie there float to the caster. */
  lift: ['holdTicks', 'targets', 'radiusTiles', 'goods'],
  /** Everybody near the caster gets the effect that has the name of the spell (`effect:<spell>`). */
  boon: ['targets', 'radiusTiles'],
  /** Creatures in a ring forget their quarrel until somebody hurts them. The undead do not listen. */
  calm: ['holdTicks', 'targets', 'reachPixels'],
  taunt: ['durationTicks'],
  /** Mist over a place: nobody sees who stands in it. */
  veil: ['reachPixels', 'durationTicks'],
  /** Every blow on a player does less for a while. */
  guard: ['guardPercent', 'durationTicks'],
  /** Sends the next shots back to whoever shot them. */
  mirror: ['targets', 'durationTicks'],
  /** Gives Health at once, and again to the next one near who needs it. */
  relay: ['healCenti', 'jumpCenti', 'targets', 'radiusTiles'],
  /** A dome over a place that no shot from outside goes through. */
  dome: ['reachPixels', 'durationTicks'],
  /** A spirit that stays with the caster, bites enemies and brings loose goods. */
  servant: ['damageCenti', 'strikeEveryTicks', 'durationTicks', 'radiusTiles'],
} as const satisfies Readonly<Record<string, readonly SpellNumber[]>>;
export type SpellKind = keyof typeof SPELL_KINDS;

/** Every number a row may give. Damage, Health and Mana are in hundredths, times in ticks of 1/20 second. */
export const SPELL_NUMBERS = [
  /** Minimum attributes to set a trap. */ 'dexterity', 'constitution',
  /** On the one hit, plus this much for each point of Intelligence. */ 'damageCenti', 'damagePerIntCenti',
  /** After the hit: this much, this often. */ 'burnCenti', 'burns', 'burnEveryTicks',
  /** To each enemy the bolt jumps to. */ 'jumpCenti',
  /** Health given back, or damage a ward takes. */ 'healCenti',
  /** How long an enemy is held. */ 'holdTicks',
  /** How long an enemy is slowed, and by how much. */ 'slowTicks', 'slowPercent',
  /** How long a fire burns on this. A Plank gives 3000, a Wood 6000. */ 'fuelTicks',
  /** At most this many enemies, friends or crops (for a storm: this many strikes, for a path: this many tiles), and how often one of them may be struck. */ 'targets', 'strikesPerTarget',
  /** 1: fruit trees too. */ 'fruitTrees',
  /** Time between two blows, of a servant or of a standing spell. */ 'strikeEveryTicks',
  /** From the sign of a strike to the strike. */ 'warnTicks',
  /** How far an enemy is pushed, and how long a wet one lies on the ground. */ 'pushTiles', 'fallTicks',
  /** 1: hurts only the undead. */ 'undeadOnly',
  /** 1: shakes ripe fruit from the trees in the ring. */ 'shakesFruit',
  /** 1: lights torches and fires in the ring. */ 'lightsFires',
  /** At most this many storm jars, and how long a machine runs on each. */ 'jars', 'jarTicks',
  /** World pixels a tick. */ 'speed',
  /** Tiles round the middle one; for an arc, how far it jumps. */ 'radiusTiles',
  /** World pixels round the middle, for a ring. */ 'reachPixels',
  /** How long it stays. */ 'durationTicks',
  /** The part of each blow that a guard keeps off. */ 'guardPercent',
  /** At most this many piles of loose goods. */ 'goods',
  /** 1: who is struck falls, wet or dry. */ 'fells',
  /** 1: takes the water off everybody, friend and enemy. */ 'dries',
] as const;
export type SpellNumber = typeof SPELL_NUMBERS[number];
/** What training may change besides the numbers of the row. */
export const TRAINED_SPELL_FIELDS = ['manaCenti', 'refundCenti', 'castTicks', 'cooldownTicks', 'recoveryTicks', 'range'] as const;
export type TrainedSpellNumber = SpellNumber | typeof TRAINED_SPELL_FIELDS[number];

/** Whom or what a spell is aimed at. The server checks it when the cast begins and again when it is let go. */
export const SPELL_TARGETS = [
  /** The caster. Cast at once. */ 'self',
  /** Straight ahead, as far as the range goes. */ 'direction',
  /** A living enemy the caster may harm. */ 'enemy',
  /** A player in reach, or the caster when nobody is chosen. */ 'friend',
  /** The middle of a tile. */ 'tile',
  /** An enemy that fell a short while ago. */ 'fallen',
  /** A placed object of one of the kinds in `objects`: a campfire, a lodestone. */ 'object',
  /** Something picked in a window. The kind of the spell reads it from the cast's `subject`. */ 'chosen',
] as const;
export type SpellTargetKind = typeof SPELL_TARGETS[number];

export interface SpellTarget {
  readonly kind: SpellTargetKind;
  /** World pixels; 16 are a tile. Only `self` and `chosen` do without. */
  readonly range?: number;
  /** Ends the line "Firebolt: click ...". Only `self` and `chosen` do without. */
  readonly prompt?: string;
  /** Kinds of placed objects, for `object`. */
  readonly objects?: readonly string[];
}

/** One skill's part in a spell. */
export interface SpellTraining {
  readonly capability: `magic_${string}`;
  /** Counts at most this many ranks. */
  readonly ranks: number;
  /** Counts only the ranks above this one: 1 for the skill that teaches the spell, whose first rank is the spell. */
  readonly above?: number;
  /** Adds once, from this rank on, instead of for each rank. */
  readonly from?: number;
  readonly adds?: Readonly<Partial<Record<TrainedSpellNumber, number>>>;
  /** The same in hundredths of the number, after all that is added. */
  readonly percent?: Readonly<Partial<Record<TrainedSpellNumber, number>>>;
}

/** The rule of the spell budget it must keep (`spell-budget.ts`). */
export const SPELL_BUDGETS = ['single', 'area', 'heal', 'hold', 'guard', 'servant', 'move', 'help'] as const;
export type SpellBudgetRule = typeof SPELL_BUDGETS[number];
export const SPELL_SOUND_PHASES = ['charge', 'cancel', 'release', 'impact', 'end'] as const;
export type SpellSoundPhase = typeof SPELL_SOUND_PHASES[number];

export interface SpellIngredient { readonly item: ItemDefinitionId; readonly casts: number }
export interface SpellContentDefinition {
  readonly id: SpellDefinitionId;
  readonly kind: 'spell';
  readonly schemaVersion: 1;
  readonly retired?: boolean;
  readonly replacement?: SpellDefinitionId;
  readonly name: string;
  /** School of the Magic track: fire, storm, rain, light, ways or dark. */
  readonly road: string;
  /** Place among the learned spells. */
  readonly order: number;
  /** The skill whose icon stands for the spell. */
  readonly icon: string;
  readonly spellKind: SpellKind;
  readonly target: SpellTarget;
  readonly price: {
    readonly manaCenti: number;
    /** Paid whole for each cast. */
    readonly items?: readonly ItemQuantity[];
    /** One of these is opened when the spell goes off and lasts for this many casts. */
    readonly ingredient?: SpellIngredient;
  };
  /** From the start to the release. 0 casts at once. */
  readonly castTicks: number;
  readonly cooldownTicks: number;
  /** Until the caster may act again after the release. */
  readonly recoveryTicks: number;
  readonly numbers: Readonly<Partial<Record<SpellNumber, number>>>;
  readonly training: readonly SpellTraining[];
  /** Works only where rain could fall. */
  readonly openSky?: boolean;
  /** Can hurt someone or break something: refused in protected places such as Willowharbour. */
  readonly harms?: boolean;
  /** Magic experience, once a day for each target (for a spell without one: once a day). */
  readonly practice: number;
  readonly budget: SpellBudgetRule;
  /** A key of `SPELL_EFFECTS` in the engine. */
  readonly effect: string;
  /** Names of sounds, played once when the phase begins. */
  readonly sounds?: Readonly<Partial<Record<SpellSoundPhase, string>>>;
  /** Reading the primer teaches it for good; the skill teaches it for as long as the player has a rank in it. */
  readonly learn: {
    readonly primer?: ItemDefinitionId; readonly skill?: string;
    /** Nobody can read the primer below this Magic level: that of the skill the spell belongs to. */ readonly level?: number;
  };
  /** Reading this casts it once, for anyone, without a staff or wand and without training. */
  readonly scroll?: ItemDefinitionId;
}

function fail(path: string, message: string): never {
  throw new ContentParseError('invalid_type', path, message);
}
function record(value: unknown, path: string, keys: readonly string[]): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return fail(path, 'expected object');
  const unknown = Object.keys(value).find((key) => !keys.includes(key));
  if (unknown !== undefined) return fail(`${path}.${unknown}`, 'unknown field');
  return value as Record<string, unknown>;
}
function list<T>(value: unknown, path: string, parse: (entry: unknown, path: string) => T): readonly T[] {
  if (!Array.isArray(value)) return fail(path, 'expected array');
  return value.map((entry, index) => parse(entry, `${path}[${index}]`));
}
function text(value: unknown, path: string): string {
  return typeof value === 'string' && value.length > 0 ? value : fail(path, 'expected non-empty string');
}
function word(value: unknown, path: string): string {
  const parsed = text(value, path);
  return /^[a-z0-9]+(?:_[a-z0-9]+)*$/u.test(parsed) ? parsed : fail(path, 'expected lower_case words');
}
function integer(value: unknown, path: string, minimum: number, maximum = 10_000_000): number {
  return Number.isSafeInteger(value) && (value as number) >= minimum && (value as number) <= maximum
    ? value as number : fail(path, `expected integer from ${minimum} to ${maximum}`);
}
function choice<T extends string>(value: unknown, path: string, choices: readonly T[]): T {
  return choices.includes(value as T) ? value as T : fail(path, `expected one of ${choices.join(', ')}`);
}
function flag(value: unknown, path: string): boolean {
  return typeof value === 'boolean' ? value : fail(path, 'expected boolean');
}
function item(value: unknown, path: string): ItemDefinitionId {
  const id = text(value, path);
  if (!id.startsWith('item:')) return fail(path, 'expected item id');
  word(id.slice('item:'.length), path);
  return id as ItemDefinitionId;
}
/** Adds a field only when the source has it, so that a row keeps exactly the fields it was written with. */
function optional<K extends string, T>(source: Record<string, unknown>, key: K, path: string,
  parse: (value: unknown, path: string) => T): { readonly [P in K]?: T } {
  return source[key] === undefined ? {} : { [key]: parse(source[key], `${path}.${key}`) } as { [P in K]: T };
}
function numbers<K extends string>(value: unknown, path: string, keys: readonly K[], minimum: number): Readonly<Partial<Record<K, number>>> {
  const source = record(value, path, keys);
  return Object.fromEntries(Object.entries(source).map(([key, entry]) => [key, integer(entry, `${path}.${key}`, minimum)])) as Partial<Record<K, number>>;
}

function parseTarget(value: unknown): SpellTarget {
  const path = '$.target', source = record(value, path, ['kind', 'range', 'prompt', 'objects']);
  const target: SpellTarget = {
    kind: choice(source.kind, `${path}.kind`, SPELL_TARGETS),
    ...optional(source, 'range', path, (v, p) => integer(v, p, 1, 1_024)),
    ...optional(source, 'prompt', path, text),
    ...optional(source, 'objects', path, (v, p) => list(v, p, word)),
  };
  const aimed = target.kind !== 'self' && target.kind !== 'chosen';
  if (aimed !== (target.range !== undefined)) return fail(`${path}.range`, aimed ? `${target.kind} needs a range` : `${target.kind} has no range`);
  if (aimed !== (target.prompt !== undefined)) return fail(`${path}.prompt`, aimed ? `${target.kind} needs a prompt` : `${target.kind} has no prompt`);
  if ((target.kind === 'object') !== ((target.objects?.length ?? 0) > 0)) return fail(`${path}.objects`, 'object targets, and only they, name their objects');
  return target;
}

/** Reads one row. `parseContentDefinition` checked id, kind and version before. */
export function parseSpellFields(source: Record<string, unknown>): Omit<SpellContentDefinition,
  'id' | 'kind' | 'schemaVersion' | 'retired' | 'replacement'> {
  record(source, '$', ['id', 'kind', 'schemaVersion', 'retired', 'replacement', 'name', 'road', 'order', 'icon', 'spellKind',
    'target', 'price', 'castTicks', 'cooldownTicks', 'recoveryTicks', 'numbers', 'training', 'openSky', 'harms', 'practice',
    'budget', 'effect', 'sounds', 'learn', 'scroll']);
  const spellKind = choice(source.spellKind, '$.spellKind', Object.keys(SPELL_KINDS) as SpellKind[]);
  const price = record(source.price, '$.price', ['manaCenti', 'items', 'ingredient']), learn = record(source.learn, '$.learn', ['primer', 'skill', 'level']);
  if (learn.level !== undefined && learn.primer === undefined) return fail('$.learn.level', 'only a primer asks for a level');
  const own = numbers(source.numbers, '$.numbers', SPELL_NUMBERS, 0);
  const missing = SPELL_KINDS[spellKind].find((name) => own[name] === undefined);
  if (missing !== undefined) return fail(`$.numbers.${missing}`, `a ${spellKind} needs it`);
  const training = list(source.training, '$.training', (entry, path): SpellTraining => {
    const row = record(entry, path, ['capability', 'ranks', 'above', 'from', 'adds', 'percent']);
    const capability = word(row.capability, `${path}.capability`);
    if (!capability.startsWith('magic_')) return fail(`${path}.capability`, 'expected a magic_ capability');
    const changes = (value: unknown, at: string) => numbers(value, at, [...SPELL_NUMBERS, ...TRAINED_SPELL_FIELDS], -10_000_000);
    const change = { ...optional(row, 'adds', path, changes), ...optional(row, 'percent', path, changes) };
    if (Object.values(change).every((entry) => Object.keys(entry).length === 0)) return fail(`${path}.adds`, 'adds nothing');
    return {
      capability: capability as `magic_${string}`, ranks: integer(row.ranks, `${path}.ranks`, 1, 20),
      ...optional(row, 'above', path, (v, p) => integer(v, p, 1, 19)), ...optional(row, 'from', path, (v, p) => integer(v, p, 1, 20)), ...change,
    };
  });
  return {
    name: text(source.name, '$.name'), road: word(source.road, '$.road'), order: integer(source.order, '$.order', 0),
    icon: word(source.icon, '$.icon'), spellKind, target: parseTarget(source.target),
    price: {
      manaCenti: integer(price.manaCenti, '$.price.manaCenti', 0),
      ...optional(price, 'items', '$.price', (v, p) => list(v, p, (entry, path) => {
        const quantity = record(entry, path, ['item', 'count']);
        return { item: item(quantity.item, `${path}.item`), count: integer(quantity.count, `${path}.count`, 1, 1_000) };
      })),
      ...optional(price, 'ingredient', '$.price', (v, path) => {
        const ingredient = record(v, path, ['item', 'casts']);
        return { item: item(ingredient.item, `${path}.item`), casts: integer(ingredient.casts, `${path}.casts`, 1, 1_000) };
      }),
    },
    castTicks: integer(source.castTicks, '$.castTicks', 0, 1_200), cooldownTicks: integer(source.cooldownTicks, '$.cooldownTicks', 0),
    recoveryTicks: integer(source.recoveryTicks, '$.recoveryTicks', 0, 1_200), numbers: own, training,
    ...optional(source, 'openSky', '$', flag), ...optional(source, 'harms', '$', flag),
    practice: integer(source.practice, '$.practice', 0, 10_000), budget: choice(source.budget, '$.budget', SPELL_BUDGETS),
    effect: word(source.effect, '$.effect'),
    ...optional(source, 'sounds', '$', (v, path) => {
      const sounds = record(v, path, SPELL_SOUND_PHASES);
      return Object.fromEntries(Object.entries(sounds).map(([phase, name]) => [phase, word(name, `${path}.${phase}`)]));
    }),
    learn: { ...optional(learn, 'primer', '$.learn', item), ...optional(learn, 'skill', '$.learn', word), ...optional(learn, 'level', '$.learn', (v, p) => integer(v, p, 1, 50)) },
    ...optional(source, 'scroll', '$', item),
  };
}

export interface SpellDefinitionIssue { readonly id: SpellDefinitionId; readonly path: string; readonly message: string }

/** What one row alone cannot tell: skills that exist, places in the bar and items that do one thing. */
export function spellDefinitionIssues(
  spells: readonly SpellContentDefinition[],
  nodes: readonly { readonly id: string; readonly maxRank: number; readonly capabilities?: readonly string[] | undefined }[],
  trailSpells: ReadonlySet<SpellDefinitionId> = new Set(),
): readonly SpellDefinitionIssue[] {
  const issues: SpellDefinitionIssue[] = [], active = spells.filter((spell) => spell.retired !== true);
  const add = (spell: SpellContentDefinition, path: string, message: string) => { issues.push({ id: spell.id, path, message }); };
  const byId = new Map(nodes.map((node) => [node.id, node])), capabilities = new Set(nodes.flatMap((node) => node.capabilities ?? []));
  const orders = new Map<number, string>(), scrolls = new Map<string, string>();
  const primers = new Set(active.flatMap((spell) => spell.learn.primer ?? []));
  for (const spell of active) {
    // The emblem of a skill, or one of its own when it shares the skill that teaches it with another spell.
    if (!byId.has(spell.icon) && spell.icon !== `magic_${spell.road}_${spell.id.slice('spell:'.length)}`) add(spell, 'icon', `no skill ${spell.icon}`);
    if (spell.learn.skill !== undefined && !byId.has(spell.learn.skill)) add(spell, 'learn.skill', `no skill ${spell.learn.skill}`);
    if (spell.learn.skill === undefined && spell.learn.primer === undefined && spell.scroll === undefined && !trailSpells.has(spell.id)) {
      add(spell, 'learn', 'nobody can learn or read it');
    }
    spell.training.forEach(({ capability }, index) => {
      if (!capabilities.has(capability)) add(spell, `training[${index}].capability`, `no skill gives ${capability}`);
    });
    const taken = orders.get(spell.order);
    if (taken !== undefined) add(spell, 'order', `${taken} has the same place`); else orders.set(spell.order, spell.id);
    if (spell.scroll === undefined) continue;
    const other = scrolls.get(spell.scroll);
    if (other !== undefined) add(spell, 'scroll', `${other} is read from the same item`); else scrolls.set(spell.scroll, spell.id);
    if (primers.has(spell.scroll)) add(spell, 'scroll', 'the item is a primer');
  }
  return issues;
}
