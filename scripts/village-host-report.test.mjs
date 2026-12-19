import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, summarize, parseWarnings } from './village-host-report.mjs';

function fixture(id, start) {
  return [
    { ts: start, message: 'profile.begin ' + (start - 500) },
    { ts: start + 300, message: 'Timing span "profile.economy": 300µs' },
    { ts: start + 5000, message: 'Timing span "profile.full": 5ms' },
    { ts: start + 6000, message: 'profile.end ' + id + ' 9000 1' },
  ];
}
test('a delayed start does not inflate reducer, resident or CPU time', () => {
  const { ticks } = parse([...fixture(1, 10000), ...fixture(2, 310000)]);
  const stats = summarize(ticks, [
    [5, 10, 25],
    [317, 23, 54],
  ]);
  assert.deepEqual(stats.full, [5, 5, 5]);
  assert.equal(stats.gap[2], 300);
  assert.equal(stats.outside[2], 294);
  assert.equal(stats.entry[2], 0.5);
  assert.equal(stats.economy[2], 0.3);
  assert.equal(stats.cpu, 13);
  assert.equal(stats.runnable, 29);
  assert.equal(stats.over50, 0);
});
test('reject host panics, dropped ticks and incomplete sample coverage', () => {
  assert.throws(() => parse([{ level: 'Panic' }]));
  assert.throws(() => parse([...fixture(1, 10000), ...fixture(3, 310000)]));
  assert.throws(() => summarize(parse([...fixture(1, 10000), ...fixture(2, 310000)]).ticks, [[5, 10, 25]]));
});
test('nested publication spans stay out of ticks and preserve time units', () => {
  const { publication, ticks } = parse([
    ...fixture(1, 10000),
    { ts: 1020000, message: 'Timing span "profile.prepare": 1s' },
    { ts: 1021000, message: 'Timing span "profile.chunks": 1000000ns' },
    { ts: 1022000, message: 'Timing span "profile.commit": 2ms' },
    ...fixture(2, 1030000),
  ]);
  assert.deepEqual(publication, { prepare: 1000, chunks: 1, commit: 2, start: 20, end: 1022 });
  assert.deepEqual(
    ticks.map((t) => t.full),
    [5, 5],
  );
});
test('reports the components of NPC work without double-counting the enclosing span', () => {
  const rows = [1, 2].flatMap(id => {
    const tick = fixture(id, id * 50000);
    const spans = ['encounters', 'respawns', 'ambient', 'hazards', 'npc'].map((name, i) => ({
      ts: id * 50000 + 1000 + i, message: `Timing span "profile.${name}": ${i === 4 ? 4 : 0.5}ms`,
    }));
    return [tick[0], ...spans, ...tick.slice(1)];
  });
  const stats = summarize(parse(rows).ticks, [[0, 0, 0], [120, 10, 1]]);
  for (const name of ['encounters', 'respawns', 'ambient', 'hazards']) assert.deepEqual(stats[name], [0.5, 0.5, 0.5]);
  assert.deepEqual(stats.npc, [4, 4, 4]);
  assert.deepEqual(stats.npcOther.map(value => +value.toFixed(3)), [1.7, 1.7, 1.7]);
  assert.deepEqual(stats.full, [5, 5, 5]);
});

test('scheduler warnings measure lateness independently of tick timings', () => {
  const line =
    '2026-12-19T01:09:20.311320Z WARN scheduled function `step_world` for database fixture is delayed by 0.108s, exceeding the 0.030s threshold';
  assert.deepEqual(parseWarnings([line, line.replace('step_world', 'other')]), [
    { at: Date.parse('2026-12-19T01:09:20.311Z'), delay: 108 },
  ]);
});

test('per-chunk measurements sum separately for publication and cold runtime, excluding staging', () => {
  const copy = (reducer) => ({
    ts: 11000, function: reducer, message: 'Timing span "profile.channelCopy": 250µs',
  });
  const tick = fixture(1, 10000);
  const { publication, ticks } = parse([
    copy('stage_world_chunk_blob'),
    copy('publish_live_map_with_chunks'),
    copy('publish_live_map_with_chunks'),
    tick[0], copy('step_world'), ...tick.slice(1),
  ]);
  assert.equal(publication.channelCopy, 0.5);
  assert.equal(ticks[0].channelCopy, 0.25);
});
