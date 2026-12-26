import type { WorldReducerContext as Context } from './index.js';
import { npcSubject, playerSubject, rouse, setSpellState, spellState } from './spell-state.js';

/** What spells keep off a player: shots that a dome stops, shots that a mirror sends back, and eyes that mist blinds. */
type Db = Pick<Context['db'], 'spell_state'>;
type Point = { readonly x: number; readonly y: number };
interface Shooter { readonly id: bigint; readonly spaceId: number }

/** A place with a round border, as `dome:<space>:<x>:<y>`; its `amount` is the reach in fixed units. */
export const placeSubject = (kind: 'dome' | 'mist', spaceId: number, at: Point): string => `${kind}:${spaceId}:${Math.round(at.x)}:${Math.round(at.y)}`;
export const placeOf = (subject: string): Point => { const [, , x, y] = subject.split(':').map(Number); return { x: x!, y: y! }; };
const inside = (db: Db, kind: 'shelled' | 'veiled', spaceId: number, at: Point, tick: bigint, also: (middle: Point, reach: number) => boolean = () => true): boolean => {
  for (const row of db.spell_state.by_space.filter(spaceId)) {
    if (row.kind !== kind || row.until <= tick) continue;
    const middle = placeOf(row.subject);
    // The ground is seen from above at a slant, and so is every ring on it.
    if (Math.hypot(at.x - middle.x, (at.y - middle.y) * 1.5) <= row.amount && also(middle, row.amount)) return true;
  }
  return false;
};
type Person = Point & { readonly identity: Context['sender']; readonly spaceId: number };
/** Whether mist hides this person from enemies and animals. It muffles nothing, and a blow gives them away. */
export const inMist = (db: Db, person: Person, tick: bigint): boolean => inside(db, 'veiled', person.spaceId, person, tick)
  && spellState(db, playerSubject(person.identity), 'revealed', tick) === null;
/** An enemy was hurt: a calmed one remembers its quarrel, and for a while mist no longer hides whoever did it. */
export function struckBy(db: Db, npcId: bigint, attacker: Person | null, tick: bigint, revealTicks: number): void {
  rouse(db, npcId);
  if (attacker && inside(db, 'veiled', attacker.spaceId, attacker, tick)) setSpellState(db, { subject: playerSubject(attacker.identity), kind: 'revealed', spaceId: attacker.spaceId,
    owner: attacker.identity, amount: 0, since: tick, until: tick + BigInt(revealTicks) });
}

/** Whether an attack is stopped before it reaches this player. Only what `flies` is: a blow with the body goes through. A dome stops those that come from outside it; a mirror sends
 * one back, which strikes the shooter on the next step (`stepRebounds`). */
export function shotStopped(db: Db, shot: { readonly npc: Shooter; readonly flies: boolean; readonly from: Point; readonly damageCenti: number },
  victim: Point & { readonly identity: Context['sender'] }, tick: bigint): boolean {
  if (!shot.flies) return false;
  if (inside(db, 'shelled', shot.npc.spaceId, victim, tick, (middle, reach) => Math.hypot(shot.from.x - middle.x, (shot.from.y - middle.y) * 1.5) > reach)) return true;
  const mirror = spellState(db, playerSubject(victim.identity), 'mirrored', tick);
  if (!mirror) return false;
  if (mirror.amount <= 1) db.spell_state.id.delete(mirror.id); else db.spell_state.id.update({ ...mirror, amount: mirror.amount - 1 });
  setSpellState(db, { subject: npcSubject(shot.npc.id), kind: 'rebound', spaceId: shot.npc.spaceId, owner: victim.identity, amount: shot.damageCenti, since: tick, until: tick + 100n });
  return true;
}
