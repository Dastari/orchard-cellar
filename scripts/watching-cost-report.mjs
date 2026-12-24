// Reads the timers of `watching-cost-run.sh` out of the module log.
import assert from 'node:assert/strict';
import console from 'node:console';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

const UNITS = { ns: 1e-6, µs: 1e-3, us: 1e-3, ms: 1, s: 1000 };
/** The ticks of the log: when, how many people, how long the whole tick took, and the timers of the watching, in milliseconds. */
export function ticksOf(lines) {
  const ticks = [];
  let tick = null;
  for (const { ts, message } of lines) {
    const people = /^watching\.people (\d+)$/u.exec(message), span = /^Timing span "(watching|step_world)\.(\w+)": ([\d.]+)(ns|µs|us|ms|s)$/u.exec(message);
    if (span?.[2] === 'empty') { tick = { at: ts / 1000, empty: 0, covers: 0, look: 0, looks: 0, people: 0, full: null }; ticks.push(tick); }
    if (tick === null) continue;
    if (people !== null) tick.people = Number(people[1]);
    if (span === null) continue;
    const [, of, name, value, unit] = span, took = Number(value) * UNITS[unit];
    if (of === 'watching') { tick[name] += took; if (name === 'look') tick.looks += 1; }
    else if (name === 'tick') { tick.full = took; tick = null; }
  }
  return ticks.filter(({ full }) => full !== null);
}
export function middle(values, share = .5) {
  assert(values.length > 0, 'watching_cost_no_ticks');
  return [...values].sort((a, b) => a - b)[Math.ceil(values.length * share) - 1];
}
export function report(ticks, count, from, until) {
  const during = ticks.filter(({ at, people }) => at >= from && at <= until && people === count);
  assert(during.length >= 40, `watching_cost_too_few_ticks: ${during.length} with ${count} people`);
  const empty = middle(during.map(tick => tick.empty)), watching = during.map(tick => Math.max(0, tick.covers + tick.look - (tick.looks + 1) * empty));
  const looks = during.reduce((sum, tick) => sum + tick.looks, 0), look = during.reduce((sum, tick) => sum + tick.look, 0), round = value => Number(value.toFixed(4));
  return {
    people: count, ticks: during.length, watchers: round(looks / during.length), timer: round(empty),
    watching: { p50: round(middle(watching)), p95: round(middle(watching, .95)), max: round(Math.max(...watching)) },
    covers: round(middle(during.map(tick => tick.covers))), oneLook: looks === 0 ? null : round(Math.max(0, look / looks - empty)),
    wholeTick: { p50: round(middle(during.map(tick => tick.full))), p95: round(middle(during.map(tick => tick.full), .95)), over50: during.filter(tick => tick.full > 50).length },
  };
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [phases, ...logs] = process.argv.slice(2), linesOf = file => readFileSync(file, 'utf8').trim().split('\n');
  const ticks = ticksOf(logs.flatMap(file => linesOf(file).map(line => JSON.parse(line))));
  console.log('Milliseconds for each tick; a tick has 50. The cost of the timers themselves is taken off.');
  for (const phase of linesOf(phases)) console.log(JSON.stringify(report(ticks, ...phase.split(' ').map(Number))));
}
