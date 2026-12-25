/** The sign of something far too strong. Seven pixels, so that it stands in a line of small text. */
const SKULL = ['.#####.', '#######', '#..#..#', '#..#..#', '###.###', '.#####.', '.#.#.#.'] as const;
export const UI_SKULL_SIZE = SKULL.length;
export function paintUiSkull(context: CanvasRenderingContext2D, x: number, y: number, color: string, outline?: string): void {
  const dots = (dx: number, dy: number, ink: string): void => {
    context.fillStyle = ink;
    SKULL.forEach((row, down) => { for (let across = 0; across < row.length; across++) if (row[across] === '#') context.fillRect(x + across + dx, y + down + dy, 1, 1); });
  };
  if (outline !== undefined) for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) dots(dx, dy, outline);
  dots(0, 0, color);
}
