import console from 'node:console';
import process from 'node:process';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function parseWarnings(lines) {
  return lines.flatMap((line) => {
    const m = /^(\S+).*scheduled function .step_world. .*is delayed by ([\d.]+)s/.exec(line);
    return m ? [{ at: Date.parse(m[1]), delay: Number(m[2]) * 1000 }] : [];
  });
}

export function parse(lines) {
  const ticks = [],
    publication = {};
  let tick;
  for (const { ts, message, level, function: reducer } of lines) {
    assert(level !== 'Panic', 'host panic');
    if (message.startsWith('profile.begin ')) {
      assert(!tick);
      const start = ts / 1000;
      // Context timestamp precedes reducer entry. It is not the scheduled due time.
      tick = { start, entry: start - Number(message.split(' ')[1]) / 1000 };
      continue;
    }
    const match = /Timing span "(?:profile|step_world)\.(\w+)": ([\d.]+)(ns|µs|ms|s)$/.exec(message);
    if (match) {
      const [, key, value, unit] = match;
      if (!tick && reducer && reducer !== 'publish_live_map_with_chunks') continue;
      const target = tick ?? publication;
      target[key] = (target[key] ?? 0) + Number(value) * { ns: 1e-6, µs: 0.001, ms: 1, s: 1000 }[unit];
      if (key === 'prepare') publication.start = ts / 1000 - publication.prepare;
      if (key === 'commit') publication.end = ts / 1000;
    }
    if (message.startsWith('profile.end ')) {
      const [, id, calendar, active] = message.split(' ').map(Number);
      const prev = ticks.at(-1);
      assert(tick?.full > 0);
      if (prev) {
        assert.equal(id, prev.id + 1);
        tick.gap = tick.start - prev.start;
        tick.outside = tick.start - prev.end;
      }
      if (Number.isFinite(tick.npc) && Number.isFinite(tick.ambient)) {
        tick.npcOther = tick.npc - ['encounters', 'respawns', 'economy', 'ambient', 'hazards']
          .reduce((total, key) => total + (tick[key] ?? 0), 0);
      }
      ticks.push({ ...tick, id, calendar, active, end: ts / 1000 });
      tick = undefined;
    }
  }
  return { ticks, publication };
}
export function summarize(rows, samples) {
  assert(rows.length >= 2, 'missing phase');
  const first = rows[0],
    last = rows.at(-1);
  const before = samples.findLast((s) => s[0] <= first.start);
  const after = samples.find((s) => s[0] >= last.end);
  assert(before && after);
  const result = {
    n: rows.length,
    wall: after[0] - before[0],
    cpu: after[1] - before[1],
    runnable: after[2] - before[2],
    over50: rows.filter((r) => r.full > 50).length,
  };
  for (const k of [
    'full',
    'gap',
    'outside',
    'entry',
    'environment',
    'handlers',
    'backfill',
    'seedOnce',
    'seedRuntime',
    'generate',
    'maintenance',
    'lamps',
    'expiry',
    'collision',
    'runtime',
    'movement',
    'projectiles',
    'npc',
    'encounters',
    'respawns',
    'economy',
    'ambient',
    'hazards',
    'npcOther',
  ]) {
    const a = rows
      .map((r) => r[k])
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    if (a.length) result[k] = [0.5, 0.95, 1].map((p) => a[Math.ceil(a.length * p) - 1]);
  }
  return result;
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const read = (f) => readFileSync(f, 'utf8').trim().split('\n');
  const samples = read('sample').map((l) => l.split(' ').map(Number));
  const phases = read('phases');
  const time = (name) => Number(phases.find((l) => l.startsWith(name + ' '))?.split(' ')[1]);
  const { ticks, publication } = parse(
    process.argv.slice(2).flatMap((f) => read(f).map((l) => JSON.parse(l))),
  );
  const warnings = parseWarnings(read('host.log'));
  const print = (name, obj) =>
    console.log(
      name,
      JSON.stringify(obj, (_, v) => (typeof v === 'number' ? +v.toFixed(3) : v)),
    );
  const active = ticks.filter((t) => t.active && t.economy !== undefined);
  const loaded = active.filter((t) => t.start > time('loaded'));
  console.log('Milliseconds. Stage arrays are p50/p95/max. CPU and runnable are JS thread totals.');
  assert(publication.prepare && publication.chunks && publication.commit);
  // Nested spans overlap. CPU and run queue counters bracket each window,
  // including up to a sample interval on each side and unrelated JS thread work.
  const a = samples.findLast((s) => s[0] <= publication.start);
  const b = samples.find((s) => s[0] >= publication.end);
  print('publication', {
    ...publication,
    sampleWall: b[0] - a[0],
    cpu: b[1] - a[1],
    runnable: b[2] - a[2],
  });
  print(
    'largest warnings',
    warnings
      .sort((a, b) => b.delay - a.delay)
      .slice(0, 6)
      .map((w) => {
        const previous = ticks.findLast((t) => t.start < w.at);
        const next = ticks.find((t) => t.start >= w.at);
        return {
          ...w,
          previous: previous?.id,
          previousFull: previous?.full,
          previousEconomy: previous?.economy,
          nextGap: next?.gap,
          fromCommit: w.at - publication.end,
        };
      }),
  );
  function detail(label, t) {
    if (!t) return;
    const left = samples.findLast((s) => s[0] <= t.start);
    const right = samples.find((s) => s[0] >= t.end);
    print(label, {
      ...t,
      ...(left &&
        right && {
          sampleWall: right[0] - left[0],
          sampleCPU: right[1] - left[1],
          sampleRunnable: right[2] - left[2],
        }),
    });
  }
  detail('cold', active[0]);
  detail('first start after client acknowledgement', loaded[0]);
  detail(
    'shift boundary',
    loaded.find((t) => t.calendar === 9000),
  );
  detail(
    'seed',
    active.find((t) => t.seed),
  );
  // Report spikes even if the host stalls before a complete window.
  detail('first slow NPC tick', loaded.find((t) => t.npc > 50));
  detail('max NPC tick', loaded.reduce((max, t) => !max || t.npc > max.npc ? t : max, undefined));
  // Three contiguous 120-tick windows around 18:00. Omit the first 40 ticks
  // after publication from steady-state comparisons.
  const phasesToReport = {
    empty: active.slice(1).filter((t) => t.start < time('loading')),
    loading: active.filter((t) => t.start >= time('loading') && t.start < time('loaded')),
    warmup: loaded.filter((t) => t.calendar < 8820),
    before: loaded.filter((t) => t.calendar >= 8820 && t.calendar < 8940),
    shift: loaded.filter((t) => t.calendar >= 8940 && t.calendar < 9060),
    after: loaded.filter((t) => t.calendar >= 9060 && t.calendar < 9180),
  };
  for (const [name, rows] of Object.entries(phasesToReport)) {
    if (['before', 'shift', 'after'].includes(name))
      assert.equal(rows.length, 120, name + ' window incomplete');
    // A warning is emitted just before the delayed dispatch. Assign it to
    // the interval after the previous tick started, even across a client ACK.
    const next = ticks.find((t) => t.id > rows.at(-1)?.id);
    const delays = warnings.filter(
      (w) => w.at >= rows[0]?.start && w.at < (next?.start ?? rows.at(-1)?.end),
    );
    if (['before', 'shift', 'after'].includes(name))
      assert(
        rows.every(
          (r) => Number.isFinite(r.seedRuntime) && Number.isFinite(r.collision) && Number.isFinite(r.npc),
        ),
        'missing stage',
      );
    print(name, {
      warnings: delays.length,
      maxDelay: delays[0]?.delay ?? null,
      ...summarize(rows, samples),
    });
  }
  for (const key of ['gap', 'full', 'economy', 'seedOnce'])
    detail(
      'max ' + key,
      active.reduce((a, b) => (a[key] > b[key] ? a : b)),
    );
}
