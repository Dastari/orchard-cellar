// node scripts/sound-review/render.mjs <review directory> after cut.py and alternates.py.
// Local offline audio only. Serve just the bundle and the two recording sets.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';
import { setTimeout, clearTimeout } from 'node:timers';
import { build } from 'esbuild';
import { groups, scenes } from './reels.mjs';

const root = resolve(import.meta.dirname, '../..'), output = resolve(process.argv[2]);
const { outputFiles } = await build({ entryPoints: [resolve(import.meta.dirname, 'mix.mjs')], bundle: true,
  format: 'iife', globalName: 'study', write: false, define: { 'import.meta.env': '{}' } });
const names = new Set([...groups, ...scenes].flatMap(([name]) => [name + '-a', name + '-b']));
const available = JSON.parse(await readFile(resolve(output, 'variants.json'), 'utf8'));
if (!available.every(key => /^[a-z_]+$/u.test(key))) throw new Error('Invalid variant name');
const done = Promise.withResolvers();
const page = `<script src="/study.js"></script><script>
study.listen(${JSON.stringify(available)}).then(log => fetch('/done', {method:'POST',body:JSON.stringify(log)}))
.catch(error => fetch('/error', {method:'POST',body:String(error.stack ?? error)}))
</script>`;
const server = createServer(async (req, res) => {
  try {
    if (req.url === '/') return res.end(page);
    if (req.url === '/study.js') return res.end(outputFiles[0].contents);
    const take = /^\/generated\/sfx\/recordings\/([a-z_]+_\d+\.mp3)$/u.exec(req.url);
    if (take) {
      const file = await readFile(resolve(output, 'takes', take[1])).catch(() =>
        readFile(resolve(root, 'packages/assets/sfx/recordings', take[1])));
      res.setHeader('Content-Type', 'audio/mpeg');
      return res.end(file);
    }
    if (req.method !== 'POST') return res.writeHead(404).end();
    const data = [];
    for await (const piece of req) data.push(piece);
    const bytes = Buffer.concat(data);
    if (req.url === '/error') throw new Error(bytes.toString());
    if (req.url === '/done') {
      if (names.size) throw new Error('Missing ' + [...names].join(', '));
      await writeFile(resolve(output, 'events.json'), JSON.stringify(JSON.parse(bytes.toString()), null, 2));
      done.resolve();
    } else {
      const name = req.url.slice(5);
      if (!names.delete(name)) throw new Error('Unexpected reel');
      await writeFile(resolve(output, '.' + name + '.f32'), bytes);
    }
    res.end();
  } catch (e) { res.writeHead(500).end(); done.reject(e); }
});
const profile = await mkdtemp(resolve(tmpdir(), 'orchard-sound-'));
await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen));
const chrome = spawn(process.env.CHROME_BIN ?? '/usr/bin/google-chrome', [
  '--headless=new', '--disable-background-networking', '--disable-dev-shm-usage', '--disable-gpu',
  '--user-data-dir=' + profile, 'http://127.0.0.1:' + server.address().port + '/',
], { stdio: 'ignore' });
chrome.on('error', done.reject);
chrome.on('exit', code => done.reject(new Error('Chrome exited ' + code)));
const timer = setTimeout(() => done.reject(new Error('Render timed out')), 120000);
try { await done.promise; } finally {
  clearTimeout(timer);
  chrome.kill();
  server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5 });
}
