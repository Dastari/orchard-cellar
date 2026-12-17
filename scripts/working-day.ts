// Local, turn-based development client. No world connection or wall-clock catch-up.
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import {
  mapDocumentSemanticHash,
  parseMapDocumentV3,
  SIM_STEPS_PER_AUTHORITY_TICK,
  TILE_SIZE_PIXELS,
} from "../packages/sim/src/index.js";
import {
  AUTHORITY_TICKS_PER_DAY,
  clockMinutesAtDayProgress,
} from "../packages/sim/src/time.js";
import {
  applyDelivery,
  createDeliveryLedger,
  type DeliveryCommand,
} from "../packages/sim/src/living/ledger.js";
import { whoCanServe } from "../packages/sim/src/living/shifts.js";
import { cookSupper } from "../packages/sim/src/living/supper.js";
import { planHarbour, ticks } from "./harbour-supper.js";
import { createIslandWalker } from "./native-island-validation.js";

type Plan = ReturnType<typeof planHarbour>;
type Tile = { tileX: number; tileY: number };
const player = "local-player";

const choices = ["take", "delegate", "pass"] as const;
type Choice = (typeof choices)[number];
type Save = {
  key: string;
  tick: number;
  choice: Choice | null;
  delivered: boolean;
};

// The durable facts are the clock and decisions. Rebuild custody from the
// opening stock on every read, never by applying receipts to a saved balance.
export function workingDay(
  { report, roster, registry, town }: Plan,
  stock: Readonly<Record<string, number>>,
) {
  const tired = report.scenarios.find((s) => s.scenario === "tired")!;
  const { start, service, receipt, bids } = tired;
  const { receiving, door, kitchen, approach } = report.paths;
  const home = receipt && approach[receipt.worker];
  if (!receipt || !home || !receiving || !door || !report.travel)
    throw Error("No staffed substitute route");
  const { job, worker, quantity, wage, item, payer, source, destination } =
    receipt;
  const units = stock[item] ?? 0;
  const opening = createDeliveryLedger(
    town.id,
    [
      {
        id: source,
        item,
        units,
        capacity: Math.max(units, quantity),
        blocked: false,
      },
      { id: destination, item, units: 0, capacity: quantity, blocked: false },
    ],
    [
      { id: payer, bronze: town.budgetBronze, carryLimit: 0 },
      ...[worker, player].map((id) => ({
        id,
        bronze: 0,
        carryLimit: quantity,
      })),
    ],
  );
  const staffNames = new Map(
    [...registry.npcs.values()].map((n) => [n.runtimeId, n.displayName]),
  );
  const pickup = start + ticks(home);
  const desk = pickup + ticks(receiving);
  const entrance = desk + ticks(door);
  const arrival = entrance + 1 + ticks(kitchen);
  if (
    arrival !== receipt.tick ||
    !whoCanServe(roster, town.id, source, pickup) ||
    !whoCanServe(roster, town.id, destination, arrival)
  )
    throw Error("Invalid handover schedule");
  const begin = Math.min(start, roster.transitions[0]!.tick);
  const key = createHash("sha256")
    .update(
      JSON.stringify([
        1,
        report.map,
        roster.save.planKey,
        opening,
        receipt,
        bids,
        report.paths,
      ]),
    )
    .digest("hex");
  const initial: Save = { key, tick: begin, choice: null, delivered: false };
  const stops = [start, pickup, desk, entrance, entrance + 1, arrival, service];
  const available = units >= quantity;

  function actions({ tick, choice, delivered }: Save): readonly string[] {
    if (tick === service) return [];
    if (tick === start && !choice) return available ? choices : ["pass"];
    if (choice === "take" && tick === arrival && !delivered) return ["deliver"];
    return ["next", "walk"];
  }

  function advance(save: Save, command: string): Save {
    if (!actions(save).includes(command)) throw Error("Unavailable action");
    if (command === "deliver") return { ...save, delivered: true };
    if (command === "next" || command === "walk") {
      const stop = stops.find((t) => t > save.tick)!;
      return {
        ...save,
        tick: command === "next" ? stop : Math.min(stop, save.tick + 40),
      };
    }
    return { ...save, choice: command as Choice };
  }

  function restore(json: string): Save {
    const s: Save = JSON.parse(json);
    if (
      s?.key !== key ||
      !Number.isSafeInteger(s.tick) ||
      s.tick < begin ||
      s.tick > service ||
      typeof s.delivered !== "boolean" ||
      (s.choice === null
        ? s.tick > start
        : !choices.includes(s.choice) ||
          s.tick < start ||
          (!available && s.choice !== "pass")) ||
      (s.delivered && (s.choice !== "take" || s.tick < arrival)) ||
      (s.choice === "take" && s.tick > arrival && !s.delivered)
    )
      throw Error("Incompatible local save. Use --new to restart.");
    return s;
  }

  function view({ tick, choice, delivered }: Save) {
    let ledger = opening;
    const apply = (at: number, command: DeliveryCommand) => {
      ledger = applyDelivery(ledger, at, command).state;
    };
    const demand = { town: town.id, job };
    const attempt = {
      ...demand,
      generation: 1,
      worker: choice === "take" ? player : worker,
    };
    if (available && tick >= start) {
      apply(start, {
        ...demand,
        kind: "offer",
        request: "offer",
        source,
        destination,
        payer,
        quantity,
        wage,
      });
      if (choice === "pass" && tick === service)
        apply(service, {
          ...demand,
          kind: "cancel",
          generation: 1,
          request: "cancel",
        });
      if (choice === "delegate" || choice === "take") {
        apply(start, {
          ...attempt,
          kind: "claim",
          request: "claim",
          expires: arrival + 1,
        });
        if (tick >= pickup)
          apply(pickup, {
            ...attempt,
            kind: "pickup",
            request: "pickup",
            site: source,
          });
        if (tick >= arrival && (choice === "delegate" || delivered))
          apply(arrival, {
            ...attempt,
            kind: "deliver",
            request: "deliver",
            site: destination,
          });
      }
    }
    const order = ledger.jobs[0];
    const food = order?.receipt
      ? cookSupper(registry, arrival, quantity, tick)
      : { cooked: 0, remaining: 0 };
    const staff = report.staffing.map(({ runtimeId, station, start, end }) => {
      const last = roster.transitions.findLast(
        (t) => t.runtimeId === runtimeId && t.tick <= tick,
      );
      return {
        runtimeId,
        name: staffNames.get(runtimeId),
        station,
        position: last?.position,
        activity:
          tick >= start && tick < end ? "serving" : (last?.kind ?? "home"),
      };
    });
    const on = (path: Tile[], from: number) =>
      path[
        Math.min(
          path.length - 1,
          Math.floor(
            ((tick - from) * SIM_STEPS_PER_AUTHORITY_TICK) / TILE_SIZE_PIXELS,
          ),
        )
      ]!;
    const courier =
      choice && choice !== "pass"
        ? {
            id: attempt.worker,
            indoors: tick > entrance,
            name: choice === "take" ? "You" : tired.selected,
            leg:
              tick < pickup
                ? "to landing"
                : tick < desk
                  ? "to fish desk"
                  : tick < entrance
                    ? "to inn"
                    : tick === entrance
                      ? "at door"
                      : tick < arrival
                        ? "inside inn"
                        : "at kitchen",
            position:
              tick < pickup
                ? on(home!, start)
                : tick < desk
                  ? on(receiving!, pickup)
                  : tick <= entrance
                    ? on(door!, desk)
                    : on(kitchen, entrance + 1),
          }
        : null;
    return {
      staff,
      courier,
      ledger,
      food,
      served: tick === service ? 3 + food.cooked : null,
    };
  }
  return {
    initial,
    restore,
    actions,
    advance,
    view,
    start,
    arrival,
    service,
    bids,
    available,
    quantity,
    wage,
  };
}

function tile(p?: Tile | null) {
  return p ? "(" + p.tileX + ", " + p.tileY + ")" : "";
}

// North is up. Keep interior coordinates separate from the outdoor route.
function routeWindow(plan: Plan, position: Tile, indoors: boolean) {
  const { approach, receiving, door, kitchen } = plan.report.paths;
  const worker = plan.report.scenarios.find((s) => s.scenario === "tired")!
    .receipt!.worker;
  const paths = indoors ? [kitchen] : [approach[worker]!, receiving!, door!];
  const grid = Array.from({ length: 9 }, () => Array<string>(33).fill(" "));
  function mark(p: Tile, symbol: string) {
    const row = grid[4 + p.tileY - position.tileY];
    const x = 16 + p.tileX - position.tileX;
    if (row && x >= 0 && x < row.length) row[x] = symbol;
  }
  for (const path of paths) for (const p of path) mark(p, "·");
  paths.forEach((path, i) => mark(path.at(-1)!, indoors ? "K" : "LFD"[i]!));
  mark(position, "@");
  return grid.map((row) => "│" + row.join("") + "│").join("\n");
}

async function play(file: string) {
  if (!file || file.startsWith("--"))
    throw Error("Usage: tsx scripts/working-day.ts MAP.json [--new]");
  const doc = parseMapDocumentV3(readFileSync(file, "utf8"));
  const plan = planHarbour(
    createIslandWalker(doc).walk,
    mapDocumentSemanticHash(doc),
  );
  const day = workingDay(plan, { raw_fish: 3 });
  const dir = join(homedir(), ".local", "state", "orchard-dev");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "willowharbour-day.json");
  let save =
    process.argv.includes("--new") || !existsSync(path)
      ? day.initial
      : day.restore(readFileSync(path, "utf8"));
  const input = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  console.log(
    "Willowharbour • Local rehearsal • " +
      path +
      "\nNext jumps to a stop. Walk advances up to 40 ticks. Quit saves.",
  );
  function show() {
    writeFileSync(path + "." + process.pid, JSON.stringify(save), {
      mode: 0o600,
    });
    renameSync(path + "." + process.pid, path);
    const { staff, courier, ledger, food, served } = day.view(save);
    const m = clockMinutesAtDayProgress(save.tick / AUTHORITY_TICKS_PER_DAY);
    console.log(
      "\n" +
        Math.floor(m / 60) +
        ":" +
        String(m % 60).padStart(2, "0") +
        " • tick " +
        save.tick,
    );
    for (const s of staff)
      console.log(s.station, s.name, s.activity, tile(s.position));
    if (save.tick === day.start && !save.choice) {
      for (const b of day.bids) console.log(b.name, b.preferred, b.reason);
      console.log(
        day.available
          ? "Take " +
              day.quantity +
              " fish for " +
              day.wage +
              " bronze, delegate to the substitute, or leave the order unfilled."
          : "Insufficient stock.",
      );
    }
    if (courier) {
      console.log(courier.name, courier.leg, tile(courier.position));
      if (!ledger.jobs[0]?.receipt) {
        console.log("@ courier · L landing · F fish desk · D door · K kitchen");
        console.log(routeWindow(plan, courier.position, courier.indoors));
      }
    }
    console.log(
      ledger.jobs[0]?.phase ?? "No order",
      "• landing",
      ledger.bins[0]!.units,
      "• kitchen raw",
      food.remaining,
      "• cooked",
      food.cooked,
    );
    console.log(
      "Bronze",
      ledger.accounts.map((a) => a.id + " " + a.bronze).join(" / "),
    );
    if (served !== null)
      console.log("Supper served " + served + "/6 • missed " + (6 - served));
    console.log([...day.actions(save), "quit"].join(" / "));
  }
  show();
  for await (const line of input) {
    const command = line.trim().toLowerCase();
    if (command === "quit") break;
    if (!day.actions(save).includes(command)) {
      console.log("Choose", day.actions(save));
      continue;
    }
    save = day.advance(save, command);
    show();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await play(process.argv[2]!);
