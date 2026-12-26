/** The sign for hidden and loud (wiki `Roadmap/Stealth and Thievery/Noise and Force`, section 3): a small round glass with a thin bronze rim, and
 * waves on both sides of it for how far one is heard. How many waves there are says it; the gold of the third is only for show. */
export type SignWaves = 0 | 1 | 2 | 3;
/** The box in logical pixels, with room for a mark that goes up and down by one. */
export const NOISE_SIGN_WIDTH = 46, NOISE_SIGN_HEIGHT = 28;

// As the owner saw it on 26 December 2026: bronze and night blue of the Art Bible, and the ink round the eye inside.
const INK = '#0c0f24', BRONZE = ['#7a5628', '#c8a154', '#f8e6ae'] as const, GLASS = ['#10142e', '#1b2650', '#26356a'] as const;
const WAVES = ['#9cc4dc', '#cfe6f2', '#fffaee'] as const, LOUD = '#edc463';
/** In half pixels, two dots to the pixel, as the icons are drawn. */
const RADIUS = 22, HALF_WIDTH = NOISE_SIGN_WIDTH, HALF_HEIGHT = NOISE_SIGN_HEIGHT;

function waveAt(x: number, y: number, waves: SignWaves): string | null {
  const away = Math.hypot(x, y), turn = Math.abs(Math.atan2(y, Math.abs(x))) * 180 / Math.PI;
  for (let wave = 0; wave < waves; wave += 1) if (turn < 30 + wave * 3 && Math.abs(away - 28 - wave * 7) < 1.35) return waves === 3 ? LOUD : WAVES[wave]!;
  return null;
}
function glassAt(x: number, y: number, away: number): string {
  if (away > RADIUS - 1.2 || away <= RADIUS - 4.4 && away > RADIUS - 5.4) return INK;
  if (away <= RADIUS - 5.4) return x + y < -15 ? GLASS[2] : x + y < 4 ? GLASS[1] : GLASS[0];
  // The rim is lit from the upper left, brightest along its ridge.
  const light = (-x - y) / away, edge = away > RADIUS - 2.2 || away < RADIUS - 3.6;
  return edge ? BRONZE[light > .2 ? 1 : 0] : BRONZE[light > .9 ? 2 : light > -.2 ? 1 : 0];
}
function inkAt(x: number, y: number, waves: SignWaves): string | null {
  const away = Math.hypot(x, y);
  if (away < RADIUS) return glassAt(x, y, away);
  const wave = waveAt(x, y, waves);
  if (wave !== null) return wave;
  return ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).some(([dx, dy]) => Math.hypot(x + dx, y + dy) >= RADIUS && waveAt(x + dx, y + dy, waves) !== null) ? INK : null;
}

interface Run { readonly x: number; readonly y: number; readonly length: number; readonly ink: string }
const drawn = new Map<SignWaves, readonly Run[]>();
/** The sign as rows of dots, worked out once for each number of waves. */
export function noiseSignRuns(waves: SignWaves): readonly Run[] {
  let runs = drawn.get(waves);
  if (runs === undefined) {
    const found: Run[] = [];
    for (let y = -HALF_HEIGHT; y < HALF_HEIGHT; y += 1) for (let x = -HALF_WIDTH; x < HALF_WIDTH;) {
      const ink = inkAt(x + .5, y + .5, waves), from = x;
      do x += 1; while (x < HALF_WIDTH && inkAt(x + .5, y + .5, waves) === ink);
      if (ink !== null) found.push({ x: from, y, length: x - from, ink });
    }
    drawn.set(waves, runs = found);
  }
  return runs;
}
export function paintNoiseSign(context: CanvasRenderingContext2D, centerX: number, centerY: number, waves: SignWaves): void {
  for (const { x, y, length, ink } of noiseSignRuns(waves)) { context.fillStyle = ink; context.fillRect(centerX + x / 2, centerY + y / 2, length / 2, .5); }
}
