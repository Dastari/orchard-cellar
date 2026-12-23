/** How a standing piece hides somebody behind it, and how it lets them show. The walking checks of `packages/tools` ask the same functions. */
/** The solid pixels of a picture, one byte each; its shadow is none. */
export interface Silhouette { readonly width: number; readonly height: number; readonly anchor: readonly [number, number]; readonly solid: Uint8Array }
/** A person as they are drawn: a box that ends at their soles, `sole` pixels above their foot line. The feet that walk are its lowest six rows. */
export const PERSON = { width: 12, height: 20, sole: 6 } as const;
/** How much of somebody a picture covers, 0 to 1, whose foot is (dx, dy) from the point it is anchored by and `behind` from its foot line, less than 0 when they stand behind it. */
export function coveredShare({ width, height, anchor, solid }: Silhouette, dx: number, dy: number, behind = dy): number {
  if (behind >= 0) return 0;
  const left = Math.round(dx + anchor[0]) - PERSON.width / 2, top = Math.round(dy + anchor[1]) - PERSON.sole - PERSON.height;
  let covered = 0;
  for (let y = Math.max(0, top); y < Math.min(height, top + PERSON.height); y++)
    for (let x = Math.max(0, left); x < Math.min(width, left + PERSON.width); x++) covered += solid[y * width + x]!;
  return covered / (PERSON.width * PERSON.height);
}
/** Who is covered to three fifths still shows head and shoulders, as behind a counter. From there on the pieces before them turn see-through.
 * `share` adds up all that covers them. It follows their steps, so it needs no clock. */
export const coverOpacity = (share: number): number => Math.max(.45, 1 - Math.max(0, share - .6) * 1.85);
