import { cartRun, type CartJob, type CartState } from "./cart.js";
import { rectangle, surveyCart, type Tile, type Clearance } from "./survey.js";
import {
  applyDelivery,
  createDeliveryLedger,
  type DeliveryLedger,
} from "./ledger.js";
export type { CartJob, DeliveryLedger };

// Revision 15 alignments. Geometry is shared with the survey tool. Authority
// tests actual paving, grade, solids and moving occupants before each step.
const clear = () => undefined;
export const roads = [
  surveyCart(
    [
      [110, 444],
      [110, 438],
      [113, 438],
      [113, 430],
      [149, 430],
      [149, 434],
      [153, 434],
      [153, 446],
    ],
    clear,
  ),
  surveyCart(
    [
      [153, 443],
      [153, 434],
      [149, 434],
      [149, 423],
      [152, 423],
      [152, 420],
      [155, 420],
      [155, 415],
      [197, 415],
      [197, 407],
      [201, 407],
    ],
    clear,
  ),
] as const;
const team = "bramble:willow-cart";
export function freightLedger(item: string, quantity: number) {
  return createDeliveryLedger(
    "willowharbour",
    ["stable", "packing", "freight"].map((id) => ({
      id,
      item,
      units: id === "stable" ? quantity : 0,
      capacity: quantity,
      blocked: false,
    })),
    [
      { id: "yard", bronze: 0, carryLimit: 0, municipalFleet: true },
      { id: team, bronze: 0, carryLimit: quantity },
    ],
  );
}
export interface Freight {
  state: CartState;
  stage: "outbound" | "turn" | "back" | "returning" | "idle";
  leg: 0 | 1;
}
export interface StepFreightOptions {
  siteCheck?: (site: string) => string | undefined;
}
export interface CancelFreightResult {
  vehicle: Freight;
  ledger: DeliveryLedger;
  status: "cancelled" | "returning" | "already_idle";
}
export function dispatchFreight(
  job: CartJob,
  ledger: DeliveryLedger,
  tick: number,
  quantity: number,
) {
  const leg = job.fromId === "stable" ? 0 : 1;
  if (
    job.townId !== "willowharbour" ||
    job.fromId !== ["stable", "packing"][leg] ||
    job.toId !== ["packing", "freight"][leg] ||
    ledger.jobs.some((j) => j.id === job.jobId)
  )
    throw Error("Invalid freight leg");
  const state = cartRun(job, roads[leg], tick).initial;
  const base = { town: job.townId, job: job.jobId };
  const offered = applyDelivery(ledger, tick, {
    ...base,
    kind: "offer",
    request: job.jobId + "/offer",
    payer: "yard",
    source: job.fromId,
    destination: job.toId,
    quantity,
    wage: 0,
  });
  const assigned = applyDelivery(offered.state, tick, {
    ...base,
    kind: "claim",
    request: job.jobId + "/claim",
    worker: team,
    generation: 1,
    expires: Number.MAX_SAFE_INTEGER,
  });
  return {
    vehicle: { state, leg, stage: "outbound" } as Freight,
    ledger: assigned.state,
  };
}
export function freightReceipt(ledger: DeliveryLedger, job: CartJob) {
  const receipt = ledger.jobs.find((j) => j.id === job.jobId)?.receipt;
  return receipt?.town === job.townId &&
    receipt.source === job.fromId &&
    receipt.destination === job.toId
    ? receipt
    : null;
}

// Back into the wide bay, lead the unhitched horse west, shunt the
// empty wagon south by hand, then lead Bramble to the north shafts.
const turn: readonly (readonly [number, number, number, number])[] = [
  [153, 443, 153, 446],
  [153, 440, 153, 443],
  [153, 440, 150, 443],
  [153, 440, 150, 440],
  [153, 443, 150, 440],
  [153, 443, 153, 440],
];
const turnEnd = (turn.length - 1) * 24;
type Frame = ReturnType<ReturnType<typeof cartRun>["sample"]>;
function yardFrame(frame: Frame, p: number): Frame {
  const i = Math.min(turn.length - 2, Math.floor(p / 24)),
    a = turn[i]!,
    b = turn[i + 1]!;
  const offset = (k: number) => b[k]! - a[k]!;
  const pixel = (k: number) => 16 * (1 + a[k]! + offset(k) * (p / 24 - i));
  const cart: Tile = [pixel(0), pixel(1)],
    horse: Tile = [pixel(2), pixel(3)];
  const cells = ([x, y]: Tile) =>
    rectangle([
      [Math.floor(x / 16) - 1, Math.floor(y / 16) - 1],
      [Math.ceil(x / 16) - 1, Math.ceil(y / 16) - 1],
    ]);
  return {
    ...frame,
    cart,
    horse,
    dx: Math.sign(offset(2)),
    dy: Math.sign(offset(3)),
    wheel: p * 2,
    hitch: Math.max(0, 1 - p / 24),
    reserved: [...cells(cart), ...cells(horse), [152, 444]],
    rolling: Boolean(offset(2) || offset(3)),
  };
}
export function freightFrame({ state, stage, leg }: Freight) {
  const run = cartRun(state.job, roads[leg]);
  const frame =
    stage === "turn"
      ? yardFrame(run.sample({ ...state, progress: run.end }), state.progress)
      : run.sample(state);
  return {
    ...frame,
    empty:
      stage === "idle" || stage === "back" || (stage === "turn" && leg === 1),
    rolling: frame.rolling && !state.obstruction,
  };
}
export const parked: Freight = {
  stage: "idle",
  leg: 0,
  state: cartRun(
    {
      townId: "willowharbour",
      jobId: "parked",
      lotId: "none",
      fromId: "stable",
      toId: "packing",
    },
    roads[0],
  ).initial,
};

function startPackingReturn(
  job: CartJob,
  ledger: DeliveryLedger,
  tick: number,
  quantity: number,
): { vehicle: Freight; ledger: DeliveryLedger } {
  const returnJob: CartJob = {
    ...job,
    jobId: job.jobId + "/return",
    fromId: "packing",
    toId: "stable",
  };
  const base = { town: returnJob.townId, job: returnJob.jobId };
  const offered = applyDelivery(ledger, tick, {
    ...base,
    kind: "offer",
    request: returnJob.jobId + "/offer",
    payer: "yard",
    source: "packing",
    destination: "stable",
    quantity,
    wage: 0,
  });
  const claimed = applyDelivery(offered.state, tick, {
    ...base,
    kind: "claim",
    request: returnJob.jobId + "/claim",
    worker: team,
    generation: 1,
    expires: Number.MAX_SAFE_INTEGER,
  });
  const picked = applyDelivery(claimed.state, tick, {
    ...base,
    kind: "pickup",
    request: returnJob.jobId + "/pickup",
    site: "packing",
    worker: team,
    generation: 1,
  });
  return {
    vehicle: {
      stage: "returning",
      leg: 0,
      state: {
        job: returnJob,
        tick,
        progress: cartRun(returnJob, roads[0]).end,
        obstruction: null,
      },
    },
    ledger: picked.state,
  };
}

/** Cancel an active cart dispatch before delivery to the freight quay.
 * Pre-pickup cancellations abort immediately; loaded carts reverse back to origin. */
export function cancelFreight(
  vehicle: Freight,
  ledger: DeliveryLedger,
  tick: number,
): CancelFreightResult {
  const { stage, leg, state } = vehicle;
  const { job } = state;
  if (stage === "idle") {
    return { vehicle, ledger, status: "already_idle" };
  }
  if (stage === "returning") {
    return { vehicle, ledger, status: "returning" };
  }
  if (stage === "back" || (stage === "turn" && leg === 1)) {
    throw Error("freight_already_delivered");
  }
  const active = ledger.jobs.find((j) => j.id === job.jobId);
  if (stage === "turn" && leg === 0) {
    const first = freightReceipt(ledger, job);
    if (!first) throw Error("freight_unavailable");
    const ret = startPackingReturn(job, ledger, tick, first.quantity);
    return { ...ret, status: "returning" };
  }
  if (!active) throw Error("freight_unavailable");
  const cancelled = applyDelivery(ledger, tick, {
    town: job.townId,
    job: job.jobId,
    kind: "cancel",
    generation: active.generation,
    request: job.jobId + "/cancel",
  }).state;
  if (active.phase === "assigned") {
    if (leg === 0) {
      return { vehicle: parked, ledger: cancelled, status: "cancelled" };
    }
    const ret = startPackingReturn(job, cancelled, tick, active.quantity);
    return { ...ret, status: "returning" };
  }
  if (active.phase === "carrying") {
    return {
      vehicle: {
        ...vehicle,
        stage: "returning",
        state: { ...state, tick, obstruction: null },
      },
      ledger: cancelled,
      status: "returning",
    };
  }
  throw Error("freight_already_delivered");
}

export function stepFreight(
  vehicle: Freight,
  ledger: DeliveryLedger,
  tick: number,
  check: Clearance,
  options?: StepFreightOptions,
) {
  const { state, stage, leg } = vehicle,
    { job } = state;
  if (stage === "idle" || tick <= state.tick) return { vehicle, ledger };
  const run = cartRun(job, roads[leg]);
  const blocked = (obstruction: string) => ({
    vehicle: { ...vehicle, state: { ...state, tick, obstruction } },
    ledger,
  });
  const siteBlocked = (site: string) =>
    ledger.bins.find((b) => b.id === site)?.blocked
      ? "depot"
      : options?.siteCheck?.(site);
  const reverse =
    stage === "back" || stage === "returning" || (stage === "turn" && leg === 1);
  const progress = state.progress + (reverse ? -1 : 1);
  const next: Freight = {
    ...vehicle,
    state: { ...state, tick, progress, obstruction: null },
  };
  for (const tile of freightFrame(vehicle).reserved) {
    const reason = check(tile);
    if (reason) return blocked(reason);
  }
  if (stage === "returning") {
    for (const tile of freightFrame(next).reserved) {
      const reason = check(tile);
      if (reason) return blocked(reason);
    }
    if (progress <= 0) {
      const active = ledger.jobs.find((j) => j.id === job.jobId);
      if (!active) throw Error("freight_unavailable");
      const targetSite = leg === 1 ? "packing" : "stable";
      const depotReason = siteBlocked(targetSite);
      if (depotReason) return blocked(depotReason);
      const kind = active.phase === "returning" ? "return" : "deliver";
      const updated = applyDelivery(ledger, tick, {
        kind,
        site: targetSite,
        request: job.jobId + "/" + kind,
        town: job.townId,
        job: job.jobId,
        generation: active.generation,
        worker: team,
      }).state;
      if (leg === 1) {
        return startPackingReturn(job, updated, tick, active.quantity);
      }
      return { vehicle: parked, ledger: updated };
    }
  } else if (stage === "turn") {
    for (const tile of freightFrame(next).reserved) {
      const reason = check(tile);
      if (reason) return blocked(reason);
    }
    if (reverse && progress === 0)
      return { vehicle: backwards(vehicle, 0, tick), ledger };
    if (!reverse && progress === turnEnd) {
      if (
        ledger.bins.some(
          (bin) =>
            bin.blocked && (bin.id === "packing" || bin.id === "freight"),
        )
      )
        return blocked("depot");
      const first = freightReceipt(ledger, job)!;
      return dispatchFreight(
        {
          ...job,
          jobId: job.jobId + "/freight",
          fromId: "packing",
          toId: "freight",
        },
        ledger,
        tick,
        first.quantity,
      );
    }
  } else if (stage === "back") {
    if (progress === 0)
      return {
        vehicle:
          leg === 1
            ? {
                ...next,
                stage: "turn" as const,
                state: { ...next.state, progress: turnEnd },
              }
            : parked,
        ledger,
      };
    for (const tile of freightFrame(next).reserved) {
      const reason = check(tile);
      if (reason) return blocked(reason);
    }
  } else {
    const result = run.advance(state, state.tick + 1, clear);
    next.state = { ...result.state, tick };
    const pickup =
      run.sample(state).custody !== run.sample(next.state).custody &&
      !result.receipt;
    if (pickup || result.receipt) {
      const kind = pickup ? "pickup" : "deliver",
        site = pickup ? job.fromId : job.toId;
      const depotReason = siteBlocked(site);
      if (depotReason) return blocked(depotReason);
      ledger = applyDelivery(ledger, tick, {
        kind,
        site,
        request: job.jobId + "/" + kind,
        town: job.townId,
        job: job.jobId,
        generation: 1,
        worker: team,
      }).state;
      if (result.receipt) {
        if (leg === 1) return { vehicle: backwards(vehicle, 1, tick), ledger };
        next.stage = "turn";
        next.state.progress = 0;
      }
    }
  }
  return { vehicle: next, ledger };
}
function backwards(vehicle: Freight, leg: 0 | 1, tick: number): Freight {
  return {
    stage: "back",
    leg,
    state: {
      ...vehicle.state,
      tick,
      progress: cartRun(vehicle.state.job, roads[leg]).end,
      obstruction: null,
    },
  };
}

// Keep the approach clear for a pedestrian already blocking the next
// sweep. At an exact waypoint only the current pose belongs to the rig.
export function occupiedFreight(vehicle: Freight) {
  const f = freightFrame(vehicle);
  if (vehicle.stage === "turn") return f.reserved;
  const distance = f.wheel / 16;
  const poses = roads[vehicle.leg].poses;
  return [
    ...poses[Math.floor(distance)]!.swept,
    ...(distance % 1 ? poses[Math.ceil(distance)]!.swept : []),
  ];
}

export * from "./warehouse.js";
export * from "./transport.js";
