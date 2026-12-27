import { BLOW_POSES, type WeaponBlow, type BlowPose, type BlowShape } from '../blows.js';
import { ContentParseError } from './parse-contract.js';
import { TOWN_LOCK_KINDS, type TownLockKind } from './town-law-definition.js';

/** Weapon kinds as content (wiki: Systems/Weapon Kinds). An item names its kind with `combat.kind`. */
export type WeaponKindDefinitionId = `weapon_kind:${string}`;
/** What a drawn weapon does with a full draw once the skill is learned. */
export const SHOT_SPECIALS = ['triple', 'through', 'push', 'fan'] as const;
export type ShotSpecial = typeof SHOT_SPECIALS[number];
export interface SpecialBlow extends WeaponBlow { readonly name: string; readonly description: string }
export interface WeaponBlows {
  readonly light: WeaponBlow;
  /** So many ticks after the light blow is over, the next press is still the second one. */
  readonly follow: number;
  /** Straight after the light one. */
  readonly second: WeaponBlow;
  /** The key is held. */
  readonly heavy: WeaponBlow;
  /** On its own key, after the skill is learned. */
  readonly special: SpecialBlow;
}
export interface DrawSpecial {
  readonly shot: ShotSpecial; readonly name: string; readonly description: string;
  /** Of the Vigour of a plain shot. */
  readonly cost: number;
  /** More than one at once: how many, how far apart, and what the outer ones still do. */
  readonly volley?: { readonly count: number; readonly degrees: number; readonly outerDamage: number };
  /** Tenths of a tile that the hit throws back. */
  readonly push?: number;
}
export interface WeaponDraw {
  /** Milliseconds to a full draw. */
  readonly drawMs: number;
  readonly rangePixels: number;
  readonly special: DrawSpecial;
  /** Thrown by hand: there is no string, and the thing itself flies. */
  readonly thrown?: true;
}
export interface ShieldGuard {
  /** Of the usual Vigour while it is held up. */
  readonly drain: number;
  /** Of the usual damage that still comes through. */
  readonly through: number;
  /** Width of the side it covers. */
  readonly degrees: number;
  /** The blow with the shield, out of the guard. */
  readonly push: SpecialBlow & { readonly baseDamageCenti: number };
}
/** What it takes to break one sort of lock open with such a weapon, or with a tool made for it. */
export interface LockForce {
  /** The Strength one needs, with all that one wears. */
  readonly strength: number;
  /** One a second, or as fast as the tool goes. */
  readonly blows: number;
  /** How far each blow is heard, in tiles. */
  readonly noiseTiles: number;
}
export interface WeaponKindContentDefinition {
  readonly id: WeaponKindDefinitionId;
  readonly kind: 'weapon_kind';
  readonly schemaVersion: 1;
  readonly retired?: boolean;
  readonly replacement?: WeaponKindDefinitionId;
  readonly name: string;
  /** One line on what it is good and bad at. */
  readonly note: string;
  readonly hands: 1 | 2;
  readonly blows?: WeaponBlows;
  readonly draw?: WeaponDraw;
  readonly guard?: ShieldGuard;
  /** The locks it can break open. A sort that is not named here never gives, and without this none does. */
  readonly force?: { readonly [Lock in TownLockKind]?: LockForce };
}

type Source = Readonly<Record<string, unknown>>;
function fail(path: string, message: string): never { throw new ContentParseError('invalid_type', path, message); }
function record(value: unknown, path: string): Source { return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Source : fail(path, 'expected an object'); }
function stringValue(value: unknown, path: string): string { return typeof value === 'string' && value.length > 0 ? value : fail(path, 'expected a non-empty string'); }
function integer(value: unknown, path: string, minimum: number, maximum: number): number { return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum ? value : fail(path, `expected a whole number from ${minimum} to ${maximum}`); }
const optional = (source: Source, field: string, path: string, minimum: number, maximum: number): Record<string, number> => source[field] === undefined ? {} : { [field]: integer(source[field], `${path}.${field}`, minimum, maximum) };
function shape(value: unknown, path: string): BlowShape {
  const source = record(value, path), form = stringValue(source.form, `${path}.form`), reach = integer(source.reach, `${path}.reach`, 64, 2048);
  if (form === 'arc') return { form, reach, degrees: integer(source.degrees, `${path}.degrees`, 10, 360) };
  if (form === 'line') return { form, reach, width: integer(source.width, `${path}.width`, 32, 1024) };
  if (form === 'circle') return { form, reach };
  return fail(`${path}.form`, 'expected arc, line or circle');
}
export function parseBlow(value: unknown, path: string): WeaponBlow {
  const source = record(value, path), pose = stringValue(source.pose, `${path}.pose`);
  if (!(BLOW_POSES as readonly string[]).includes(pose)) fail(`${path}.pose`, `expected one of ${BLOW_POSES.join(', ')}`);
  const riposte = source.riposte === undefined ? undefined : record(source.riposte, `${path}.riposte`);
  const slow = source.slow === undefined ? undefined : record(source.slow, `${path}.slow`);
  return {
    pose: pose as BlowPose, ...(source.back === true ? { back: true } : {}), shape: shape(source.shape, `${path}.shape`),
    windup: integer(source.windup, `${path}.windup`, 1, 40), strike: integer(source.strike, `${path}.strike`, 1, 20), recovery: integer(source.recovery, `${path}.recovery`, 1, 40),
    damage: integer(source.damage, `${path}.damage`, 0, 400), cost: integer(source.cost, `${path}.cost`, 0, 400),
    ...optional(source, 'push', path, -60, 60), ...optional(source, 'stagger', path, 1, 80),
    ...(slow === undefined ? {} : { slow: { percent: integer(slow.percent, `${path}.slow.percent`, 1, 90), ticks: integer(slow.ticks, `${path}.slow.ticks`, 1, 400) } }),
    ...optional(source, 'leap', path, 1, 40), ...optional(source, 'strikes', path, 2, 8), ...optional(source, 'targets', path, 1, 32), ...optional(source, 'parry', path, 1, 40),
    ...(riposte === undefined ? {} : { riposte: { damage: integer(riposte.damage, `${path}.riposte.damage`, 100, 400), ticks: integer(riposte.ticks, `${path}.riposte.ticks`, 1, 200) } }),
  };
}
function special(value: unknown, path: string): SpecialBlow {
  const source = record(value, path); return { name: stringValue(source.name, `${path}.name`), description: stringValue(source.description, `${path}.description`), ...parseBlow(source, path) };
}
export function lockForces(value: unknown): NonNullable<WeaponKindContentDefinition['force']> {
  const source = record(value, '$.force');
  return Object.fromEntries(Object.entries(source).map(([lock, entry]) => {
    const path = `$.force.${lock}`, one = record(entry, path);
    if (!(TOWN_LOCK_KINDS as readonly string[]).includes(lock)) fail(path, `expected ${TOWN_LOCK_KINDS.join(', ')}`);
    return [lock, { strength: integer(one.strength, `${path}.strength`, 1, 100), blows: integer(one.blows, `${path}.blows`, 1, 30), noiseTiles: integer(one.noiseTiles, `${path}.noiseTiles`, 1, 32) }];
  }));
}
export function parseWeaponKindFields(source: Source): Omit<WeaponKindContentDefinition, 'id' | 'kind' | 'schemaVersion' | 'retired' | 'replacement'> {
  const blows = source.blows === undefined ? undefined : record(source.blows, '$.blows'), draw = source.draw === undefined ? undefined : record(source.draw, '$.draw'), guard = source.guard === undefined ? undefined : record(source.guard, '$.guard');
  if ([blows, draw, guard].filter(part => part !== undefined).length !== 1) fail('$', 'a weapon kind has blows, a draw or a guard');
  const shot = draw === undefined ? undefined : record(draw.special, '$.draw.special'), push = guard === undefined ? undefined : record(guard.push, '$.guard.push');
  const volley = shot?.volley === undefined ? undefined : record(shot.volley, '$.draw.special.volley');
  if (shot !== undefined && !(SHOT_SPECIALS as readonly unknown[]).includes(shot.shot)) fail('$.draw.special.shot', `expected one of ${SHOT_SPECIALS.join(', ')}`);
  return {
    name: stringValue(source.name, '$.name'), note: stringValue(source.note, '$.note'), hands: integer(source.hands, '$.hands', 1, 2) as 1 | 2,
    ...(blows === undefined ? {} : { blows: { follow: integer(blows.follow, '$.blows.follow', 0, 40), light: parseBlow(blows.light, '$.blows.light'), second: parseBlow(blows.second, '$.blows.second'), heavy: parseBlow(blows.heavy, '$.blows.heavy'), special: special(blows.special, '$.blows.special') } }),
    ...(draw === undefined || shot === undefined ? {} : { draw: { drawMs: integer(draw.drawMs, '$.draw.drawMs', 150, 4000), rangePixels: integer(draw.rangePixels, '$.draw.rangePixels', 48, 400), ...(draw.thrown === true ? { thrown: true as const } : {}),
      special: { shot: shot.shot as ShotSpecial, name: stringValue(shot.name, '$.draw.special.name'), description: stringValue(shot.description, '$.draw.special.description'), cost: integer(shot.cost, '$.draw.special.cost', 50, 400),
        ...(volley === undefined ? {} : { volley: { count: integer(volley.count, '$.draw.special.volley.count', 2, 5), degrees: integer(volley.degrees, '$.draw.special.volley.degrees', 1, 45), outerDamage: integer(volley.outerDamage, '$.draw.special.volley.outerDamage', 1, 100) } }), ...optional(shot, 'push', '$.draw.special', 1, 60) } } }),
    ...(guard === undefined || push === undefined ? {} : { guard: { drain: integer(guard.drain, '$.guard.drain', 10, 300), through: integer(guard.through, '$.guard.through', 0, 200), degrees: integer(guard.degrees, '$.guard.degrees', 30, 360),
      push: { ...special(push, '$.guard.push'), baseDamageCenti: integer(push.baseDamageCenti, '$.guard.push.baseDamageCenti', 1, 100_000) } } }),
    ...(source.force === undefined ? {} : { force: lockForces(source.force) }),
  };
}
interface ItemLike { readonly id: string; readonly retired?: boolean; readonly tags: readonly string[]; readonly combat?: { readonly attackKind: 'melee' | 'ranged'; readonly kind?: string }; readonly shield?: { readonly kind: string } }
/** An item and its kind must fit: blows for the hand, a draw for a bow, a guard for a shield. */
export function weaponKindIssues(kinds: readonly WeaponKindContentDefinition[], items: readonly ItemLike[]): readonly { readonly id: string; readonly path: string; readonly message: string }[] {
  const byId = new Map(kinds.filter(kind => kind.retired !== true).map(kind => [kind.id as string, kind])), issues: { id: string; path: string; message: string }[] = [];
  for (const item of items) {
    if (item.retired === true) continue;
    const named = item.combat?.kind, guard = item.shield?.kind;
    if (named !== undefined) {
      const kind = byId.get(named);
      if (kind === undefined) issues.push({ id: item.id, path: '$.combat.kind', message: `unknown weapon kind ${named}` });
      else if (item.combat!.attackKind === 'melee' ? kind.blows === undefined : kind.draw === undefined) issues.push({ id: item.id, path: '$.combat.kind', message: `${named} does not fit a ${item.combat!.attackKind} weapon` });
    }
    if (guard !== undefined && byId.get(guard)?.guard === undefined) issues.push({ id: item.id, path: '$.shield.kind', message: `${guard} is not a shield kind` });
  }
  return issues;
}
