import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { captureRowsSnapshot } from './play-helpers.js';

describe('willowharbour-village play helpers', () => {
  it('writes rows.json in-process and retries transient read failures without candidate-map.json (BUG-172)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'play-rows-'));
    try {
      const outPath = join(dir, 'rows.json');
      let calls = 0;
      const readRowsFn = vi.fn(async () => {
        calls += 1;
        if (calls === 1) throw new Error('fetch failed');
        return {
          tables: { world_placeable: [{ id: 12n, tileX: 10, tileY: 20 }] },
          refused: [],
        };
      });
      const result = await captureRowsSnapshot({
        host: 'http://127.0.0.1:3100',
        database: 'soak-test',
        tokenFile: join(dir, 'owner-token'),
        outPath,
        readTokenFn: async () => 'secret-token',
        readRowsFn,
        sleepFn: async () => {},
      });
      expect(readRowsFn).toHaveBeenCalledTimes(2);
      expect(result.refused).toEqual([]);
      const written = JSON.parse(readFileSync(outPath, 'utf8')) as {
        capturedAt: string;
        tables: { world_placeable: readonly { id: string; tileX: number; tileY: number }[] };
      };
      expect(typeof written.capturedAt).toBe('string');
      expect(written.tables.world_placeable).toEqual([{ id: '12', tileX: 10, tileY: 20 }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
