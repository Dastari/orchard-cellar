/** The sign of an elite: a star with five points, nine pixels, as large as the skull with its outline. */
const STAR = ['....#....', '....#....', '...###...', '#########', '.#######.', '..#####..', '..#####..', '.###.###.', '.#.....#.'] as const;
export const UI_STAR_SIZE = STAR.length;
export const UI_STAR_GOLD = '#ffd34d';
export function paintUiStar(context: CanvasRenderingContext2D, x: number, y: number, dot = 1, color = UI_STAR_GOLD, outline = '#1a1016'): void {
  const dots = (dx: number, dy: number, ink: string): void => {
    context.fillStyle = ink;
    STAR.forEach((row, down) => { for (let across = 0; across < row.length; across++) if (row[across] === '#') context.fillRect(x + (across + dx) * dot, y + (down + dy) * dot, dot, dot); });
  };
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) dots(dx, dy, outline);
  dots(0, 0, color);
}
