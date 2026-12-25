vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { bootstrapContentRegistry, weaponBlows, WINDUP_TOLERANCE_TICKS, type WeaponBlow } from '@orchard/sim';
import { describe, expect, it, vi } from 'vitest';
import { beginBlow, dropBlow, markEnemy, noteStrike, readyBlow, ripostePercent, turnAside, type PlayerBlow } from './blow-state.js';

const registry = bootstrapContentRegistry(), who = 'striker' as never, SLACK = BigInt(WINDUP_TOLERANCE_TICKS);
function world() {
  let row: PlayerBlow | null = null; const index = { find: () => row, update: (next: PlayerBlow) => (row = next) };
  return { db: { player_blow: { identity: index, insert: index.update } } as never, row: () => row! };
}
const begin = (w: ReturnType<typeof world>, asked: string, tick: bigint, kind = 'sword') => beginBlow(w.db, who, registry, asked, kind, '', tick);
const let_go = (w: ReturnType<typeof world>, tick: bigint, kind = 'sword') => {
  const ready = readyBlow(w.db, who, registry, kind, '', tick); if (typeof ready === 'string') return ready;
  noteStrike(w.db, ready.row, ready.blow, ready.blow.recovery, tick); return ready;
};
const ticks = (blow: WeaponBlow): bigint => BigInt(blow.windup);
describe('a blow on the server', () => {
  const blows = weaponBlows(registry, 'sword')!;
  it('falls after its wind-up and never before', () => {
    const w = world(), great = weaponBlows(registry, 'flamberge')!; begin(w, 'light', 100n, 'flamberge');
    expect(great.light.windup).toBeGreaterThan(WINDUP_TOLERANCE_TICKS); expect(let_go(w, 100n, 'flamberge')).toBe('blow_not_ready');
    expect(let_go(w, 100n + ticks(great.light), 'flamberge')).toMatchObject({ first: true }); expect(let_go(w, 200n, 'flamberge')).toBe('blow_not_begun');
  });
  it('grows from the light into the heavy blow without starting again, and is the light one when let go too early', () => {
    const w = world(); begin(w, 'light', 100n); begin(w, 'heavy', 104n); expect(w.row()).toMatchObject({ move: 'heavy', startedTick: 100n });
    expect(let_go(w, 100n + ticks(blows.heavy))).toMatchObject({ row: { move: 'heavy' } });
    const early = world(); begin(early, 'light', 100n); begin(early, 'heavy', 104n); expect(let_go(early, 105n)).toMatchObject({ row: { move: 'light' }, blow: blows.light });
  });
  it('lets the arm rest between blows, and gives the second blow only to who strikes on in time', () => {
    const w = world(); begin(w, 'light', 100n); let_go(w, 100n + ticks(blows.light)); const ready = w.row().readyTick;
    expect(begin(w, 'light', ready - SLACK - 1n)).toBe('combat_recovery'); expect(begin(w, 'light', ready)).toMatchObject({ row: { move: 'second' } });
    const late = world(); begin(late, 'light', 100n); let_go(late, 100n + ticks(blows.light)); expect(begin(late, 'light', late.row().readyTick + BigInt(blows.follow) + 1n)).toMatchObject({ row: { move: 'light' } });
  });
  it('hits as often as a flurry has hits, and not once more', () => {
    const pair = [...registry.items.values()].find(item => registry.weaponKinds.get(item.combat?.kind ?? '')?.blows?.special.strikes !== undefined);
    const kind = pair?.id.slice('item:'.length) ?? 'dirk', flurry = weaponBlows(registry, kind)!.special, w = world(); begin(w, 'special', 100n, kind);
    let tick = 100n + ticks(flurry), hits = 0; for (let press = 0; press < 12; press += 1, tick += BigInt(flurry.strike)) if (typeof let_go(w, tick, kind) !== 'string') hits += 1;
    expect(hits).toBe(flurry.strikes ?? 1);
  });
  it('turns a hit aside only from the front and only while the blade is held, and opens the striker for one blow', () => {
    const w = world(), at = { x: 0, y: 0 }, facing = { x: 1, y: 0 }; begin(w, 'special', 100n); const fell = 100n + ticks(blows.special); let_go(w, fell);
    expect(turnAside(w.db, registry, who, facing, at, { x: -200, y: 0 }, fell)).toBeNull(); expect(turnAside(w.db, registry, who, facing, at, { x: 200, y: 20 }, fell + BigInt(blows.special.parry!) + 1n)).toBeNull();
    expect(turnAside(w.db, registry, who, facing, at, { x: 200, y: 20 }, fell + 1n)).toBe(blows.special.stagger ?? 0);
    expect(ripostePercent(w.row(), blows.light, fell + 2n)).toBe(blows.special.riposte!.damage); expect(ripostePercent(w.row(), blows.light, fell + 200n)).toBe(100);
    begin(w, 'light', w.row().readyTick); let_go(w, w.row().startedTick + ticks(blows.light)); expect(ripostePercent(w.row(), blows.light, w.row().struckTick)).toBe(100);
  });
  it('costs nothing when it is given up, and goes with the weapon it was begun with', () => {
    const w = world(); begin(w, 'light', 100n); expect(let_go(w, 110n, 'dirk')).toBe('blow_not_begun'); expect(dropBlow(w.db, who)).toBe(true); expect(dropBlow(w.db, who)).toBe(false);
    expect(begin(w, 'light', 101n)).toMatchObject({ row: { move: 'light', startedTick: 101n } });
  });
  it('makes an enemy reel and walk slowly, but one that shrugs it off for a shorter time or not at all', () => {
    const left = (resist?: { rooted?: number; slowed?: number }): Record<string, number> => {
      const rows = new Map<string, { id: string; kind: string; until: bigint }>(), put = (row: { id: string; kind: string; until: bigint }) => { rows.set(row.id, row); return row; };
      markEnemy({ spell_state: { id: { find: (id: string) => rows.get(id) ?? null, update: put }, insert: put } } as never, { id: 7n, spaceId: 0 }, who, { stagger: 20, slow: { percent: 30, ticks: 40 } }, 100n, resist);
      return Object.fromEntries([...rows.values()].map(({ kind, until }) => [kind, Number(until - 100n)]));
    };
    expect(left()).toEqual({ staggered: 20, slowed: 40 }); expect(left({ rooted: 500, slowed: 250 })).toEqual({ staggered: 10, slowed: 30 }); expect(left({ rooted: 1000, slowed: 1000 })).toEqual({});
  });
});
