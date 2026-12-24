import { writeFileSync } from 'node:fs';
import { readTokenFile } from '../chunk-authority-live-rows.js';
import { readRows, type Row } from '../map-change-rows.js';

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
