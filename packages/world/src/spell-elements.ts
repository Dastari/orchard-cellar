import { isProtectedPlace, spellWorldNumbers, TILE_SIZE_FIXED as T } from '@orchard/sim';
import type { MagicServices, WorldReducerContext as Context } from './index.js';
import { hold } from './spell-fields.js';
import { npcSubject, setSpellState, spellState, type SpellState } from './spell-state.js';
import type { SpellMoment } from './spell-kinds.js';
import { enemiesNear, isWet, strikeEnemy, type Struck } from './spell-targets.js';

/**
 * What happens when elements meet: cold on wet freezes, lightning on wet goes through the body, fire in tall grass goes
 * on burning. The server decides it from what lies on an enemy and what grows on a tile. Nothing here ever changes a
 * tile, a crop or a thing that somebody owns: fire in the grass is a state of a few seconds, and the grass stands after it.
 * The numbers are rows of the content, see `spellWorldNumbers`.
 */
const numbersOf = (ctx: Context, s: MagicServices) => spellWorldNumbers(s.contentRegistry(ctx));

/** Called for each enemy that a spell of the roads Storm and Rain has struck. */
export function elementsMeet(moment: SpellMoment, npc: Struck): void {
  const { ctx, s, row, cast, tick } = moment, cold = row.road === 'rain', storm = row.road === 'storm';
  if (!cold && !storm || !isWet(moment, npc.id) || (ctx.db.world_npc.id.find(npc.id)?.health ?? 0) === 0 || spellState(ctx.db, npcSubject(npc.id), 'weathered', tick)) return;
  const { freezeTicks, joltTicks, restTicks } = numbersOf(ctx, s);
  if (hold(moment, npc, cold ? freezeTicks : joltTicks, cold ? 'frozen' : 'jolted'))
    setSpellState(ctx.db, { subject: npcSubject(npc.id), kind: 'weathered', spaceId: cast.spaceId, owner: cast.owner, amount: 0, since: tick, until: tick + BigInt(restTicks) });
}

const grassSubject = (spaceId: number, tileX: number, tileY: number) => `grass:${spaceId}:${tileX}:${tileY}`;
/** Fire falls on a tile. Tall grass there, and the tall grass beside it, burns for some seconds; not in the rain, and
 * not where people live. */
export function fireFalls({ ctx, s, cast, tick }: SpellMoment, at: { readonly x: number; readonly y: number }): void {
  if (s.rainFallsIn(ctx, cast.spaceId)) return;
  const { burnTicks, spread } = numbersOf(ctx, s), middleX = Math.floor(at.x / T), middleY = Math.floor(at.y / T);
  if (!s.tallGrassAt(ctx, cast.spaceId, middleX, middleY)) return;
  for (let y = middleY - spread; y <= middleY + spread; y += 1) for (let x = middleX - spread; x <= middleX + spread; x += 1) {
    if (isProtectedPlace(s.contentRegistry(ctx), cast.spaceId, x, y) || !s.tallGrassAt(ctx, cast.spaceId, x, y)) continue;
    setSpellState(ctx.db, { subject: grassSubject(cast.spaceId, x, y), kind: 'ablaze', spaceId: cast.spaceId, owner: cast.owner, amount: 0, since: tick, until: tick + BigInt(burnTicks) });
  }
}

/** Shots on their way back, and fire in the grass. Both hurt in the name of the player who caused them, by the same
 * rules as a spell of theirs. */
export function stepElements(ctx: Context, s: MagicServices, tick: bigint, momentFor: (row: SpellState) => SpellMoment | null): void {
  const burnt = new Set<bigint>(), { burnEvery, burnCenti } = numbersOf(ctx, s);
  // Read first, then act: most ticks there is nothing of either kind.
  const due: SpellState[] = [];
  for (const row of ctx.db.spell_state.iter()) if (row.kind === 'rebound' || row.kind === 'ablaze' && row.subject.startsWith('grass:')) due.push(row);
  for (const row of due) {
    if (row.kind === 'rebound') {
      ctx.db.spell_state.id.delete(row.id);
      const npc = ctx.db.world_npc.id.find(BigInt(row.subject.slice('npc:'.length))), moment = npc && row.until > tick ? momentFor(row) : null;
      if (npc && moment && strikeEnemy(moment, npc, row.amount, moment.player) > 0) {
        setSpellState(ctx.db, { subject: row.subject, kind: 'reflected', spaceId: row.spaceId, owner: row.owner, amount: 0, since: tick, until: tick + 12n });
      }
    } else if (row.kind === 'ablaze' && row.until > tick) {
      if (s.rainFallsIn(ctx, row.spaceId)) { ctx.db.spell_state.id.delete(row.id); continue; }
      if ((tick - row.since) % BigInt(burnEvery) !== 0n || tick === row.since) continue;
      const moment = momentFor(row);
      if (!moment) continue;
      const [, , tileX, tileY] = row.subject.split(':').map(Number), at = { x: tileX! * T + T / 2, y: tileY! * T + T / 2 };
      for (const npc of enemiesNear(moment, at, T * .8)) if (!burnt.has(npc.id) && !isWet(moment, npc.id)) { burnt.add(npc.id); strikeEnemy(moment, npc, burnCenti, at); }
    }
  }
}
