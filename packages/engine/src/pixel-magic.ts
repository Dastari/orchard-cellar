type Point = Readonly<{ x: number; y: number }>;
type Spell = keyof typeof ramps;
export type MagicFrame = Readonly<{
  id: number;
  spell: Spell;
  start: number;
  release?: number;
  impact?: number;
  origin: Point;
  head: Point;
  cells: readonly Point[];
}>;

export const ramps = {
  fire: ['#a52a42', '#ff5323', '#ffaf29', '#fff698'],
  rain: ['#4657a5', '#378fec', '#55e5ff', '#ceffff'],
  wisp: ['#6750be', '#947dff', '#71ffd3', '#f2ffbb'],
} as const;
export type MagicStyle = { budget: number; spread: number; glow: number; palette: Spell };
export const defaults = (palette: Spell): MagicStyle => ({ budget: 96, spread: 100, glow: 70, palette });
const tau = 2 * Math.PI;
const noise = (i: number) => (Math.imul(i ^ 0xa93b, 2654435761) >>> 0) / 4294967296;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Reconstruct any frame from the cast record. Decorative particles share one
 * frame budget. Telegraphs, heads and confirmed contacts stay readable at zero. */
export function paintMagic(
  ctx: CanvasRenderingContext2D,
  casts: readonly MagicFrame[],
  tick: number,
  light: Point | undefined,
  styles: Record<Spell, MagicStyle>,
  budget = 180,
) {
  let count = 0;
  for (const c of casts) {
    const style = styles[c.spell],
      colors = ramps[style.palette];
    const cap = Math.min(300, budget, count + style.budget);
    const spread = style.spread / 100;
    const age = tick - c.start,
      hit = c.impact === undefined ? -1 : tick - c.impact;
    const { x, y } = c.head;
    const pixel = (u: number, v: number, k: number, w = 1, h = w) => {
      ctx.fillStyle = k === 4 ? '#ffffff' : colors[k]!;
      ctx.fillRect(Math.round(u), Math.round(v), w, h);
    };
    const glow = (u: number, v: number, r: number) => {
      if (!style.glow || r < 1) return;
      const g = ctx.createRadialGradient(u, v, 0, u, v, r);
      g.addColorStop(0, colors[2] + 'aa');
      g.addColorStop(1, colors[1] + '00');
      ctx.save();
      ctx.globalAlpha *= style.glow / 100;
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = g;
      ctx.fillRect(u - r, v - r, r * 2, r * 2);
      ctx.restore();
    };
    const ring = (u: number, v: number, r: number, flat: number, k: number, broken = false) => {
      for (let i = 0; i < 96; i++) {
        if (broken && (i + age) % 17 < 4) continue;
        const a = (i * tau) / 96,
          rad = r + (broken ? Math.sin(a * 7 + age) * 1.3 : 0);
        pixel(u + Math.cos(a) * rad, v + Math.sin(a) * rad * flat, k);
      }
    };
    const star = (u: number, v: number, r: number) => {
      pixel(u - r, v, 3, 2 * r + 1, 1);
      pixel(u, v - r, 3, 1, 2 * r + 1);
      pixel(u - 1, v - 1, 4, 3);
    };
    const scatter = (n: number, draw: (i: number, a: number, f: number) => void) => {
      for (let i = 0; i < n && count < cap; i++, count++) draw(i, i * 2.4 + c.id, noise(i + c.id * 71));
    };
    if (c.release === undefined) {
      glow(x, y, 7 + age * 2);
      ring(x, y, 10 - age, 0.72, 1, true);
      scatter(15, (_, a, f) => {
        const r = 3 + (6 - age) * (1 + f * 3) * spread;
        pixel(
          x + Math.cos(a + age * 0.35) * r,
          y + Math.sin(a + age * 0.35) * r,
          f > 0.5 ? 2 : 1,
          f > 0.8 ? 2 : 1,
        );
      });
      if (age > 2) star(x, y, age - 2);
      continue;
    }
    const flight = tick - c.release;
    if (flight < 4) {
      ring(c.origin.x, c.origin.y, 3 + flight * 3, 1, 3, true);
      star(c.origin.x, c.origin.y, 6 - flight);
    }
    if (c.spell === 'wisp') {
      if (!light || hit >= 200) continue;
      ctx.save();
      ctx.globalAlpha *= Math.min(1, (200 - hit) / 20);
      const t = Math.min(1, flight / 10);
      const u = lerp(x, light.x, t),
        v = lerp(y, light.y, t) + Math.sin(hit * 0.25) * 2;
      glow(u, v, 40);
      ring(u, v, 5, 1, 1);
      ring(u, v, 4, 1, 3);
      scatter(12, (_, a, f) => {
        const angle = a + hit * 0.1,
          r = (7 + f * 7) * spread;
        pixel(u + Math.cos(angle) * r, v + Math.sin(angle) * r * 0.65, Math.floor((hit * f) % 4));
      });
      star(u + 4 * Math.cos(hit * 0.15), v + 4 * Math.sin(hit * 0.15), 2);
      ctx.restore();
      continue;
    }
    if (hit < 0) {
      const angle = Math.atan2(y - c.origin.y, x - c.origin.x);
      const dx = Math.cos(angle),
        dy = Math.sin(angle);
      glow(x, y, 19);
      scatter(58, (i, _, f) => {
        const d = Math.min(flight * 12, 36) * ((i / 58 + flight * 0.09) % 1);
        const side = (f - 0.5) * (5 + d * 0.37) * spread + Math.sin(d * 0.4 + flight) * 2;
        pixel(
          x - d * dx - side * dy,
          y - d * dy + side * dx - d * d * 0.005,
          Math.max(0, 2 - Math.floor(d / 12)),
          d < 15 ? 3 : 1,
        );
      });
      for (let i = 10; i >= 0; i--) {
        const r = 1 + Math.floor((10 - i) * 0.45);
        ring(x - i * dx, y - i * dy, r, 1, i > 5 ? 1 : 2);
      }
      star(x, y, 4);
      continue;
    }
    if (c.spell === 'rain') {
      ctx.save();
      ctx.globalAlpha *= Math.min(1, (32 - hit) / 7);
      for (let i = 0; i < 11; i++) {
        const u = x - 24 + i * 5,
          v = y - 36 + Math.sin(i * 8 + hit * 0.2) * 2;
        pixel(u - 4, v, 0, 9, 5);
        pixel(u - 3, v - 3, 1, 7, 5);
        pixel(u - 2, v - 4, 2, 5, 1);
      }
      for (const p of c.cells) {
        const t = (hit + Math.floor(p.x / 16) * 3 + Math.floor(p.y / 16)) % 10;
        if (t > 5) ring(p.x, p.y, t - 4, 0.45, 2);
        else pixel(p.x, p.y - 28 + t * 5, 3, 1, 5);
      }
      scatter(46, (i, _, f) =>
        pixel(x + (f - 0.5) * 52 * spread, y - 31 + ((i * 13 + hit * 5) % 44), (i % 2) + 1, 1, 3),
      );
      ctx.restore();
      continue;
    }
    glow(x, y, Math.max(0, 34 - hit));
    if (hit < 12) {
      const r = 3 + hit * 1.8;
      ring(x, y, r, 1, hit < 6 ? 3 : 1, true);
      ring(x, y, r + 2, 0.48, 2, true);
      if (hit < 5) {
        ring(x, y, r - 1, 1, 4);
        star(x, y, 10 - hit * 2);
      }
    }
    scatter(84, (i, a, f) => {
      const t = hit / (16 + f * 15);
      if (t >= 1) return;
      const r = (5 + f * 25) * spread * (1 - (1 - t) ** 3);
      const u = x + Math.cos(a) * r,
        v = y + Math.sin(a) * r * 0.55 - 40 * t * (1 - t) + 17 * t * t;
      pixel(u, v, Math.floor(3.99 * (1 - t)), t < 0.4 ? 2 : 1, i % 4 === 0 && t < 0.5 ? 4 : 1);
    });
  }
  return count;
}
