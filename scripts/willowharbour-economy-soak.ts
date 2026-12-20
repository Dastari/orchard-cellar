import { readFileSync } from 'node:fs';
import {
  AUTHORITY_TICKS_PER_DAY as day,
  TILE_SIZE_FIXED,
  activeSpaceGroundWalkableTiles,
  bootstrapContentRegistry,
  collisionMapForCompiledMapDocument,
  compileMapDocument,
  hearthInteriorCollision,
  hearthLobbyCollision,
  parseMapDocumentV3,
  runtimeSpacePortalPlans,
  terrainDocumentForMapV3,
  type CollisionMap,
} from '@orchard/sim';
import { liveMapObjectCollisionObstacles } from '../packages/engine/src/live-map-runtime.js';
import { villageHousing } from '../packages/sim/src/living/harbour.js';
import type { InnState } from '../packages/world/src/inn-orders.js';
import { tickResidentEconomy } from '../packages/world/src/resident-economy.js';
import { residentRoster } from '../packages/world/src/residents.js';

interface Options {
  mapPath?: string | undefined;
  days: number;
  restartDay: number;
  depletionDay?: number | undefined;
  depletionDays: number;
  json: boolean;
}

function parseArgs(argv: readonly string[]): Options {
  let mapPath = process.env.ORCHARD_RESIDENT_MAP;
  let days = 30;
  let restartDay: number | undefined;
  let depletionDay: number | undefined;
  let depletionDays = 3;
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--map' && argv[i + 1]) mapPath = argv[++i]!;
    else if (arg === '--days' && argv[i + 1]) days = Number(argv[++i]!);
    else if (arg === '--restart-day' && argv[i + 1]) restartDay = Number(argv[++i]!);
    else if (arg === '--depletion-day' && argv[i + 1]) depletionDay = Number(argv[++i]!);
    else if (arg === '--depletion-days' && argv[i + 1]) depletionDays = Number(argv[++i]!);
    else if (arg === '--json') json = true;
    else throw Error('Unknown argument: ' + arg);
  }
  if (!Number.isSafeInteger(days) || days < 1) throw Error('Invalid --days');
  if (depletionDay !== undefined && (!Number.isSafeInteger(depletionDay) || depletionDay < 2 || depletionDay > days))
    throw Error('Invalid --depletion-day');
  if (!Number.isSafeInteger(depletionDays) || depletionDays < 1) throw Error('Invalid --depletion-days');
  const resolvedRestart = restartDay ?? Math.max(1, Math.floor(days / 2));
  if (!Number.isSafeInteger(resolvedRestart) || resolvedRestart < 1 || resolvedRestart > days)
    throw Error('Invalid --restart-day');
  return { mapPath, days, restartDay: resolvedRestart, depletionDay, depletionDays, json };
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw Error(message);
}

function coins(s: InnState) {
  const accounts = [
    ...s.fish.accounts,
    ...s.farm.ledger.accounts,
    ...s.economy!.merchant.accounts,
    ...s.economy!.households,
    ...(s.economy!.payroll?.employers ?? []),
  ];
  for (const a of accounts) {
    assert(Number.isSafeInteger(a.bronze) && a.bronze >= 0, 'Invalid bronze balance: ' + JSON.stringify(a));
  }
  return accounts.reduce((sum, a) => sum + a.bronze, 0);
}

function buildGround(registry: ReturnType<typeof bootstrapContentRegistry>, mapPath?: string): CollisionMap {
  if (!mapPath) {
    return {
      width: 512,
      height: 512,
      blocked: new Uint8Array(512 * 512),
      elevations: new Int16Array(512 * 512),
    };
  }
  const doc = parseMapDocumentV3(readFileSync(mapPath, 'utf8'));
  const ground = collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(doc)));
  for (const { tileX, tileY } of activeSpaceGroundWalkableTiles(registry, 0, doc.landmarks)) {
    ground.blocked[tileY * ground.width + tileX] = 0;
  }
  return {
    ...ground,
    obstacles: liveMapObjectCollisionObstacles(doc).filter(
      (o) =>
        o.left < 512 * TILE_SIZE_FIXED &&
        o.right > 64 * TILE_SIZE_FIXED &&
        o.top < 490 * TILE_SIZE_FIXED &&
        o.bottom > 285 * TILE_SIZE_FIXED,
    ),
  };
}

export function runEconomySoak(opts: Options) {
  const registry = bootstrapContentRegistry();
  const plans = residentRoster(registry);
  assert(plans.length === 16, 'Expected 16 Willowharbour residents, found ' + plans.length);
  const homes = villageHousing(registry).assignments;
  const portals = runtimeSpacePortalPlans(registry);
  const lookup = (id: number) => {
    const p = portals.find((row) => row.runtimeId === id);
    return p ? { ...p, fromSpace: p.fromSpaceId, toSpace: p.toSpaceId } : null;
  };
  const ground = buildGround(registry, opts.mapPath);
  const spawn = (p: (typeof plans)[number]) => ({
    ...p.home!.position,
    id: p.id,
    health: 100,
    moving: false,
    facing: 'down',
    wanderDirection: 'idle',
  });
  type Row = { key: string; state: string; npcId: bigint };
  type Checkpoint = {
    actors: Map<bigint, ReturnType<typeof spawn>>;
    saves: Map<string, Row>;
    snapshot: string;
  };
  type Distress = { samples: number; hungry: number; thirsty: number; empty: number; minHealth: number };

  const held = new Set<bigint>();

  function createWorld(initial?: Checkpoint) {
    const content = { ...registry };
    const served = new Set<bigint>();
    const distress = new Map<bigint, Distress>();
    const actors = initial?.actors ?? new Map(plans.map((p) => [p.id, spawn(p)]));
    const maps = new Map<number, CollisionMap>([[0, ground]]);
    const collision = (space: number) => {
      if (!maps.has(space))
        maps.set(space, hearthLobbyCollision(registry, space) ?? hearthInteriorCollision(registry, space)!);
      return maps.get(space)!;
    };
    const saves = initial?.saves ?? new Map<string, Row>();
    const save = (r: Row) => saves.set(r.key, r);
    let snapshot = initial?.snapshot;
    const store = (r: { snapshot: string }) => {
      snapshot = r.snapshot;
    };
    const ctx = {
      db: {
        world_npc: { id: { find: (id: bigint) => actors.get(id) ?? null } },
        town_routine: { key: { find: (id: string) => saves.get(id) ?? null, update: save }, insert: save },
        resident_routine: { role: { find: () => null } },
        active_dialogue: { by_npc: { filter: (id: bigint) => (held.has(id) ? [{}] : []) } },
        space_portal: { id: { find: lookup } },
        inn_supply: { town: { find: () => (snapshot ? { snapshot } : null), update: store }, insert: store },
      },
    } as unknown as Parameters<typeof tickResidentEconomy>[0];
    const tick = (t: number) => {
      tickResidentEconomy(
        ctx,
        content,
        BigInt(t),
        BigInt(t),
        collision,
        (n) => {
          actors.set(n.id, n);
          if (n.wanderDirection === 'working') served.add(n.id);
        },
        true,
        false,
      );
      if (t % 150 !== 149) return;
      for (const row of saves.values()) {
        const { satiety, hydration, health } = JSON.parse(row.state).person.levels;
        const d = distress.get(row.npcId) ?? { samples: 0, hungry: 0, thirsty: 0, empty: 0, minHealth: 1000 };
        d.samples++;
        if (satiety < 150) d.hungry++;
        if (hydration < 150) d.thirsty++;
        if (!satiety || !hydration) d.empty++;
        d.minHealth = Math.min(d.minHealth, health);
        distress.set(row.npcId, d);
      }
    };
    return {
      distress,
      served,
      saves,
      tick,
      setSnapshot(next: InnState) {
        snapshot = JSON.stringify(next);
      },
      checkpoint: (): Checkpoint => structuredClone({ actors, saves, snapshot: snapshot! }),
      state: (): InnState => JSON.parse(snapshot!),
    };
  }

  let w = createWorld();
  const suppliers = plans
    .filter((p) => p.role === 'resident_gardener' || p.role === 'resident_farmer')
    .map((p) => p.id);
  const restartTick = (opts.restartDay - 1) * day + 2400;
  let restartVerified = false;
  let minMealDuringDepletion: number | null = null;
  let minDrinkDuringDepletion: number | null = null;
  let minFundedDuringDepletion: number | null = null;

  const daily: {
    day: number;
    funded: number;
    workersActive: number;
    coins: number;
    inn: number;
    farm: number;
    innBudget: number;
    merchant: number;
    employers: number;
    households: number;
    sponsoredTotal: number;
    sold: number;
    stockMeal: number;
    stockDrink: number;
    orders: string[];
    hungry: number;
    thirsty: number;
    empty: number;
    minHealth: number;
    depleted: boolean;
  }[] = [];

  for (let d = 0; d < opts.days; d++) {
    const dayNum = d + 1;
    const inDepletion =
      opts.depletionDay !== undefined &&
      dayNum >= opts.depletionDay &&
      dayNum < opts.depletionDay + opts.depletionDays;

    if (opts.depletionDay !== undefined && dayNum === opts.depletionDay) {
      // Simulate real labour interruption + exhausted garden/cistern stores.
      for (const id of suppliers) held.add(id);
      const current = w.state();
      if (current.economy?.provisions) {
        current.economy.provisions.meal = 0;
        current.economy.provisions.drink = 0;
        w.setSnapshot(current);
      }
    } else if (!inDepletion && held.size) {
      held.clear();
    }

    w.served.clear();
    w.distress.clear();

    for (let t = d * day; t < (d + 1) * day; t++) {
      if (t === restartTick) {
        const restored = createWorld(w.checkpoint());
        for (let i = 0; i < 1200; i++) {
          w.tick(t + i);
          restored.tick(t + i);
        }
        assert(
          JSON.stringify(restored.checkpoint().snapshot) === JSON.stringify(w.checkpoint().snapshot),
          'Cold restart snapshot diverged on day ' + dayNum,
        );
        for (const [id, row] of w.saves) {
          assert(
            restored.saves.get(id)?.state === row.state,
            'Cold restart routine diverged for ' + id + ' on day ' + dayNum,
          );
        }
        for (const [id, stats] of w.distress) restored.distress.set(id, stats);
        for (const id of w.served) restored.served.add(id);
        w = restored;
        restartVerified = true;
        t += 1199;
      } else {
        w.tick(t);
      }
    }

    const s = w.state();
    const totalCoins = coins(s);
    assert(totalCoins === 550, `Coin conservation violated on day ${dayNum}: ${totalCoins}`);
    const e = s.economy!;
    const stock = e.provisions!;
    assert(stock.meal >= 0 && stock.meal <= 128, `Meal stock out of bounds on day ${dayNum}: ${stock.meal}`);
    assert(
      stock.drink >= 0 && stock.drink <= 160,
      `Drink stock out of bounds on day ${dayNum}: ${stock.drink}`,
    );

    const funded = e.payroll!.employers.filter((p) => p.funded).length;
    const empSum = e.payroll!.employers.reduce((sum, p) => sum + p.bronze, 0);
    const hhSum = e.households.reduce((sum, h) => sum + h.bronze, 0);
    const sponsoredTotal = e.households.reduce((sum, h) => sum + (h.sponsored ?? 0), 0);
    let hungry = 0;
    let thirsty = 0;
    let empty = 0;
    let minHealth = 1000;
    for (const stats of w.distress.values()) {
      hungry += stats.hungry;
      thirsty += stats.thirsty;
      empty += stats.empty;
      minHealth = Math.min(minHealth, stats.minHealth);
    }
    if (inDepletion) {
      minMealDuringDepletion =
        minMealDuringDepletion === null ? stock.meal : Math.min(minMealDuringDepletion, stock.meal);
      minDrinkDuringDepletion =
        minDrinkDuringDepletion === null ? stock.drink : Math.min(minDrinkDuringDepletion, stock.drink);
      minFundedDuringDepletion =
        minFundedDuringDepletion === null ? funded : Math.min(minFundedDuringDepletion, funded);
    }
    daily.push({
      day: dayNum,
      funded,
      workersActive: w.served.size,
      coins: totalCoins,
      inn: s.fish.accounts[0]!.bronze,
      farm: s.farm.ledger.accounts.find((a) => a.id === 'farm')!.bronze,
      innBudget: s.farm.ledger.accounts[0]!.bronze,
      merchant: e.merchant.accounts[0]!.bronze,
      employers: empSum,
      households: hhSum,
      sponsoredTotal,
      sold: stock.sold,
      stockMeal: stock.meal,
      stockDrink: stock.drink,
      orders: e.orders.map((o) => `${o.business}:${o.item}=${o.budgetBronze}`),
      hungry,
      thirsty,
      empty,
      minHealth,
      depleted: inDepletion,
    });
  }

  assert(restartVerified, 'Restart verification did not run');

  const finalState = w.state();
  const finalEconomy = finalState.economy!;
  const residents = plans.map((p) => {
    const row = [...w.saves.values()].find((r) => r.npcId === p.id)!;
    const { satiety, hydration, health, hygiene } = JSON.parse(row.state).person.levels;
    const id = homes.find((a) => a.runtimeId === String(p.id))!.household;
    const h = finalEconomy.households.find((x) => x.id === id);
    const emp = finalEconomy.payroll!.employers.find((x) => x.role === p.role);
    return {
      role: p.role,
      earned: h?.earned ?? 0,
      spent: h?.spent ?? 0,
      bronze: h?.bronze ?? 0,
      meals: h?.meals ?? 0,
      drinks: h?.drinks ?? 0,
      sponsored: h?.sponsored ?? 0,
      empBronze: emp?.bronze ?? null,
      funded: emp?.funded ?? null,
      satiety,
      hydration,
      health,
      hygiene,
    };
  });

  return {
    map: opts.mapPath ?? 'open-ground',
    days: opts.days,
    restartDay: opts.restartDay,
    restartVerified,
    depletion: opts.depletionDay
      ? {
          startDay: opts.depletionDay,
          durationDays: opts.depletionDays,
          minProvisions:
            minMealDuringDepletion === null || minDrinkDuringDepletion === null
              ? null
              : { meal: minMealDuringDepletion, drink: minDrinkDuringDepletion },
          minFunded: minFundedDuringDepletion,
          finalFunded: daily.at(-1)!.funded,
          finalStock: { meal: daily.at(-1)!.stockMeal, drink: daily.at(-1)!.stockDrink },
        }
      : null,
    daily,
    residents,
  };
}

const isDirect = process.argv[1]?.endsWith('willowharbour-economy-soak.ts');
if (isDirect) {
  const opts = parseArgs(process.argv.slice(2));
  const summary = runEconomySoak(opts);
  if (opts.json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(
      `Willowharbour economy soak · map=${summary.map} · days=${summary.days} · restartDay=${summary.restartDay} (verified=${summary.restartVerified})`,
    );
    if (summary.depletion) {
      console.log('Depletion/recovery:', JSON.stringify(summary.depletion));
    }
    console.log('Day | Fund | Wrk | Inn | Farm | Bud | Mrch | Emp |  HH | Spons | Meal/Drk | Hng/Thr/Emp | MinHP');
    for (const d of summary.daily) {
      if (
        d.day <= 3 ||
        d.day === 7 ||
        d.day === 14 ||
        d.day === 15 ||
        d.day === 21 ||
        d.day === 28 ||
        d.day === summary.days ||
        d.depleted ||
        (opts.depletionDay && Math.abs(d.day - (opts.depletionDay + opts.depletionDays)) <= 2)
      ) {
        console.log(
          `${String(d.day).padStart(3)} | ${String(d.funded).padStart(2)}/13 | ${String(d.workersActive).padStart(3)} | ${String(d.inn).padStart(3)} | ${String(d.farm).padStart(4)} | ${String(d.innBudget).padStart(3)} | ${String(d.merchant).padStart(4)} | ${String(d.employers).padStart(3)} | ${String(d.households).padStart(3)} | ${String(d.sponsoredTotal).padStart(5)} | ${String(d.stockMeal).padStart(3)}/${String(d.stockDrink).padStart(3)}  | ${String(d.hungry).padStart(3)}/${String(d.thirsty).padStart(3)}/${String(d.empty).padStart(3)} | ${String(d.minHealth).padStart(5)}${d.depleted ? ' [DEPLETED]' : ''}`,
        );
      }
    }
    console.log('\nFinal day per-resident:');
    console.log('Role                 | Earn | Spnt | Brz | Meal | Drnk | Spon | Emp | Sat | Hyd |  HP');
    for (const r of summary.residents) {
      console.log(
        `${r.role.padEnd(20)} | ${String(r.earned).padStart(4)} | ${String(r.spent).padStart(4)} | ${String(r.bronze).padStart(3)} | ${String(r.meals).padStart(4)} | ${String(r.drinks).padStart(4)} | ${String(r.sponsored).padStart(4)} | ${String(r.empBronze ?? '-').padStart(3)} | ${String(r.satiety).padStart(3)} | ${String(r.hydration).padStart(3)} | ${String(r.health).padStart(3)}`,
      );
    }
  }
}
