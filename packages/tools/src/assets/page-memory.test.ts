import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pageMemory } from './page-memory.js';
import { PngWriter } from './png-writer.js';

let folder: string, first: URL, second: URL, index: URL;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'page-memory-'));
  const root = pathToFileURL(`${folder}/`);
  first = new URL('first/', root); second = new URL('second/', root); index = new URL('pages.json', root);
  await mkdir(first); await mkdir(second);
});
afterEach(async () => { await rm(folder, { recursive: true }); });

const picture = (shade: number): Uint8Array => Uint8Array.from({ length: 8 * 8 * 4 }, (_, at) => (at * shade) & 255);
async function build(output: URL, earlier: URL, shades: readonly number[]) {
  const memory = pageMemory(earlier, index), writer = new PngWriter(output, memory);
  const names = await Promise.all(shades.map((shade) => {
    const pixels = picture(shade), name = writer.write(8, 8, pixels);
    pixels.fill(0); // The painter goes on with its canvas.
    return name;
  }));
  await memory.save();
  return { names, counts: writer.counts, files: (await readdir(output)).sort() };
}

describe('pages of the last atlas build', () => {
  it('are taken over, byte for byte, and only changed pages are compressed', async () => {
    const before = await build(first, first, [3, 5]);
    expect(before.counts).toEqual({ reused: 0, compressed: 2 });
    const after = await build(second, first, [3, 7]);
    expect(after.counts).toEqual({ reused: 1, compressed: 1 });
    // The new folder is what a build from nothing gives: page 5 is gone.
    const fresh = await Promise.all([3, 7].map((shade) => new PngWriter(second).write(8, 8, picture(shade))));
    expect(after.names).toEqual(fresh);
    expect(after.files).toEqual([...fresh].sort());
    expect(await readFile(new URL(after.names[0]!, second))).toEqual(await readFile(new URL(before.names[0]!, first)));
    // The same folder twice, as on a developer's computer.
    expect((await build(second, second, [3, 7])).counts).toEqual({ reused: 2, compressed: 0 });
  });

  it('are compressed again when the file is damaged or gone, or another compressor wrote them', async () => {
    const { names } = await build(first, first, [3, 5, 7]);
    await writeFile(new URL(names[0]!, first), 'cut off');
    await rm(new URL(names[1]!, first));
    const again = await build(first, first, [3, 5, 7]);
    expect(again).toMatchObject({ names, counts: { reused: 1, compressed: 2 } });
    const list = JSON.parse(await readFile(index, 'utf8')) as object;
    await writeFile(index, JSON.stringify({ ...list, writer: 'another' }));
    expect(await build(first, first, [3, 5, 7])).toMatchObject({ names, counts: { reused: 0, compressed: 3 } });
    await writeFile(index, '{"pages":');
    expect(await build(first, first, [3])).toMatchObject({ counts: { reused: 0, compressed: 1 } });
  });
});
