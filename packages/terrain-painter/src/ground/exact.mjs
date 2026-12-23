/** Sine, cosine, angle and length made only of + - * / and square root. Those are exact by the standard, so every browser and node give the same bits. Math.sin and Math.hypot may not. */
const TAU = 6.283185307179586, HALF = 1.5707963267948966;
export const sin = a => { let x = a / TAU; x = (x - Math.floor(x + .5)) * TAU; if (x > HALF) x = 3.141592653589793 - x; else if (x < -HALF) x = -3.141592653589793 - x; const q = x * x; return x * (1 + q * (-1 / 6 + q * (1 / 120 + q * (-1 / 5040 + q * (1 / 362880 - q / 39916800))))); };
export const cos = a => sin(a + HALF);
export const hypot = (a, b) => Math.sqrt(a * a + b * b);
/** Angle of (x, y), -pi..pi, within 0.0001. */
export const angle = (y, x) => { const a = Math.abs(x), b = Math.abs(y); if (a === 0 && b === 0) return 0; const m = a > b ? b / a : a / b, q = m * m; let r = m * (.999866 + q * (-.3302995 + q * (.180141 + q * (-.085133 + q * .0208351)))); if (b > a) r = HALF - r; if (x < 0) r = 3.141592653589793 - r; return y < 0 ? -r : r; };
/** x * x: engines may round x ** 2 in their own way. */
export const sq = x => x * x;
