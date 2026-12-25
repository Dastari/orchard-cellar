import { table, t } from 'spacetimedb/server';
import {
  blowContains, LONGEST_WINDUP_TICKS, nextLightMove, shieldGuard, weaponBlows, WINDUP_TOLERANCE_TICKS,
  type ContentRegistry, type SeenMove, type WeaponBlow,
} from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';
import { npcSubject, setSpellState } from './spell-state.js';

/**
 * The blow somebody is in (wiki: Systems/Weapon Kinds). The hand begins a wind-up and says when it lets go; the world
 * alone knows how long it was, what it cost and whom it hits. Private: everybody else sees the action of the player.
 */
export const player_blow = table({ name: 'player_blow' }, {
  identity: t.identity().primaryKey(),
  itemKind: t.string(),
  /** `light`, `second`, `heavy`, `special`, `push`. */
  move: t.string(),
  startedTick: t.u64(),
  /** When it fell. 0 while it is wound up. */
  struckTick: t.u64().default(0n),
  /** How often it has hit already; a flurry hits more than once. */
  strikes: t.u8().default(0),
  /** From here on the next blow can begin. */
  readyTick: t.u64().default(0n),
  /** A hit from the front is turned aside until here. */
  parryUntilTick: t.u64().default(0n),
  /** The next blow until here lands harder, after a hit was turned aside. */
  riposteUntilTick: t.u64().default(0n),
  ripostePercent: t.u16().default(100),
});
export type PlayerBlow = NonNullable<ReturnType<Context['db']['player_blow']['identity']['find']>>;
type Db = Pick<Context['db'], 'player_blow'>;
type Who = Context['sender'];

export const isSeenMove = (value: string): value is SeenMove => ['light', 'second', 'heavy', 'special', 'push'].includes(value);
/** The blow of a move with this weapon; the push is that of the shield. */
export function blowOfMove(registry: ContentRegistry, move: string, itemKind: string, shieldKind: string): WeaponBlow | null {
  if (!isSeenMove(move)) return null;
  return move === 'push' ? shieldGuard(registry, shieldKind)?.push ?? null : weaponBlows(registry, itemKind)?.[move] ?? null;
}
function put(db: Db, row: PlayerBlow): PlayerBlow { return db.player_blow.identity.find(row.identity) ? db.player_blow.identity.update(row) : db.player_blow.insert(row); }
const winding = (row: PlayerBlow | null): row is PlayerBlow => row !== null && row.move !== '' && row.struckTick === 0n;

/** Begins a wind-up, or lets the one that is waiting grow into the heavy blow. A text says why not. */
export function beginBlow(db: Db, who: Who, registry: ContentRegistry, asked: string, itemKind: string, shieldKind: string, tick: bigint): { readonly row: PlayerBlow; readonly blow: WeaponBlow } | string {
  const known = db.player_blow.identity.find(who);
  if (winding(known) && known.itemKind === itemKind && tick <= known.startedTick + BigInt(LONGEST_WINDUP_TICKS)) {
    const heavy = asked === 'heavy' && (known.move === 'light' || known.move === 'second') ? blowOfMove(registry, 'heavy', itemKind, shieldKind) : null;
    if (heavy === null) return 'blow_already_begun';
    return { row: put(db, { ...known, move: 'heavy' }), blow: heavy };
  }
  if (known !== null && tick + BigInt(WINDUP_TOLERANCE_TICKS) < known.readyTick) return 'combat_recovery';
  const move = asked === 'light' ? nextLightMove(known, tick, weaponBlows(registry, itemKind)?.follow ?? 0) : asked, blow = blowOfMove(registry, move, itemKind, shieldKind);
  if (blow === null) return 'blow_not_known';
  return { blow, row: put(db, { identity: who, itemKind, move, startedTick: tick, struckTick: 0n, strikes: 0, readyTick: tick, parryUntilTick: 0n,
    riposteUntilTick: known?.riposteUntilTick ?? 0n, ripostePercent: known?.ripostePercent ?? 100 }) };
}
/** The blow that may fall now. Who lets go of a heavy one too early strikes the light one. */
export function readyBlow(db: Db, who: Who, registry: ContentRegistry, itemKind: string, shieldKind: string, tick: bigint): { readonly row: PlayerBlow; readonly blow: WeaponBlow; readonly first: boolean } | string {
  const row = db.player_blow.identity.find(who); if (row === null || row.move === '' || row.itemKind !== itemKind) return 'blow_not_begun';
  if (row.struckTick === 0n) {
    const held = Number(tick - row.startedTick) + WINDUP_TOLERANCE_TICKS, asked = blowOfMove(registry, row.move, itemKind, shieldKind);
    if (asked !== null && held >= asked.windup) return { row, blow: asked, first: true };
    const light = row.move === 'heavy' ? blowOfMove(registry, 'light', itemKind, shieldKind) : null;
    return light !== null && held >= light.windup ? { row: { ...row, move: 'light' }, blow: light, first: true } : 'blow_not_ready';
  }
  const blow = blowOfMove(registry, row.move, itemKind, shieldKind);
  if (blow === null || row.strikes >= (blow.strikes ?? 1)) return 'blow_not_begun';
  return Number(tick - row.struckTick) + WINDUP_TOLERANCE_TICKS >= row.strikes * blow.strike ? { row, blow, first: false } : 'blow_not_ready';
}
/** Whether the opening after a parry still counts, in percent of the damage. */
export function ripostePercent(row: PlayerBlow, blow: WeaponBlow, tick: bigint): number { return blow.parry === undefined && tick <= row.riposteUntilTick ? row.ripostePercent : 100; }
/** Notes that the blow fell. `recovery`: ticks until the arm is free again, after the skills of the player. */
export function noteStrike(db: Db, row: PlayerBlow, blow: WeaponBlow, recovery: number, tick: bigint): void {
  const struckTick = row.struckTick === 0n ? tick : row.struckTick;
  put(db, { ...row, struckTick, strikes: row.strikes + 1, readyTick: struckTick + BigInt(blow.strike * (blow.strikes ?? 1) + recovery),
    parryUntilTick: blow.parry === undefined ? 0n : tick + BigInt(blow.parry), ...(blow.parry === undefined ? { riposteUntilTick: 0n, ripostePercent: 100 } : {}) });
}
/** Ends a wind-up that comes to nothing: the thing is put away, a dodge comes between, the player lets it be. Costs nothing. */
export function dropBlow(db: Db, who: Who): boolean {
  const row = db.player_blow.identity.find(who); if (!winding(row)) return false;
  put(db, { ...row, move: '', readyTick: row.startedTick }); return true;
}
/** A hit from the front that meets a held blade does nothing, and leaves an opening. Answers how long the striker reels, or null. */
export function turnAside(db: Db, registry: ContentRegistry, who: Who, facing: { readonly x: number; readonly y: number }, at: { readonly x: number; readonly y: number }, source: { readonly x: number; readonly y: number }, tick: bigint): number | null {
  const row = db.player_blow.identity.find(who); if (row === null || row.parryUntilTick < tick || row.struckTick === 0n) return null;
  const blow = blowOfMove(registry, row.move, row.itemKind, ''); if (blow?.parry === undefined) return null;
  const degrees = blow.shape.form === 'arc' ? blow.shape.degrees : 360, away = Math.hypot(source.x - at.x, source.y - at.y);
  if (!blowContains(at, facing, source, { form: 'arc', reach: Math.max(1, Math.ceil(away)), degrees })) return null;
  if (blow.riposte !== undefined) put(db, { ...row, riposteUntilTick: tick + BigInt(blow.riposte.ticks), ripostePercent: blow.riposte.damage });
  return blow.stagger ?? 0;
}
/** What a blow leaves on an enemy, beside the hurt. Spells and blows share these states, so every viewer sees them alike.
 * `resist`, in thousandths, is that of the enemy: whoever cannot be rooted easily does not reel long either. */
export function markEnemy(db: Pick<Context['db'], 'spell_state'>, npc: { readonly id: bigint; readonly spaceId: number }, owner: Who, blow: Pick<WeaponBlow, 'stagger' | 'slow'>, tick: bigint, resist: { readonly rooted?: number; readonly slowed?: number } = {}): void {
  const state = { subject: npcSubject(npc.id), spaceId: npc.spaceId, since: tick, owner }, left = (ticks: number, shrugged = 0): number => Math.round(ticks * (1000 - shrugged) / 1000);
  const reels = left(blow.stagger ?? 0, resist.rooted), slow = left(blow.slow?.ticks ?? 0, resist.slowed);
  if (reels > 0) setSpellState(db, { ...state, kind: 'staggered', amount: 0, until: tick + BigInt(reels) });
  if (blow.slow !== undefined && slow > 0) setSpellState(db, { ...state, kind: 'slowed', amount: blow.slow.percent, until: tick + BigInt(slow) });
}
