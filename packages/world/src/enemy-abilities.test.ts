import { Identity } from 'spacetimedb';
import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, parseContentDefinition, TILE_SIZE_FIXED as T, type ContentRegistry, type HearthEnemyProfile } from '@orchard/sim';
vi.mock('spacetimedb/server', () => ({ table: () => ({}), t: new Proxy({}, { get: () => () => ({ primaryKey: () => ({}) }) }) }));
import { placeSubject } from './spell-guards.js';
import { playerSubject, setSpellState } from './spell-state.js';
import { fightPace, fightTakes, movementProfile, stepAbility, stepPatches, takeTurn, type FightGround } from './enemy-abilities.js';

type Row = Record<string, unknown>;
function table(key: string) {
  const rows = new Map<string, Row>();
  const by = { find: (id: unknown) => rows.get(String(id)) ?? null, delete: (id: unknown) => rows.delete(String(id)), update: (row: Row) => { rows.set(String(row[key]), row); return row; } };
  return { rows, id: by, npcId: by, identity: by, insert: by.update,
    by_space: { filter: (spaceId: number) => [...rows.values()].filter(row => row.spaceId === spaceId) },
    by_encounter: { filter: (id: string) => [...rows.values()].filter(row => row.encounterId === id) },
    by_target: { filter: (id: Identity) => [...rows.values()].filter(row => (row.targetIdentity as Identity).isEqual(id)) } };
}
const base = { kind: 'combat_ability', schemaVersion: 1, name: 'Test', reachTiles: 4, windUpTicks: 12, activeTicks: 4, recoveryTicks: 10, cooldownTicks: 100 };

/** One enemy at the middle, one player two tiles to the right of it. */
function fight(abilities: Record<string, object>, enemy: Partial<HearthEnemyProfile> = {}, walk = 1_000) {
  const rows = Object.entries(abilities).map(([slug, fields]) => parseContentDefinition('combat_ability', { ...base, id: `combat_ability:${slug}`, ...fields }));
  const played = new Map(rows.map(row => [row.id, row])), content = bootstrapContentRegistry();
  const balances = new Map<string, unknown>([...content.balances, ['balance:travel_walk_permille', { value: walk }]]);
  const registry = { ...content, balances, combatAbilities: played } as unknown as ContentRegistry;
  const db = { chance_key: { id: { find: () => null } }, enemy_fight: table('npcId'), enemy_patch: table('id'), enemy_attack: table('npcId'), outdoor_enemy_profile: table('npcId'), world_npc: table('id'), player_position: table('identity'), outdoor_encounter: table('id'), spell_state: table('id') };
  const who = (letter: string) => Identity.fromString(letter.repeat(64)), player = { identity: who('a'), x: 2 * T, y: 0, spaceId: 0 };
  db.player_position.insert(player as Row);
  db.world_npc.insert({ id: 5n, health: 100, x: 0, y: 0, homeX: 0, homeY: 0, spaceId: 0, chunkX: 0, chunkY: 0, facing: 'down', moving: false, wanderDirection: 'alert' });
  db.outdoor_enemy_profile.insert({ npcId: 5n, encounterId: 'camp', maximumHealth: 100, damageCenti: 1000, nextAttackTick: 0n, role: 'base' });
  db.outdoor_encounter.insert({ id: 'camp', healthCenti: 5000, maximumHealthCenti: 10_000 });
  const authored = { abilities: rows.map(row => row.id), behavior: { engine: 'pursue', repositionTicks: 0, minimumAttackRangeTiles: 0 }, ...enemy } as unknown as HearthEnemyProfile;
  const struck: { damage: number; blockable: boolean; tick: bigint }[] = [], shoved: number[] = [], called: string[] = [], afflicted: unknown[] = [], walls = { at: Infinity }, dodges = { now: false };
  const players = () => [...db.player_position.rows.values()] as never;
  const ground = (tick: bigint): FightGround => ({
    ctx: { db } as never, registry, tick, encounterId: 'camp', elevation: 0, players: players(),
    mayWalk: (_from, to) => to.x < walls.at, mayStand: at => at.x < walls.at, reaches: (_from, to) => to.x < walls.at,
    moveNpc: npc => { db.world_npc.id.update(npc as Row); },
    strike: (_victim, blow) => { if (dodges.now) return false; struck.push({ damage: blow.damageCenti, blockable: blow.blockable, tick }); return true; },
    shove: (_victim, _from, tiles) => { shoved.push(tiles); },
    afflict: (_victim, status, _from, blow) => { afflicted.push([status.kind, status.ticks, blow]); },
    callHelper: (_master, kind) => {
      const id = 10n + BigInt(called.push(kind));
      db.world_npc.insert({ id, health: 10, x: 0, y: 0 }); db.outdoor_enemy_profile.insert({ npcId: id, encounterId: 'camp', maximumHealth: 10, role: 'called' });
      return true;
    },
  });
  const npc = () => db.world_npc.id.find(5n) as never, own = () => db.outdoor_enemy_profile.npcId.find(5n) as never;
  const state = () => db.enemy_fight.npcId.find(5n) as Row;
  const attack = () => db.enemy_attack.npcId.find(5n) as (Row & { ability: string }) | null;
  /** What the world does with it each tick. */
  const step = (tick: bigint) => {
    const running = attack();
    if (running !== null && stepAbility(ground(tick), npc(), running as never)) { stepPatches(ground(tick)); return 'runs'; }
    const turn = takeTurn(ground(tick), npc(), own(), authored, players()[0]!);
    stepPatches(ground(tick));
    return turn;
  };
  const run = (from: number, to: number) => { for (let tick = from; tick <= to; tick++) step(BigInt(tick)); };
  return { db, rows, abilities: played, struck, shoved, called, afflicted, walls, dodges, step, run, attack, state, npc: () => npc() as Row, player, who, ctx: { db } as never };
}

describe('an enemy plays its abilities', () => {
  it('warns, strikes once with its share of the damage, rests, and waits for its cooldown', () => {
    const f = fight({ sweep: { form: 'arc', degrees: 120, hit: { damagePermille: 1500, pushTiles: 1 } } });
    expect(f.step(100n)).toBe('acts');
    expect(f.attack()).toMatchObject({ ability: 'sweep', tellTicks: 12 });
    f.run(101, 111); expect(f.struck).toEqual([]); expect(f.npc().wanderDirection).toBe('tell');
    f.run(112, 125); expect(f.struck).toEqual([{ damage: 1500, blockable: true, tick: 112n }]); expect(f.shoved).toEqual([1]);
    f.run(126, 199); expect(f.attack()).toBeNull();
    f.step(200n); expect(f.attack()?.ability).toBe('sweep');
  });
  it('warns for longer when everybody walks more slowly, and strikes, hides and rests by that longer warning', () => {
    const f = fight({ sweep: { form: 'arc', degrees: 120, hidden: true, hit: { damagePermille: 1500 } } }, {}, 875);
    f.step(100n);
    expect(f.attack()).toMatchObject({ tellTicks: 14, activeTicks: 4, recoveryTicks: 10 }); expect(f.state().hiddenUntil).toBe(118n);
    expect(f.db.outdoor_enemy_profile.npcId.find(5n)).toMatchObject({ nextAttackTick: 128n });
    f.run(101, 113); expect(f.struck).toEqual([]);
    f.run(114, 127); expect(f.struck.map(({ tick }) => tick)).toEqual([114n]);
  });
  it('misses whoever has stepped out, and does not push whoever dodged', () => {
    const away = fight({ sweep: { form: 'arc', degrees: 90, hit: { damagePermille: 1000 } } });
    away.step(100n); away.db.player_position.identity.update({ ...away.player, x: -2 * T } as Row); away.run(101, 130);
    expect(away.struck).toEqual([]);
    const quick = fight({ sweep: { form: 'arc', degrees: 90, hit: { damagePermille: 1000, pushTiles: 2 } } });
    quick.dodges.now = true; quick.run(100, 130);
    expect(quick.shoved).toEqual([]);
  });
  it('strikes everybody who stands in it, not only whom it was aimed at', () => {
    const f = fight({ ring: { form: 'ring', hit: { damagePermille: 1000, blockable: false } } });
    f.db.player_position.insert({ ...f.player, identity: f.who('b'), x: 0, y: -3 * T } as Row);
    f.run(100, 130);
    expect(f.struck).toHaveLength(2); expect(f.struck[0]!.blockable).toBe(false);
  });
  it('a charge moves the body, and stands open when it runs into a wall', () => {
    const rush = { rush: { form: 'charge', widthTiles: 1, beyond: true, hit: { damagePermille: 1000 }, opening: { when: 'blocked', ticks: 40, damageTakenPermille: 1500 } } };
    const free = fight(rush); free.run(100, 115);
    expect(free.npc().x).toBe(4 * T); expect(free.struck).toHaveLength(1);
    free.run(116, 120); expect(fightTakes(free.ctx, 5n, 10, 120n, false)).toBe(10);
    const stopped = fight(rush); stopped.walls.at = 3 * T; stopped.run(100, 116);
    expect(stopped.npc()).toMatchObject({ x: 2 * T, wanderDirection: 'stagger' });
    expect(fightTakes(stopped.ctx, 5n, 10, 120n, false)).toBe(15);
    stopped.run(117, 153); expect(stopped.attack()).not.toBeNull();
    expect(fightTakes(stopped.ctx, 5n, 10, 154n, false)).toBe(10);
  });
  it('a leap below the ground cannot be hit until it lands', () => {
    const f = fight({ burrow: { form: 'leap', hidden: true, widthTiles: 1, hit: { damagePermille: 1000 } } });
    f.run(100, 114); expect(fightTakes(f.ctx, 5n, 10, 114n, false)).toBe(0); expect(f.struck).toEqual([]);
    f.step(115n); expect(f.struck).toHaveLength(1); expect(f.npc().x).toBe(2 * T);
    expect(fightTakes(f.ctx, 5n, 10, 116n, false)).toBe(10);
  });
  it('does not leap where nobody can stand', () => {
    const f = fight({ leap: { form: 'leap', widthTiles: 1 } }); f.walls.at = T;
    expect(f.step(100n)).toBe('waits');
  });
  it('leaves ground that hurts again and again, and ends', () => {
    const f = fight({ spill: { form: 'patch', widthTiles: 1, patch: { ground: 'spores', ticks: 60, everyTicks: 20, damagePermille: 200 } } });
    f.run(100, 200);
    expect(f.struck.map(({ tick, damage }) => [tick, damage])).toEqual([[132n, 200], [152n, 200]]);
    expect(f.db.enemy_patch.rows.size).toBe(0);
  });
  describe('a stone that stays', () => {
    const wave = { form: 'shot', widthTiles: 4, hit: { damagePermille: 1000, blockable: false } };
    /** The stone lies there already; the ability under test plays at whoever stands two tiles to the right. */
    const behind = (ability: object, stone: { x: number; y: number }, at: { x: number; y: number } = { x: 2 * T, y: 0 }) => {
      const f = fight({ blow: ability }), lies = parseContentDefinition('combat_ability', { ...base, id: 'combat_ability:stone', form: 'lob', widthTiles: 0.5, patch: { ground: 'rubble', ticks: 400, everyTicks: 200, shelter: true } });
      f.abilities.set(lies.id, lies);
      f.db.enemy_patch.insert({ id: 'stone', encounterId: 'camp', ability: 'stone', x: stone.x * T, y: stone.y * T, radius: T / 2, damageCenti: 0, since: 90n, until: 490n });
      f.db.player_position.identity.update({ ...f.player, ...at } as Row);
      return f;
    };
    it('keeps a wave, a ring and a line from whoever stands behind it, and from nobody before or beside it', () => {
      for (const ability of [wave, { form: 'ring', hit: { damagePermille: 1000 } }, { form: 'line', widthTiles: 1, hit: { damagePermille: 1000 } }]) {
        for (const [stone, blows] of [[{ x: 1, y: 0 }, 0], [{ x: 3, y: 0 }, 1], [{ x: 1, y: 1 }, 1]] as const) {
          const f = behind(ability, stone); f.run(100, 125);
          expect(f.struck, `${JSON.stringify(ability)} ${JSON.stringify(stone)}`).toHaveLength(blows);
        }
      }
    });
    it('shelters along the way of the wave, not only before its middle', () => {
      const side = (stone: { x: number; y: number }) => {
        const f = behind(wave, stone); f.step(100n);
        f.db.player_position.identity.update({ ...f.player, x: 3 * T, y: 1.5 * T } as Row); f.run(101, 125);
        return f.struck.length;
      };
      expect(side({ x: 1.5, y: 1.5 })).toBe(0);
      // This one lies between them and the enemy, but the wave runs past it.
      expect(side({ x: 1.5, y: 0.75 })).toBe(1);
    });
    it('is what the great foes throw or raise themselves: the stone of the giant keeps his own wave off', () => {
      const content = bootstrapContentRegistry(), wave = content.combatAbilities.get('combat_ability:giant_wave')!, stone = content.combatAbilities.get('combat_ability:giant_throw')!;
      const struck = (lies: boolean) => {
        const { form, reachTiles, widthTiles, hit, windUpTicks, activeTicks } = wave, f = fight({ blow: { form, reachTiles, widthTiles, hit, windUpTicks, activeTicks } });
        f.abilities.set(stone.id, stone); f.db.player_position.identity.update({ ...f.player, x: 6 * T, y: 0 } as Row);
        if (lies) f.db.enemy_patch.insert({ id: 'stone', encounterId: 'camp', ability: 'giant_throw', x: 3 * T, y: 0, radius: stone.widthTiles! * T, damageCenti: 0, since: 90n, until: 90n + BigInt(stone.patch!.ticks) });
        f.run(100, 170); return f.struck.length;
      };
      expect(struck(false)).toBe(1); expect(struck(true)).toBe(0);
    });
    it('is no roof: what falls from above strikes behind it', () => {
      const f = behind({ form: 'lob', widthTiles: 1, hit: { damagePermille: 1000 } }, { x: 1, y: 0 }); f.run(100, 125);
      expect(f.struck).toHaveLength(1);
    });
    it('stops a charge, which then stands open', () => {
      const f = behind({ form: 'charge', widthTiles: 1, beyond: true, hit: { damagePermille: 1000 }, opening: { when: 'blocked', ticks: 40, damageTakenPermille: 1500 } }, { x: 3, y: 0 });
      f.run(100, 116); expect(f.npc()).toMatchObject({ x: 2 * T, wanderDirection: 'stagger' });
    });
    it('harms nobody who stands on it, and shelters no longer when it has gone', () => {
      const f = behind(wave, { x: 1, y: 0 }); f.db.enemy_patch.id.update({ ...f.db.enemy_patch.id.find('stone'), until: 105n } as Row); f.run(100, 125);
      expect(f.struck).toHaveLength(1); expect(f.db.enemy_patch.rows.size).toBe(0);
      const on = behind({ form: 'arc', degrees: 90, use: { minTiles: 3 } }, { x: 2, y: 0 }); on.run(100, 480);
      expect(on.struck).toEqual([]);
    });
  });
  it('leaves its status on whom it touched, and so does the ground it leaves', () => {
    const sting = fight({ sting: { form: 'arc', degrees: 90, hit: { damagePermille: 500, status: { kind: 'poisoned', ticks: 60 } } } });
    sting.run(100, 130); expect(sting.afflicted).toEqual([['poisoned', 60, 1000]]);
    const quick = fight({ sting: { form: 'arc', degrees: 90, hit: { damagePermille: 500, status: { kind: 'poisoned', ticks: 60 } } } });
    quick.dodges.now = true; quick.run(100, 130); expect(quick.afflicted).toEqual([]);
    const frost = fight({ frost: { form: 'patch', widthTiles: 1, patch: { ground: 'frost', ticks: 40, everyTicks: 20, damagePermille: 200, status: { kind: 'chilled', ticks: 30 } } } });
    frost.run(100, 200); expect(frost.afflicted).toEqual([['chilled', 30, 1000]]);
  });
  it('heals itself and the Health of its camp by the same', () => {
    const f = fight({ mend: { form: 'self', windUpTicks: 5, self: { healPermille: 200 }, use: { healthBelowPermille: 600 } } });
    expect(f.step(100n)).toBe('waits');
    f.db.world_npc.id.update({ ...f.npc(), health: 50 }); f.run(101, 106);
    expect(f.npc().health).toBe(70); expect(f.db.outdoor_encounter.id.find('camp')).toMatchObject({ healthCenti: 7000 });
  });
  it('a shield takes what it holds, arrows bounce off, a howl makes the friends run', () => {
    const f = fight({ guard: { form: 'self', windUpTicks: 0, self: { shieldPermille: 150, shieldTicks: 100, reflectTicks: 50, hastePermille: 1250, hasteTicks: 60, friendsTiles: 8 } } });
    f.db.world_npc.insert({ ...f.npc(), id: 6n }); f.db.outdoor_enemy_profile.insert({ npcId: 6n, encounterId: 'camp', maximumHealth: 100, role: 'base' });
    f.run(100, 101);
    expect(fightTakes(f.ctx, 5n, 10, 102n, true)).toBe(0);
    expect(fightTakes(f.ctx, 5n, 10, 102n, false)).toBe(0); expect(fightTakes(f.ctx, 5n, 10, 102n, false)).toBe(5);
    expect([fightPace(f.ctx, 6n, 102n), fightPace(f.ctx, 6n, 400n)]).toEqual([1250, 1000]);
  });
  it('calls helpers up to its most, and again when they have fallen', () => {
    const f = fight({ call: { form: 'self', windUpTicks: 0, activeTicks: 1, recoveryTicks: 0, cooldownTicks: 10, summon: { enemy: 'enemy:ember_slime', count: 2, radiusTiles: 2, maximum: 3 } } });
    f.run(100, 160); expect(f.called).toHaveLength(3);
    f.db.world_npc.id.update({ id: 11n, health: 0 }); f.run(161, 180); expect(f.called).toHaveLength(4);
  });
  it('is one of three at most who strike at the same player', () => {
    const f = fight({ sweep: { form: 'arc', degrees: 90 } });
    for (const npcId of [7n, 8n, 9n]) f.db.enemy_attack.insert({ npcId, targetIdentity: f.player.identity });
    expect(f.step(100n)).toBe('waits');
  });
});

describe('a boss goes through its phases', () => {
  const blow = { form: 'arc', degrees: 90, activeTicks: 1, recoveryTicks: 0, cooldownTicks: 0 };
  const phases = [{ name: 'One', abilities: ['combat_ability:a'] }, { name: 'Two', enter: { healthBelowPermille: 500 }, abilities: ['combat_ability:a'], opens: 'combat_ability:b', cueTicks: 30 }] as unknown as NonNullable<HearthEnemyProfile['phases']>;
  it('begins one between two attacks, stands and cannot be hit meanwhile, and opens with its own ability', () => {
    const f = fight({ a: blow, b: blow }, { phases });
    f.step(100n); f.db.world_npc.id.update({ ...f.npc(), health: 40 });
    f.run(101, 112); expect(f.state().phase).toBe(0);
    f.run(113, 114); expect(f.state()).toMatchObject({ phase: 1 }); expect(f.npc().wanderDirection).toBe('phase_2');
    const began = f.state().phaseSince as bigint;
    expect(fightTakes(f.ctx, 5n, 10, began + 29n, false)).toBe(0); expect(fightTakes(f.ctx, 5n, 10, began + 30n, false)).toBe(10);
    f.run(115, Number(began) + 30); expect(f.attack()?.ability).toBe('b');
    f.run(Number(began) + 31, Number(began) + 60); expect(f.attack()?.ability).toBe('a');
  });
  it('gets up first when it lay still until now, and cannot be hit while it does', () => {
    const f = fight({ a: blow }, { phases: [{ name: 'One', abilities: ['combat_ability:a'], enterClip: 'rise', cueTicks: 30 }] as unknown as NonNullable<HearthEnemyProfile['phases']> });
    f.run(100, 129); expect(f.attack()).toBeNull(); expect(f.npc().wanderDirection).toBe('phase_1'); expect(fightTakes(f.ctx, 5n, 10, 129n, false)).toBe(0);
    f.step(130n); expect(f.attack()?.ability).toBe('a'); expect(fightTakes(f.ctx, 5n, 10, 130n, false)).toBe(10);
  });
  it('may take less in a phase, and takes as much as anybody while it stands open', () => {
    const f = fight({ a: { ...blow, opening: { when: 'always', ticks: 40, damageTakenPermille: 1000 } } });
    f.step(100n); expect(fightTakes(f.ctx, 5n, 10, 100n, false, 500)).toBe(5);
    f.run(101, 113); expect(fightTakes(f.ctx, 5n, 10, 114n, false, 500)).toBe(10);
  });
  it('may walk in another way', () => {
    const authored = { behavior: { engine: 'pursue', minimumAttackRangeTiles: 0, repositionTicks: 0 } } as HearthEnemyProfile;
    expect(movementProfile(authored, { name: 'Two', abilities: [], movement: 'keep_away' }).behavior).toMatchObject({ engine: 'kite', retreatBelowTiles: 3 });
    expect(movementProfile(authored, { name: 'Two', abilities: [] })).toBe(authored);
  });
});

describe('spells of a player against abilities that fly', () => {
  const arrow = { form: 'shot', widthTiles: 1, hit: { damagePermille: 1500, pushTiles: 1, status: { kind: 'chilled', ticks: 40 } } } as const;
  const state = (f: ReturnType<typeof fight>, subject: string, kind: 'shelled' | 'mirrored', amount: number) => setSpellState(f.db as never, { subject, kind, spaceId: 0, owner: f.player.identity, amount, since: 0n, until: 10_000n });
  it('stops them at a dome, and they leave nothing behind; a blow with the body goes through', () => {
    const bare = fight({ arrow }); bare.run(100, 130); expect(bare.struck).toHaveLength(1); expect(bare.afflicted).toHaveLength(1);
    const f = fight({ arrow }); state(f, placeSubject('dome', 0, { x: 2 * T, y: 0 }), 'shelled', T); f.run(100, 130);
    expect([f.struck, f.shoved, f.afflicted]).toEqual([[], [], []]);
    const near = fight({ sweep: { form: 'arc', degrees: 120, hit: { damagePermille: 1000 } } }); state(near, placeSubject('dome', 0, { x: 2 * T, y: 0 }), 'shelled', T); near.run(100, 130);
    expect(near.struck).toHaveLength(1);
  });
  it('sends one back with a mirror, as strong as it came', () => {
    const f = fight({ arrow }); state(f, playerSubject(f.player.identity), 'mirrored', 2); f.run(100, 130);
    expect(f.struck).toEqual([]); expect(f.db.spell_state.id.find('npc:5|rebound')).toMatchObject({ amount: 1500, owner: f.player.identity });
    expect(f.db.spell_state.id.find(`${playerSubject(f.player.identity)}|mirrored`)).toMatchObject({ amount: 1 });
  });
});
