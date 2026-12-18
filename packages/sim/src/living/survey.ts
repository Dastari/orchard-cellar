export type Tile = readonly [number, number];
const key = ([x, y]: Tile) => x + "," + y;
export type Clearance = (tile: Tile) => string | undefined;

// Tile pairs are NW corners. Two 2x2 envelopes follow the same track
// three steps apart. The two intermediate samples reserve the drawbar.
// Reserve the entire rectangle at each bend, including the inside cut.
// This is a discrete clearance envelope, not continuous steering physics.
export function rectangle(points: readonly Tile[]) {
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  const tiles: Tile[] = [];
  for (let y = Math.min(...ys); y <= Math.max(...ys) + 1; y++)
    for (let x = Math.min(...xs); x <= Math.max(...xs) + 1; x++)
      tiles.push([x, y]);
  return tiles;
}
export function track(via: readonly Tile[]) {
  if (via.some((p) => !p.every(Number.isSafeInteger)))
    throw Error("Invalid tile");
  const points: Tile[] = [];
  let previous: Tile = [0, 0];
  for (let i = 1; i < via.length; i++) {
    let [x, y] = via[i - 1]!;
    const [u, v] = via[i]!,
      dx = Math.sign(u - x),
      dy = Math.sign(v - y);
    const length = Math.abs(u - x) + Math.abs(v - y);
    if (
      dx * dy ||
      length < 2 ||
      dx * previous[0] + dy * previous[1] < 0 ||
      ((i === 1 || i === via.length - 1) && length < 3)
    )
      throw Error("Invalid cart alignment");
    previous = [dx, dy];
    for (; x !== u || y !== v; x += dx, y += dy) points.push([x, y]);
  }
  if (!points.length) throw Error("Missing cart alignment");
  points.push(via[via.length - 1]!);
  return points;
}

export function surveyCart(via: readonly Tile[], check: Clearance) {
  const path = track(via);
  const obstructions = new Map<string, { tile: Tile; reason: string }>();
  const poses = [];
  let stopped = false;
  for (let i = 3; i < path.length; i++) {
    const cart = path[i - 3]!,
      hitch = [path[i - 2]!, path[i - 1]!],
      horse = path[i]!;
    const swept = rectangle([cart, ...hitch, horse]);
    for (const tile of swept) {
      const reason = check(tile);
      if (reason) {
        obstructions.set(key(tile), { tile, reason });
        stopped = true;
      }
    }
    // Continue measuring the proposed alignment but never replay past a refusal.
    if (!stopped) poses.push({ cart, hitch, horse, swept });
  }
  const last = poses[poses.length - 1];
  let unload: { worker: Tile; load: Tile } | undefined;
  if (last && !stopped) {
    const [x, y] = last.cart;
    const horizontal = last.horse[1] === y;
    // Reserve adjacent standing and set-down cells alongside the load.
    for (const side of [-1, 2]) {
      const a: Tile = horizontal ? [x, y + side] : [x + side, y];
      const b: Tile = horizontal ? [x + 1, y + side] : [x + side, y + 1];
      if (!check(a) && !check(b)) {
        unload = { worker: a, load: b };
        break;
      }
    }
  }
  return {
    via,
    poses,
    obstructions: [...obstructions.values()],
    unload,
    status: stopped ? "blocked" : unload ? "delivered" : "no-unload",
  };
}
