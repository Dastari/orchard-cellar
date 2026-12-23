let ambientRed = -1, ambientBlue = -1;
let table: Uint8Array | null = null;

/** How much of a blue night may remain where a light throws this much red, or null when
 * the ambient light is not blue. The colour channels combine by their maximum, so the blue
 * of the moon used to survive in the middle of a lamp's pool: the lamp then looked white,
 * and water beside it teal. Lamplight outshines the moon instead. One table serves both
 * lighting models, and it changes only with the ambient colour. */
export function moonBlueUnderLamps(red: number, blue: number): Uint8Array | null {
  if (red === ambientRed && blue === ambientBlue) return table;
  ambientRed = red; ambientBlue = blue;
  if (blue <= red) return table = null;
  table = new Uint8Array(256);
  const rest = red * 0.8;
  for (let light = 0; light < 256; light += 1) {
    // The blue waits until the lamp is clearly the brighter of the two, or a dark ring shows around every pool.
    const t = Math.max(0, Math.min(1, (light - red - 24) / 130));
    table[light] = Math.round(blue - (blue - rest) * t * t * (3 - 2 * t));
  }
  return table;
}
