// node --test --test-concurrency=1 scripts/orchard-fleet/fleet.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { packAtlasPages } from '../../packages/tools/src/assets/atlas-pages.ts';
import { bake, finish, finishes, ids, sheets } from './fleet.mjs';
import { headings, colors } from './raster.mjs';

const invalid = new RegExp('[^.' + Object.keys(colors).join('') + ']');
function validate(sprite) {
  const [w, h] = sprite.size;
  assert.ok(sprite.anchor.every((n, i) => n >= 0 && n < sprite.size[i]));
  let count = 0;
  for (const [key, frames] of Object.entries(sprite.frames)) {
    assert.equal(frames.length, sprite.fps === 8 || key.includes('sailing_') ? 4 : 1);
    count += frames.length;
    for (const grid of frames) {
      assert.equal(grid.length, h);
      assert.ok(
        grid.every(
          (row) => row.length === w && row[0] === '.' && row.at(-1) === '.' && !invalid.test(row),
        ),
      );
      assert.ok(!/[^.]/.test(grid[0] + grid.at(-1)));
      for (let y = 1; y < h - 1; y++) {
        const row = grid[y];
        for (let x = 1; x < w - 1; x++) {
          const c = row[x];
          if (
            c !== '.' &&
            c !== row[x - 1] &&
            c !== row[x + 1] &&
            c !== grid[y - 1][x] &&
            c !== grid[y + 1][x]
          )
            assert.fail('isolated pixel ' + [sprite.name, key, x, y]);
        }
      }
    }
  }
  return { name: sprite.name, width: w, height: h, frameCount: count };
}

test('seven increasing hull lengths fit native atlas pages in three finishes', () => {
  assert.equal(ids.length, 7);
  assert.deepEqual(finishes, ['warm', 'walnut', 'blackened']);
  const inventory = [];
  let previous = 0;
  for (const id of ids) {
    const source = bake(id);
    const bow = source.plan?.headings.e.footprint.map(([x]) => x);
    const length = bow ? Math.max(...bow) - Math.min(...bow) : source.body.size[0];
    assert.ok(length > previous, id);
    previous = length;
    const timbers = new Set();
    for (const wood of finishes) {
      const art = finish(source, id, wood);
      const { sprites, manifest } = sheets(art);
      inventory.push(...sprites.map(validate));
      const body = (
        art.plan ? art.body.frames[art.plan.headings.e.layers.deck] : art.body.frames.base
      )[0].join('');
      timbers.add(body);
      if (id === 'rowboat') {
        assert.deepEqual(Object.keys(art.body.frames), ['base', 'left', 'up', 'down']);
        continue;
      }
      assert.deepEqual(Object.keys(manifest.headings), headings);
      assert.ok(manifest.drawOrder.indexOf('deck') < manifest.drawOrder.indexOf('helm'));
      assert.ok(manifest.drawOrder.indexOf('helm') < manifest.drawOrder.indexOf('rail'));
      const seen = new Set();
      for (const entry of Object.values(manifest.headings)) {
        const { layers, waterline, footprint, helm } = entry;
        assert.equal(waterline.length, footprint.length);
        assert.ok(helm.every((v, i) => v >= 0 && v < art.body.size[i]));
        footprint.forEach(([x, y], i) => {
          const [u, v] = waterline[i];
          assert.ok(Math.abs(u - manifest.pivot[0] - x) < 0.51);
          assert.ok(Math.abs(v - manifest.pivot[1] - y * Math.sin(Math.PI / 5)) < 0.51);
        });
        for (const name of ['hull', 'deck', 'rail', 'foam']) assert.ok(layers[name]);
        for (const pose of ['sailing', 'furled', 'docked']) {
          const keys = ['far', 'near'].map((side) => layers[pose + '_rig_' + side]).filter(Boolean);
          assert.ok(keys.length);
          if (pose === 'sailing') {
            const frames = [0, 1, 2, 3].map((t) =>
              keys.map((k) => art.sails.frames[k][t].join('')).join(''),
            );
            assert.equal(new Set(frames).size, 4, id);
          }
        }
        for (const key of Object.values(layers)) {
          seen.add(key);
          if (!manifest.sheetByFrame) continue;
          const sheet = sprites.find((s) => s.name === manifest.sheetByFrame[key]);
          const [x, y] = manifest.pivot.map((v, i) => v - sheet.anchor[i]);
          const original = art.body.frames[key] ?? art.sails.frames[key];
          // A cropped layer must reconstruct exactly at the water pivot.
          sheet.frames[key].forEach((grid, tick) => {
            const full = original[tick];
            for (let j = 0; j < full.length; j++) {
              const row = grid[j - y] ?? '';
              assert.equal('.'.repeat(x) + row + '.'.repeat(full[j].length - row.length - x), full[j]);
            }
          });
        }
      }
      assert.deepEqual(seen, new Set(sprites.flatMap((s) => Object.keys(s.frames))));
    }
    assert.equal(timbers.size, 3);
  }
  const pages = packAtlasPages('props', inventory);
  assert.equal(pages.flatMap((page) => page.assets).length, inventory.length);
});
