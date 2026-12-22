import { execFile } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { readdirSync, readFileSync } from 'node:fs';

/** `npm run typecheck` with the packages side by side. Every package runs, and one error fails the whole. */
const root = new URL('../', import.meta.url);
const waiting = readdirSync(new URL('packages/', root)).filter((name) => {
  const { scripts } = JSON.parse(readFileSync(new URL(`packages/${name}/package.json`, root), 'utf8')) as { scripts?: Record<string, string> };
  return scripts?.['typecheck'] !== undefined;
});
if (waiting.length === 0) throw new Error('No package has a typecheck script.');
let failed = 0;
async function worker(): Promise<void> {
  for (let name = waiting.shift(); name !== undefined; name = waiting.shift()) {
    const started = Date.now(), directory = `packages/${name}`;
    await new Promise<void>((resolve) => {
      execFile('npm', ['run', 'typecheck', '-w', directory], { cwd: root, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
        if (error) { failed += 1; console.error(`${stdout}${stderr}`); }
        console.log(`${error ? 'FAILED' : 'ok'} ${directory} ${((Date.now() - started) / 1000).toFixed(0)} s`);
        resolve();
      });
    });
  }
}
await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, worker));
if (failed > 0) process.exitCode = 1;
