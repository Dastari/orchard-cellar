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
  'unseen', 'antidote',
  // On an enemy: lifted off its feet, at peace, frozen, felled by lightning, already frozen or felled a moment ago, a shot of its own on the way back, and struck by it.
  'lifted', 'calmed', 'frozen', 'jolted', 'weathered', 'rebound', 'reflected',
  // On a player: harder skin, a mirror for shots, given away by a blow out of the mist.
  'stoneskin', 'mirrored', 'revealed',
  // A hard blow: it reels for a moment (blow-state.ts).
  'staggered', 'taunted',
  // Of quiet tools: somebody sleeps, and somebody drags a sleeper (quiet-tools.ts).
  'asleep', 'dragging', 'stung',
  // On a place: a dome, mist, burning grass.
  'shelled', 'veiled', 'ablaze'] as const;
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
    /** `npc:12`, `player:<identity>`, `object:7`, `field:<space>:<tileX>:<tileY>`, `ice:<tileX>:<tileY>,...`,
     * `grass:<space>:<tileX>:<tileY>`, `dome:<space>:<x>:<y>` or `mist:<space>:<x>:<y>`. */
    subject: t.string(),
    kind: t.string(),
    /** What the kind counts: percent slower, hundredths of Health still to come, or of the damage a ward still takes; for a field, its reach in tiles; for a dome or mist,
     * its reach in fixed units; for a mirror, the shots it still sends back. */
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
  // Waking up and falling after a sting have a final action on the expiry tick.
  for (const row of [...db.spell_state.iter()]) if (row.until <= tick && row.kind !== 'asleep' && row.kind !== 'stung') db.spell_state.id.delete(row.id);
}

/** What keeps an enemy where it is: it neither walks nor begins an attack. */
export const HOLDS = ['held', 'felled', 'lifted', 'calmed', 'frozen', 'jolted', 'staggered', 'asleep', 'stung'] as const satisfies readonly SpellStateKind[];
/** Which resistance of an enemy (`resist` of its row, permille) helps it against each of these. */
export const RESISTED_AS = { held: 'rooted', felled: 'rooted', lifted: 'rooted', jolted: 'rooted', staggered: 'rooted', frozen: 'chilled', calmed: 'afraid', asleep: 'afraid', stung: 'afraid', slowed: 'slowed' } as const satisfies Readonly<Record<typeof HOLDS[number] | 'slowed', string>>;
export const enemyHeld = (db: Db, npcId: bigint, tick: bigint): boolean => HOLDS.some(kind => spellState(db, npcSubject(npcId), kind, tick) !== null);
/** Whoever is hurt remembers the quarrel, and wakes. */
export const rouse = (db: Db, npcId: bigint): void => { for (const kind of ['calmed', 'asleep']) { const id = `${npcSubject(npcId)}|${kind}`; if (db.spell_state.id.find(id)) db.spell_state.id.delete(id); } };
export const isAsleep = (db: Db, npcId: bigint, tick: bigint): boolean => spellState(db, npcSubject(npcId), 'asleep', tick) !== null;
/** Skin of stone takes its part of a blow, and a ward what it still holds; the answer is what comes through. */
export function throughWard(db: Db, identity: Context['sender'], blowCenti: number, tick: bigint): number {
  const stone = blowCenti > 0 ? spellState(db, playerSubject(identity), 'stoneskin', tick) : null;
  const damageCenti = stone ? Math.ceil(blowCenti * (100 - Math.min(90, stone.amount)) / 100) : blowCenti;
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

/** Only choose from the encounter's eligible targets. A challenge never reveals a bystander. */
export function challengedBy<P extends { identity: Context['sender'] }>(db: Db, npc: bigint, eligible: readonly (P | null)[], tick: bigint): P | undefined {
  const challenge = spellState(db, npcSubject(npc), 'taunted', tick);
  return challenge ? eligible.find(player => player?.identity.isEqual(challenge.owner)) ?? undefined : undefined;
}
