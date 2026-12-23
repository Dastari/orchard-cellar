export function cameraAxisOffset(target: number, viewportSize: number, worldSize: number): number {
  if (worldSize <= viewportSize) return (worldSize - viewportSize) / 2;
  return Math.max(0, Math.min(target - viewportSize / 2, worldSize - viewportSize));
}

/** Adds visual room after one map edge while retaining ordinary finite-world
 * clamping everywhere else. The padding contains no playable coordinates. */
export function cameraAxisOffsetWithEndPadding(
  target: number,
  viewportSize: number,
  worldSize: number,
  endPadding: number,
): number {
  return cameraAxisOffset(target, viewportSize, worldSize + Math.max(0, endPadding));
}

/** Keeps at least `startPadding` of empty ground in sight before the first map edge, where something in the window
 * would otherwise lie over it. */
export function cameraAxisOffsetWithStartPadding(target: number, viewportSize: number, worldSize: number, startPadding: number): number {
  if (worldSize + startPadding <= viewportSize) return -Math.max(startPadding, (viewportSize - worldSize) / 2);
  return Math.max(0 - startPadding, Math.min(target - viewportSize / 2, worldSize - viewportSize));
}

export interface VisibleWorldBounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** Projected world pixels, in the same coordinate system as VisibleWorldBounds. */
export interface VisibleWorldCircle {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

/** The nearest point on a projected sprite may be well away from its foot. */
export function outsideWorldCircle(
  circle: VisibleWorldCircle, left: number, top: number, right: number, bottom: number,
): boolean {
  const dx = Math.max(left - circle.x, 0, circle.x - right);
  const dy = Math.max(top - circle.y, 0, circle.y - bottom);
  return dx * dx + dy * dy > circle.radius * circle.radius;
}

export function visibleWorldBounds(
  cameraX: number,
  cameraY: number,
  canvasWidth: number,
  canvasHeight: number,
  zoom: number,
  margin = 0,
): VisibleWorldBounds {
  return {
    left: cameraX - margin,
    top: cameraY - margin,
    right: cameraX + canvasWidth / zoom + margin,
    bottom: cameraY + canvasHeight / zoom + margin,
  };
}

export function worldPointVisible(x: number, y: number, bounds: VisibleWorldBounds): boolean {
  return x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
}

export class Camera {
  x = 0;
  y = 0;

  constructor(
    readonly viewportWidth: number,
    readonly viewportHeight: number,
    readonly worldWidth: number,
    readonly worldHeight: number,
  ) {}

  follow(targetX: number, targetY: number): void {
    this.x = cameraAxisOffset(targetX, this.viewportWidth, this.worldWidth);
    this.y = cameraAxisOffset(targetY, this.viewportHeight, this.worldHeight);
  }
}
