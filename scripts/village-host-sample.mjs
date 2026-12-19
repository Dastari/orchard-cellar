import console from 'node:console';
import process from 'node:process';
// Linux scheduler counters for the one database JS thread. Includes other reducers
// and host calls on this thread, excludes background workers and the fixture client.
import { readdirSync, readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
const dir = '/proc/' + Number(process.argv[2]) + '/task';
const threads = readdirSync(dir).filter((id) =>
  readFileSync(dir + '/' + id + '/comm', 'utf8').startsWith('js-main-'),
);
assert.equal(threads.length, 1);
const file = dir + '/' + threads[0] + '/schedstat';
while (true) {
  const [cpu, wait] = readFileSync(file, 'utf8').split(' ').map(Number);
  console.log(Date.now(), cpu / 1e6, wait / 1e6);
  await sleep(10);
}
