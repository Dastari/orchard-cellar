import { table, t } from 'spacetimedb/server';
import type { WorldReducerContext as Context } from './index.js';

/**
 * What a spell leaves on someone or something for a while: a wet enemy, a slowed one, a player who is being mended.
 * One row per subject and kind, public, so that every viewer sees it without following the cast that made it. A new
 * one takes the place of the old. The painter of a kind is in the engine's `SPELL_STATE_EFFECTS`.
 */
export const SPELL_STATE_KINDS = ['wet', 'slowed', 'mending', 'fed', 'held', 'felled', 'warded', 'moonlit', 'ice',
  // Of a fight, on players and enemies (`combat-status.ts`); `steady`: held a moment ago, and not again so soon.
  'burning', 'poisoned', 'chilled', 'rooted', 'afraid', 'steady',
  // Just awake after a knockout: no enemy with a level notices them.
  'unseen',
  // A hard blow: it reels for a moment (blow-state.ts).
  'staggered'] as const;
export type SpellStateKind = typeof SPELL_STATE_KINDS[number];
export const spell_state = table(
  {
    name: 'spell_state', public: true,
    indexes: [{ accessor: 'by_space', algorithm: 'btree', columns: ['spaceId'] }],
  },
  {
    /** `subject|kind` */
    id: t.string().primaryKey(),
    spaceId: t.u16(),
    /** `npc:12`, `player:<identity>`, `object:7`, `field:<space>:<tileX>:<tileY>` or `ice:<tileX>:<tileY>,...`. */
    subject: t.string(),
    kind: t.string(),
    /** What the kind counts: percent slower, hundredths of Health still to come, or of the damage a ward still takes; for a field, its reach in tiles. */
    amount: t.u32(),
    since: t.u64(),
    until: t.u64(),
    owner: t.identity(),
  },
);
export type SpellState = NonNullable<ReturnType<Context['db']['spell_state']['id']['find']>>;
type Db = Pick<Context['db'], 'spell_state'>;

export const npcSubject = (id: bigint) => `npc:${id}`;
export const playerSubject = (identity: Context['sender']) => `player:${identity.toHexString()}`;
export const objectSubject = (id: bigint) => `object:${id}`;

/** The state while it lasts. */
export function spellState(db: Db, subject: string, kind: SpellStateKind, tick: bigint): SpellState | null {
  const row = db.spell_state.id.find(`${subject}|${kind}`);
  return row && row.until > tick ? row : null;
}
export function setSpellState(db: Db, state: Omit<SpellState, 'id' | 'kind'> & { readonly kind: SpellStateKind }): void {
  const row = { ...state, id: `${state.subject}|${state.kind}` };
  if (db.spell_state.id.find(row.id)) db.spell_state.id.update(row);
  else db.spell_state.insert(row);
}
/** Takes away what is over. */
export function endSpellStates(db: Db, tick: bigint): void {
  for (const row of [...db.spell_state.iter()]) if (row.until <= tick) db.spell_state.id.delete(row.id);
}

/** Roots (`held`), a fall (`felled`) or a hard blow (`staggered`) keep an enemy where it is: it neither walks nor begins an attack. */
export const enemyHeld = (db: Db, npcId: bigint, tick: bigint): boolean => (['held', 'felled', 'staggered'] as const).some(kind => spellState(db, npcSubject(npcId), kind, tick) !== null);
/** Takes from a blow what the ward of this player still holds; the answer is what comes through. */
export function throughWard(db: Db, identity: Context['sender'], damageCenti: number, tick: bigint): number {
  const ward = damageCenti > 0 ? spellState(db, playerSubject(identity), 'warded', tick) : null;
  if (!ward) return damageCenti;
  const taken = Math.min(ward.amount, damageCenti);
  if (taken === ward.amount) db.spell_state.id.delete(ward.id);
  else db.spell_state.id.update({ ...ward, amount: ward.amount - taken });
  return damageCenti - taken;
}

/** Whether a Harvest Moon shone on this crop: then it gives one more. A crop that was planted later has none of it. */
export function moonlitCrop(db: Db, crop: { readonly spaceId: number; readonly tileX: number; readonly tileY: number; readonly plantedAtTick: bigint }, tick: bigint, mine: (caster: Context['sender']) => boolean): boolean {
  return [...db.spell_state.by_space.filter(crop.spaceId)].some(row => {
    if (row.kind !== 'moonlit' || row.until <= tick || crop.plantedAtTick > row.since || !mine(row.owner)) return false;
    const [, , x, y] = row.subject.split(':').map(Number);
    return Math.abs(crop.tileX - x!) <= row.amount && Math.abs(crop.tileY - y!) <= row.amount;
  });
}

/** The frozen paths of a place, each as its list of tiles. */
export function icePaths(db: Db, spaceId: number, tick: bigint): string[] {
  return [...db.spell_state.by_space.filter(spaceId)].filter(row => row.kind === 'ice' && row.until > tick).map(row => row.subject.slice('ice:'.length));
}

/** How fast an enemy still moves, in percent. */
export function enemyPace(db: Db, npcId: bigint, tick: bigint): number {
  const subject = npcSubject(npcId);
  if (spellState(db, subject, 'rooted', tick) !== null) return 0;
  return 100 - Math.min(90, Math.max(...(['slowed', 'chilled'] as const).map(kind => spellState(db, subject, kind, tick)?.amount ?? 0)));
}
/** For steps of a fixed length: a slow enemy leaves out its share of the ticks, evenly spread. */
export function enemySteps(db: Db, npcId: bigint, tick: bigint): boolean {
  const pace = BigInt(enemyPace(db, npcId, tick));
  return (tick * pace) % 100n < pace;
}
