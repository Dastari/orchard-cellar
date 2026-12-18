type Point = readonly [number, number];
type Frame = {
  cart: Point;
  horse: Point;
  dx: number;
  dy: number;
  rolling: boolean;
  wheel: number;
  hitch: number;
  load: number;
  unload: number;
  empty?: boolean;
  pickup: Point;
  drop: Point;
};
type Horse = {
  frames: { mount: string[][] };
  sourcePalette: Record<string, string>;
};
type Paint = Pick<CanvasRenderingContext2D, "fillRect" | "fillStyle">;

// World pixels, 16 px per tile. Supply horse_cf_bramble.sprite.json.
export function paintCart(ctx: Paint, f: Frame, art: Horse) {
  const [x, y] = f.cart,
    [a, b] = f.horse;
  const ink = "#311e28",
    wood = "#995333",
    sun = "#efad5e",
    iron = "#52505d",
    brass = "#ffd67b";
  function box(x: number, y: number, w: number, h: number, c: string) {
    ctx.fillStyle = c;
    ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }
  function line(
    x: number,
    y: number,
    u: number,
    v: number,
    c: string,
    size = 1,
  ) {
    const n = Math.max(
      1,
      Math.ceil(Math.max(Math.abs(u - x), Math.abs(v - y))),
    );
    for (let i = 0; i <= n; i++)
      box(x + ((u - x) * i) / n, y + ((v - y) * i) / n, size, size, c);
  }
  const horizontal = Math.abs(a - x) > Math.abs(b - y);
  const width = horizontal ? 26 : 20;
  function wheel(cx: number, cy: number) {
    if (!horizontal) {
      box(cx - 2, cy - 7, 5, 14, ink);
      box(cx - 1, cy - 6, 3, 11, iron);
      for (let k = 0; k < 3; k++)
        box(cx - 1, cy - 6 + k * 4 + (f.wheel % 4), 3, 1, "#958579");
      return;
    }
    for (let j = -6; j <= 6; j++)
      for (let i = -6; i <= 6; i++) {
        const r = i * i + j * j;
        if (r <= 42)
          box(cx + i, cy + j, 1, 1, r > 30 ? ink : r > 19 ? wood : "#533338");
      }
    for (let i = 0; i < 3; i++) {
      const angle = (i * Math.PI) / 3 + (f.wheel / 6) * Math.sign(a - x);
      const u = 5 * Math.cos(angle),
        v = 5 * Math.sin(angle);
      line(cx - u, cy - v, cx + u, cy + v, sun);
    }
    box(cx - 2, cy - 2, 5, 5, ink);
    box(cx - 1, cy - 1, 3, 3, brass);
  }
  function crate(cx: number, cy: number) {
    box(cx - 6, cy - 11, 12, 12, ink);
    box(cx - 5, cy - 10, 10, 10, "#b46a39");
    box(cx - 5, cy - 10, 10, 3, brass);
    for (const i of [-5, 3]) box(cx + i, cy - 7, 2, 7, sun);
    line(cx - 4, cy - 1, cx + 4, cy - 7, sun);
    box(cx - 2, cy - 10, 3, 5, "#418383");
  }
  function horse() {
    const index = f.rolling
      ? (f.dx ? 6 : f.dy > 0 ? 12 : 18) + (Math.floor(f.wheel / 4) % 6)
      : f.dx
        ? 0
        : f.dy > 0
          ? 2
          : 4;
    art.frames.mount[index]!.forEach((row, j) => {
      for (let i = 0; i < 32; i++)
        if (row[i] !== ".")
          box(
            a + (f.dx > 0 ? 31 - i : i) - 16,
            b + j - 24,
            1,
            1,
            art.sourcePalette[row[i]!]!,
          );
    });
    if (f.hitch > 0) {
      if (f.dx) {
        box(a + f.dx * 4 - 1, b - 11, 3, 9, ink);
        box(a + f.dx * 4, b - 10, 1, 7, sun);
      } else {
        box(a - 6, b - 10, 13, 3, ink);
        box(a - 5, b - 9, 11, 1, sun);
      }
    }
  }
  function shaft(side: number) {
    const u = x + (horizontal ? 0 : side * 7),
      v = y - 6 + (horizontal ? side * 4 : 0);
    const tx = a - f.dx * 3 + (f.dy ? side * 6 : 0),
      ty = b - 6 + (f.dx ? side * 3 : 0);
    const ex = u + (tx - u) * f.hitch,
      ey = v + (ty - v) * f.hitch;
    line(u, v, ex, ey, ink, 3);
    line(u + 1, v + 1, ex + 1, ey + 1, sun);
    box(ex, ey, 3, 2, brass);
  }
  box(x - width / 2, y - 3, width, 10, "#24162955");
  if (b < y) horse();
  shaft(-1);
  shaft(1);
  if (b >= y) horse();
  const left = x - width / 2;
  box(left, y - 16, width, 18, ink);
  for (let j = 0; j < 4; j++) box(left + 1, y - 15 + j * 3, width - 2, 2, wood);
  box(left + 1, y - 16, width - 2, 1, sun);
  const lift = f.load - f.unload;
  const cx = x + (f.pickup[0] - x) * (1 - f.load) + (f.drop[0] - x) * f.unload,
    cy =
      y +
      (f.pickup[1] - y) * (1 - f.load) -
      9 * lift +
      (f.drop[1] - y) * f.unload -
      8 * Math.sin(Math.PI * lift);
  function cargo() {
    if (f.empty) return;
    const spread = 5 * lift;
    crate(cx - spread, cy - 11 + 5 * lift);
    crate(cx + spread, cy);
  }
  if (f.unload < 0.5 && f.load >= 0.5) cargo();
  box(left, y - 9, width, 10, ink);
  for (let j = 0; j < 2; j++) {
    box(left + 1, y - 8 + j * 4, width - 2, 3, wood);
    box(left + 1, y - 8 + j * 4, width - 2, 1, sun);
  }
  for (const i of [left + 2, left + width - 5]) {
    box(i, y - 10, 3, 11, iron);
    box(i + 1, y - 8, 1, 1, brass);
  }
  if (horizontal) wheel(x, y);
  else for (const i of [-12, 12]) wheel(x + i, y);
  if (f.unload >= 0.5 || f.load < 0.5) cargo();
}
