// Structural input from surveyCart. Keep offline navigation and Node out of the sim.
export type CartTile = readonly [number, number];
type Tile = CartTile;
export type CartPose = {
  cart: Tile;
  horse: Tile;
  hitch: readonly Tile[];
  swept: readonly Tile[];
};
type Pose = CartPose;
export type CartSurvey = {
  status: string;
  poses: readonly Pose[];
  unload: { worker: Tile; load: Tile } | undefined;
};
type Survey = CartSurvey;
export type CartJob = {
  townId: string;
  jobId: string;
  lotId: string;
  fromId: string;
  toId: string;
};
export type CartState = {
  job: CartJob;
  tick: number;
  progress: number;
  obstruction: string | null;
};
export type CartReceipt = CartJob & { tick: number; load: Tile };
export const CART_SERVICE_TICKS = 16;
export const CART_STRIDE_TICKS = 8;
const service = CART_SERVICE_TICKS,
  stride = CART_STRIDE_TICKS;
export function cartRun(job: CartJob, route: Survey, startTick = 0) {
  const { poses } = route;
  if (route.status !== "delivered" || !poses.length || !route.unload)
    throw Error("Incomplete cart survey");
  if (
    !Number.isSafeInteger(startTick) ||
    Object.values(job).some((id) => !id.trim()) ||
    job.fromId === job.toId
  )
    throw Error("Invalid cart dispatch");
  const unload = route.unload;
  // Both Willowharbour dispatches face north. Packing reuses the previous set-down.
  const [sx, sy] = poses[0]!.cart;
  const pickup: Tile = [sx - 1, sy + 1];
  const arrival = 2 * service + (poses.length - 1) * stride,
    end = arrival + service;
  const initial: CartState = {
    job,
    tick: startTick,
    progress: 0,
    obstruction: null,
  };
  function sample({ progress: p, obstruction }: CartState) {
    const distance = Math.min(
      poses.length - 1,
      Math.max(0, (p - 2 * service) / stride),
    );
    const i = Math.floor(distance),
      pose = poses[i]!,
      next = poses[i + 1] ?? pose;
    const phase =
      p < service
        ? "hitch"
        : p < 2 * service
          ? "load"
          : p < arrival
            ? "travel"
            : p < end
              ? "unload"
              : "delivered";
    function centre(a: Tile, b: Tile): Tile {
      return [0, 1].map((k) =>
        Math.round(16 * (1 + a[k]! + (b[k]! - a[k]!) * (distance - i))),
      ) as [number, number];
    }
    const [x, y] = next.horse,
      [u, v] = next.hitch[1]!;
    const cart = centre(pose.cart, next.cart),
      horse = centre(pose.horse, next.horse);
    return {
      phase,
      cart,
      horse,
      dx: x - u,
      dy: y - v,
      rolling: phase === "travel" && !obstruction,
      wheel: distance * 16,
      hitch: Math.min(1, p / service),
      load: Math.min(1, Math.max(0, (p - service) / service)),
      unload: Math.max(0, (p - arrival) / service),
      pickup: [pickup[0] * 16 + 8, pickup[1] * 16 + 8] as Tile,
      drop: [unload.load[0] * 16 + 8, unload.load[1] * 16 + 8] as Tile,
      custody: p < 2 * service ? job.fromId : p < end ? "cart" : job.toId,
      reserved: [
        ...pose.swept,
        ...(p < 2 * service ? [pickup, [sx - 1, sy] as Tile] : []),
        ...(phase === "travel" ? next.swept : []),
        ...(phase === "unload" ? [unload.worker, unload.load] : []),
      ],
    };
  }
  // Call once per world tick. Ignore duplicate inputs and never catch up through a block.
  function advance(
    state: CartState,
    tick: number,
    check: (tile: Tile) => string | undefined,
  ) {
    if (
      state.job.jobId !== job.jobId ||
      state.job.townId !== job.townId ||
      state.job.lotId !== job.lotId ||
      state.job.fromId !== job.fromId ||
      state.job.toId !== job.toId
    )
      throw Error("Mismatched cart dispatch");
    if (tick <= state.tick || state.progress === end) return { state };
    if (tick !== state.tick + 1) throw Error("Missing cart tick");
    for (const tile of sample(state).reserved) {
      const obstruction = check(tile);
      if (obstruction) return { state: { ...state, tick, obstruction } };
    }
    const progress = state.progress + 1;
    const next = { ...state, tick, progress, obstruction: null };
    return {
      state: next,
      receipt:
        progress === end ? { ...job, tick, load: unload.load } : undefined,
    };
  }
  // Reverse one tick toward origin for cancelled/returning loads, checking
  // clearance on both current and target footprints without skipping blocks.
  function retreat(
    state: CartState,
    tick: number,
    check: (tile: Tile) => string | undefined,
  ) {
    if (
      state.job.jobId !== job.jobId ||
      state.job.townId !== job.townId ||
      state.job.lotId !== job.lotId ||
      state.job.fromId !== job.fromId ||
      state.job.toId !== job.toId
    )
      throw Error("Mismatched cart dispatch");
    if (tick <= state.tick) return { state, returned: state.progress === 0 };
    if (state.progress <= 0) {
      return {
        state: { ...state, tick, progress: 0, obstruction: null },
        returned: true,
      };
    }
    const targetProgress = state.progress - 1;
    const candidate: CartState = {
      ...state,
      tick,
      progress: targetProgress,
      obstruction: null,
    };
    for (const tile of [
      ...sample(state).reserved,
      ...sample(candidate).reserved,
    ]) {
      const obstruction = check(tile);
      if (obstruction) {
        return {
          state: { ...state, tick, obstruction },
          returned: false,
        };
      }
    }
    return { state: candidate, returned: targetProgress === 0 };
  }
  return { initial, advance, retreat, sample, end };
}
export type CartFrame = ReturnType<ReturnType<typeof cartRun>["sample"]>;
