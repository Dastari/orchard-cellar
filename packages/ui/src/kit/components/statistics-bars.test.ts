import { createCanvas } from '@napi-rs/canvas';
import { expect, it, vi } from 'vitest';
import type { UiRect } from '../../geometry.js';
import type * as Parts from './parts.js';
import { uiTestArt } from '../lab/testing/art.js';
import { UiRoot } from '../runtime/root.js';
import { uiStatistics } from './statistics.js';

const bars = vi.hoisted((): UiRect[] => []);
vi.mock('./parts.js', async original => { const real = await original<typeof Parts>(); return { ...real, paintUiBar: (...given: Parameters<typeof real.paintUiBar>) => { bars.push(given[2]); real.paintUiBar(...given); } }; });

it('draws the bar of every record as long as the others, however many medals stand beside it', async () => {
  const root = new UiRoot({ scale: 1, art: await uiTestArt() }); root.resize(640, 480);
  // Four medals, six medals, and seven medals for two things of one kind.
  root.mount(uiStatistics({ page: { width: 280, height: 248, single: false }, model: { statistics: [{ statisticKind: 'distance_travelled', subjectKind: 'foot', value: 5_000_000n }, { statisticKind: 'horse_mounts', subjectKind: '', value: 3n },
    { statisticKind: 'spells_cast', subjectKind: 'spark', value: 3n }, { statisticKind: 'spells_cast', subjectKind: 'frost_shard', value: 700n }] } })); root.arrange();
  bars.length = 0; root.draw(createCanvas(640, 480).getContext('2d') as unknown as CanvasRenderingContext2D);
  const ledger = bars.filter(({ x }) => x === 0); expect(ledger).toHaveLength(4); expect(ledger[0]!.width).toBeGreaterThan(80); expect(new Set(ledger.map(({ width }) => width)).size).toBe(1); root.dispose();
});
