/** What spells cost: node --import tsx packages/client/magic-lab/benchmark.ts [casts=30] [--spells=quake,starfall] [--before=<file with the old magicScene, drawMagic, wispLights>]. One thread, Skia canvas, 960 x 540 at 2x, a night with three lamps. */
import { createCanvas } from '@napi-rs/canvas';
import { BasicObjectLight } from '@orchard/engine/basic-object-light';
import { TileLightmap, type PointLight } from '@orchard/engine/lighting';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { installCanvasDetail } from '@orchard/engine/world-detail';
import type { TerrainArray } from '@orchard/engine/terrain';
import type { MagicCast } from '@orchard/world-bindings/types';
import { writeStrikes } from '@orchard/sim/pixel-magic';
import { labBook } from './book.js';
import { SpellStage, type MagicAnchor } from '../src/spell-stage.js';
import { NIGHT, rowAt, type CastPlan } from './review.js';

const count = Number(process.argv[2] ?? 30), old = process.argv.find(word => word.startsWith('--before='))?.slice(9), before = old ? await import(old) as { magicScene: (...a: unknown[]) => unknown; drawMagic: (...a: unknown[]) => void; wispLights: (...a: unknown[]) => { x: number; y: number }[] } : null;
const target = createCanvas(960, 540), context = target.getContext('2d') as unknown as CanvasRenderingContext2D, scale = 2, frames = 240;
const lamps: PointLight[] = [[80, 60], [300, 200], [420, 80]].map(([worldX, worldY]) => ({ worldX: worldX!, worldY: worldY!, radiusTiles: 5, color: { r: 255, g: 205, b: 132 } }));
const spells = process.argv.find(word => word.startsWith('--spells='))?.slice(9).split(',') ?? ['fire', 'rain', 'wisp'];
const plans: CastPlan[] = Array.from({ length: count }, (_, i) => { const from = { x: 30 + i % 6 * 80, y: 50 + Math.floor(i / 6) * 48 }, spell = spells[i % spells.length]!; return { id: i + 1, owner: `p${i}`, spell, start: 0, from, aim: { x: from.x + 60, y: from.y + 20 }, cells: 511, ...(spell === 'wisp' ? { flight: 0, lasts: 200 } : {}), ...(labBook.spells.get(spell)?.spellKind === 'storm' ? { subject: writeStrikes(Array.from({ length: 7 }, (_, k) => ({ tick: 4 + k * 4, x: from.x + 40 + k % 3 * 20, y: from.y + k * 7 }))) } : {}) }; });
const anchors = new Map<string, MagicAnchor>(plans.map(({ owner, from }) => [owner, { ...from, hand: { x: from.x + 6, y: from.y - 18 }, tip: { x: from.x + 8, y: from.y - 34 }, holding: true }]));
const at = (list: number[], p: number): string => list.sort((a, b) => a - b)[Math.floor(list.length * p)]!.toFixed(2);
for (const mode of ['classic', 'basic', 'dynamic'] as const) for (const kind of ['without', ...(before ? ['before'] : []), 'after'] as const) {
  const stage = new SpellStage(), map = new TileLightmap(), basic = new BasicObjectLight((w, h) => createCanvas(w, h) as unknown as HTMLCanvasElement), times: number[] = [], paint: number[] = [];
  installCanvasDetail(context, scale); let most = 0;
  for (let frame = -60; frame < frames; frame += 1) {
    const tick = (frame + 60) / 3 % 50, rows: MagicCast[] = kind === 'without' ? [] : plans.flatMap(plan => rowAt(plan, tick) ?? []);
    context.globalCompositeOperation = 'source-over'; context.fillStyle = '#3f9a45'; context.fillRect(0, 0, 960, 540); target.getContext('2d').getImageData(0, 0, 1, 1);
    const started = process.threadCpuUsage(); const lights = [...lamps]; let drawn = 0;
    if (kind === 'after') { stage.update({ rows, book: labBook, space: 1, tick, anchors, project: () => 0, own: 'p0', centreX: 240, centreY: 135, calm: false }); stage.pushLights(lights); const items: WorldDepthItem[] = []; const a = performance.now(); stage.enqueue(items, context, 0, 0, scale, 9999); for (const item of items) item.draw(); drawn += performance.now() - a; }
    if (kind === 'before') for (const light of before!.wispLights(rows, 1, BigInt(Math.floor(tick)), anchors)) lights.push({ worldX: light.x, worldY: light.y, radiusTiles: 3.4, color: { r: 160, g: 255, b: 215 } });
    if (mode === 'basic') basic.composite(context, 960, 540, scale, 0, 0, NIGHT, lights);
    else { map.prepare({ width: 64, height: 64, baseDatum: 0 } as TerrainArray, 0, 0, scale, 960, 540, NIGHT, lights, null, mode === 'classic' ? 'classic' : 'unified', mode === 'dynamic'); if (mode === 'classic') map.composite(context, 0, 0, scale); }
    const b = performance.now();
    if (kind === 'after') stage.compose(context, 0, 0, scale, NIGHT, mode !== 'basic');
    if (kind === 'before') before!.drawMagic(context, before!.magicScene(rows, 1, BigInt(Math.floor(tick)), anchors, () => 0), BigInt(Math.floor(tick)), 0, 0, scale);
    drawn += performance.now() - b; target.getContext('2d').getImageData(0, 0, 1, 1);
    if (frame >= 0) { const used = process.threadCpuUsage(started); times.push((used.user + used.system) / 1000); paint.push(drawn); most = Math.max(most, lights.length - lamps.length); }
  }
  console.log(`${mode.padEnd(8)}${kind.padEnd(9)} frame CPU p50 ${at(times, .5)} p95 ${at(times, .95)} ms, drawing p50 ${at(paint, .5)} p95 ${at(paint, .95)} ms, spell lights up to ${most}`);
}
