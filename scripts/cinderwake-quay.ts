type Put = (name: string, x: number, y: number, frame?: number) => void;
type Test = (x: number, y: number) => boolean;

/** Replace the ordinary paving pass inside this footprint. */
export function onQuay(x: number, y: number) {
  return y >= 200 && y <= 215 && x >= 643 && x <= (y <= 211 ? 658 : 654);
}

export function placeQuay(put: Put) {
  for (let y = 200; y <= 215; y++) {
    const right = y <= 211 ? 658 : 654;
    for (let x = 643; x <= right; x++) {
      if (y === 215 || (y === 211 && x > 654)) put("tile_cf_quay_coping", x, y);
      else if (x === 643 || (x === right && Math.abs(y - 204) > 1))
        put("tile_cf_quay_coping", x, y, x === 643 ? 1 : 2);
      else if ((y === 212 && x >= 650) || (y === 200 && x >= 651 && x <= 653))
        put("tile_cf_quay_stair", x, y);
      else
        put(
          "tile_cf_quay_bond",
          x,
          y,
          (x * 7 + y * 11 + x * y) % 5 === 0 ? 2 : 0,
        );
    }
  }
  for (const [x, y] of [
    [643, 200],
    [658, 200],
    [643, 206],
    [658, 206],
    [643, 210],
    [658, 211],
    [655, 211],
    [649, 212],
    [654, 212],
    [643, 215],
    [647, 215],
    [650, 215],
    [654, 215],
  ] as const)
    put("prop_cf_quay_pile", x, y, y === 215 || y === 211 ? 1 : 0);
  for (const [x, y] of [
    [644, 202],
    [645, 203],
    [657, 208],
    [656, 209],
    [644, 214],
  ] as const)
    put("prop_cf_barrel", x, y);
  for (const [x, y] of [
    [645, 202],
    [646, 202],
    [644, 203],
    [656, 208],
    [657, 209],
    [645, 214],
  ] as const)
    put("prop_cf_quay_freight", x, y);
  put("prop_cf_fishing_dock", 642, 211);
}

/** Crossings are the paved cells that would otherwise be molten. */
export function placeQuayBridges(put: Put, crossing: Test) {
  const bridges: [number, number, number][] = [];
  for (const [west, east, y] of [
    [675, 698, 176],
    [743, 766, 142],
    [743, 766, 160],
    [688, 714, 201],
  ] as const) {
    const span = (x: number) => [-1, 0, 1].some((d) => crossing(x, y + d));
    // The west channel kinks east under the road. Its old centre is dry.
    let a: number = west,
      b: number = east;
    while (a <= east && !span(a)) a++;
    while (b >= west && !span(b)) b--;
    if (a > b) throw Error("No paved channel at row " + y);
    a--;
    b++;
    bridges.push([a, b, y]);
    for (let x = a; x <= b; x++) {
      put("tile_cf_quay_span", x, y, x === a ? 0 : x === b ? 2 : 1);
      for (const dy of [-1, 1]) {
        put("tile_cf_quay_rail", x, y + dy, dy === -1 ? 0 : 1);
        if (x === a || x === b || ((x - a) % 4 === 0 && b - x > 1))
          put("prop_cf_quay_pile", x, y + dy, x === a || x === b ? 1 : 0);
      }
    }
  }
  return bridges;
}

/** free includes the island's route, camp, heat and terrace exclusions. */
export function plantQuayGroves(put: Put, free: Test) {
  let seed = 9163;
  function random() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  const centers: [number, number][] = [];
  const planted = new Set<string>();
  for (let i = 0; i < 1150; i++) {
    const x = 621 + Math.floor(random() * 166),
      y = 61 + Math.floor(random() * 161);
    if (!free(x, y) || centers.some(([a, b]) => Math.hypot(x - a, y - b) < 9))
      continue;
    const kind = centers.length % 6;
    centers.push([x, y]);
    function plant(name: string, a: number, b: number, frame = 0) {
      if (!free(a, b) || planted.has(a + "," + b)) return;
      planted.add(a + "," + b);
      put(name, a, b, frame);
    }
    const native = "prop_cf_cinder_";
    const sign = random() < 0.5 ? -1 : 1;
    if (kind >= 2) plant("prop_cf_quay_crown", x, y - 1);
    plant(
      native +
        (kind === 0
          ? "column_cluster"
          : kind === 1
            ? "detail_blue_crystal_1"
            : "blossom_large"),
      x,
      y,
    );
    if (kind === 1) plant(native + "detail_violet_crystal_2", x + sign, y + 1);
    if (kind >= 2) plant(native + "blossom_small", x + sign * 3, y - 1);
    if (kind === 3 || kind === 5)
      plant(native + "blossom_large", x - sign * 2, y + 2);
    plant(native + "detail_hot_shrub_2", x - sign * 3, y);
    for (let j = 0; j < 5; j++) {
      const a = x + Math.round(random() * 10 - 5),
        b = y + Math.round(random() * 8 - 4);
      if (Math.hypot(x - a, y - b) < 2) continue;
      if (j === 0) plant(native + "detail_dead_shrub_2", a, b);
      else if (j === 1 && kind % 2 === 0)
        plant(native + "detail_blue_crystal_2", a, b);
      else plant("prop_cf_quay_sedge", a, b, j % 2);
    }
  }
  return centers.length;
}
