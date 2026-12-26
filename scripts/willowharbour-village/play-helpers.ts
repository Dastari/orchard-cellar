import { writeFileSync } from 'node:fs';
import { objectBounds, type MapDocumentV3 } from '../../packages/sim/src/index.js';
import { createIslandWalker } from '../../packages/engine/src/island-walker.js';
import { readTokenFile } from '../chunk-authority-live-rows.js';
import { readRows, type Row } from '../map-change-rows.js';

/** Stall timeout while driving a corner on a busy machine (BUG-173). */
export const WALK_STALL_TIMEOUT_MS = 15_000;

/**
 * Tiles occupied by solid bridge posts or solid map objects that the trial
 * walker must never route across, even when placed on a ground layer without
 * explicit prefab collision masks (BUG-173).
 */
export function solidPostTilesOf(map: MapDocumentV3): ReadonlySet<string> {
  const prefabs = new Map(map.prefabs.map((prefab) => [prefab.id, prefab]));
  const blocked = new Set<string>();
  for (const object of map.objects) {
    if (!object.enabled) continue;
    const prefab = prefabs.get(object.prefabId);
    if (prefab === undefined) continue;
    for (const placement of prefab.placements) {
      if (placement.assetName !== 'prop_cf_quay_pile' && objectBounds(placement.assetName)?.solid !== true) continue;
      const tileX = object.tileX + (placement.tileX - prefab.pivot.tileX);
      const tileY = object.tileY + (placement.tileY - prefab.pivot.tileY);
      blocked.add(`${tileX},${tileY}`);
    }
  }
  return blocked;
}

/** Pathfinder for `play.ts walk`, respecting real hitbox collision and keeping clear of bridge posts. */
export function createPlayPathfinder(map: MapDocumentV3) {
  const { walk } = createIslandWalker(map);
  const blockedPosts = solidPostTilesOf(map);
  const open = (x: number, y: number, dx: number, dy: number): boolean => (
    !blockedPosts.has(`${x + dx},${y + dy}`) && walk(x, y, dx, dy)
  );
  function path(from: [number, number], to: [number, number]): [number, number][] {
    const seen = new Map<string, string | null>([[from.join(), null]]);
    const queue: [number, number][] = [from];
    for (const [x, y] of queue) {
      if (x === to[0] && y === to[1]) break;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nextX = x + dx;
        const nextY = y + dy;
        const k = `${nextX},${nextY}`;
        if (seen.has(k) || Math.abs(nextX - from[0]) > 90 || Math.abs(nextY - from[1]) > 90 || !open(x, y, dx, dy)) continue;
        seen.set(k, `${x},${y}`);
        queue.push([nextX, nextY]);
      }
    }
    // Someone standing on the spot itself, a well or a lamp: the nearest tile beside it does.
    let goal = to;
    if (!seen.has(goal.join())) {
      goal = [...seen.keys()]
        .map((k) => k.split(',').map(Number) as [number, number])
        .sort((a, b) => Math.hypot(a[0] - to[0], a[1] - to[1]) - Math.hypot(b[0] - to[0], b[1] - to[1]))[0]!;
    }
    const list: [number, number][] = [];
    for (let k: string | null = goal.join(); k; k = seen.get(k) ?? null) {
      list.unshift(k.split(',').map(Number) as [number, number]);
    }
    return list;
  }
  return { open, path };
}

export interface CaptureRowsOptions {
  readonly host: string;
  readonly database: string;
  readonly tokenFile: string;
  readonly outPath: string;
  readonly attempts?: number;
  readonly retryDelayMs?: number;
  readonly readRowsFn?: typeof readRows;
  readonly readTokenFn?: typeof readTokenFile;
  readonly sleepFn?: (ms: number) => Promise<void>;
}

/**
 * Reads all map-change tables directly in-process with bounded retries for
 * transient connection errors and writes `rows.json` with `0o600` permissions,
 * avoiding `npx tsx` child-process startup overhead and default `execFile`
 * buffer limits under heavy load (BUG-172).
 */
export async function captureRowsSnapshot(
  options: CaptureRowsOptions,
): Promise<{ readonly tables: Record<string, Row[]>; readonly refused: string[] }> {
  const attempts = Math.max(1, options.attempts ?? 3);
  const retryDelayMs = options.retryDelayMs ?? 500;
  const readRowsFn = options.readRowsFn ?? readRows;
  const readTokenFn = options.readTokenFn ?? readTokenFile;
  const sleepFn = options.sleepFn ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const token = await readTokenFn(options.tokenFile);
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const result = await readRowsFn(options.host, options.database, token);
      writeFileSync(
        options.outPath,
        JSON.stringify(
          { capturedAt: new Date().toISOString(), tables: result.tables },
          (_, value) => (typeof value === 'bigint' ? value.toString() : value as unknown),
        ),
        { mode: 0o600 },
      );
      return result;
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await sleepFn(retryDelayMs * attempt);
    }
  }
  throw lastError;
}
