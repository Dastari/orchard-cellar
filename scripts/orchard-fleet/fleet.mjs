import { URL } from 'node:url';
// node scripts/orchard-fleet/fleet.mjs [ship id] [finish]
// Staging only. Never writes to the registered game asset tree.
import { mkdirSync, writeFileSync } from 'node:fs';
import { argv } from 'node:process';
import { camera, headings, paint, readAsset, rows } from './raster.mjs';
import { designs, hull, layout } from './hulls.mjs';
import { rig } from './rig.mjs';

export const out = new URL('../../build/review/fleet/', import.meta.url);
export const ids = ['rowboat', 'sloop', ...designs.map((d) => d.id)];
// Keep the sloop's brass, green paint, canvas, pennants and foam unchanged.
const stains = { warm: '012345678', walnut: 'S01L23M45', blackened: 'SQyRyzAAB' };
export const finishes = Object.keys(stains);
const sloop = readAsset('props/vehicle_orchard_sloop.ship.json');
const poses = { docked: 1, furled: 1, sailing: 4 };
function foam(view, keel) {
  const [w, h] = view.size,
    grid = new Array(w * h).fill('.');
  const points = keel.map((p) => view.socket([p[0] * 1.07, p[1] * 1.15, 0]));
  points.forEach(([x, y], i) => {
    const [a, b] = points[(i + 1) % points.length],
      n = Math.ceil(Math.hypot(x - a, y - b));
    for (let j = 0; j < n; j++) {
      const u = Math.round(x + ((a - x) * j) / n),
        v = Math.round(y + ((b - y) * j) / n);
      if ((u + 2 * v) % 17 < 13) grid[v * w + u] = grid[v * w + u + 1] = u % 11 < 4 ? 'x' : 'w';
    }
  });
  return grid;
}
export function bake(id) {
  if (id === 'rowboat') return { body: readAsset('props/vehicle_cf_boat.sprite.json') };
  if (id === 'sloop')
    return {
      body: readAsset('props/' + sloop.asset + '.sprite.json'),
      sails: readAsset('props/' + sloop.rigAsset + '.sprite.json'),
      plan: sloop,
    };
  const spec = designs.find((d) => d.id === id);
  if (!spec) throw Error('Unknown vessel ' + id);
  const ship = layout(spec);
  const { size, pivot, helm, keel, B } = ship;
  const sprite = () => ({ category: 'props', size, anchor: pivot, fps: 4, frames: {} });
  const body = sprite(),
    sails = sprite();
  const plan = {
    pivot,
    pixelsPerTile: 16,
    drawOrder: sloop.drawOrder.filter((k) => !k.startsWith('cargo')),
    headings: {},
  };
  for (const heading of headings) {
    const view = camera(size, pivot, heading);
    const layers = {};
    // Model +Y points north. Ship manifests use world +Y south.
    const ground = (p) => {
      const [east, north] = view.ground(p);
      return [east, -north].map((a) => Math.round(a * 100) / 100);
    };
    plan.headings[heading] = {
      helm: view.socket(helm),
      cargo: [],
      berth: { port: ground([0, B + 2]), starboard: ground([0, -B - 2]) },
      footprint: keel.map(ground),
      waterline: keel.map(view.socket),
      layers,
    };
    const base = paint(view, helm);
    hull(base, ship);
    for (const [layer, pixels] of Object.entries({ ...base.layers(), foam: foam(view, keel) })) {
      const key = heading + '_' + layer;
      body.frames[key] = [rows(pixels, size)];
      layers[layer] = key;
    }
    for (const [pose, count] of Object.entries(poses)) {
      const phases = [];
      for (let tick = 0; tick < count; tick++) {
        const frame = paint(view, helm, base);
        rig(frame, ship, pose, tick);
        phases.push(frame.layers());
      }
      for (const layer of ['rig_far', 'rig_near']) {
        if (!phases.some((f) => f[layer])) continue;
        const kind = pose + '_' + layer,
          key = heading + '_' + kind;
        const grids = phases.map((f) =>
          f[layer] ? rows(f[layer], size) : Array(size[1]).fill('.'.repeat(size[0])),
        );
        if (grids.some((grid) => grid.some((row) => /[^.]/.test(row)))) {
          layers[kind] = key;
          sails.frames[key] = grids;
        }
      }
    }
  }
  return { body, sails, plan };
}

export function finish(source, id, wood) {
  const name = 'vehicle_fleet_' + id + '_' + wood;
  const ramp = stains[wood];
  if (!Object.hasOwn(stains, wood)) throw Error('Unknown finish ' + wood);
  function tint(sprite, name) {
    const frames = {};
    for (const [key, frameset] of Object.entries(sprite.frames)) {
      frames[key] =
        wood === 'warm'
          ? frameset
          : frameset.map((grid) => grid.map((line) => line.replace(/[0-8]/g, (k) => ramp[k])));
    }
    return { ...sprite, name, frames };
  }
  const body = tint(source.body, name);
  if (!source.plan) return { body };
  const sails = tint(source.sails, name + '_rig');
  // Keep the two-sheet contract for the existing sloop.
  return {
    body,
    sails,
    plan: id === 'sloop' ? { ...source.plan, asset: name, rigAsset: sails.name } : source.plan,
  };
}

// Sprite groups cannot span atlas pages. Crop only shared transparent
// margins, retaining the original water pivot in every local coordinate frame.
function crop(sprite, keys, name) {
  const [ax, ay] = sprite.anchor;
  let left = ax,
    top = ay,
    right = ax,
    bottom = ay;
  for (const key of keys)
    for (const grid of sprite.frames[key]) {
      grid.forEach((line, y) => {
        const first = line.search(/[^.]/);
        if (first < 0) return;
        left = Math.min(left, first - 1);
        let last = line.length - 1;
        while (line[last] === '.') last--;
        right = Math.max(right, last + 1);
        top = Math.min(top, y - 1);
        bottom = Math.max(bottom, y + 1);
      });
    }
  const frames = {};
  for (const key of keys)
    frames[key] = sprite.frames[key].map((grid) =>
      grid.slice(top, bottom + 1).map((line) => line.slice(left, right + 1)),
    );
  return {
    ...sprite,
    name,
    size: [right - left + 1, bottom - top + 1],
    anchor: [ax - left, ay - top],
    frames,
  };
}

export function sheets({ body, sails, plan }) {
  if (!plan) return { sprites: [body] };
  if (plan.rigAsset) return { sprites: [body, sails], manifest: plan };
  // One four-layer hull and up to two six-frame rig sheets per heading.
  // A future loader can resolve each animation through sheetByFrame and
  // draw with that sprite's own anchor at the common world position.
  const sprites = [],
    sheetByFrame = {};
  for (const [heading, entry] of Object.entries(plan.headings)) {
    for (const part of ['body', 'rig_far', 'rig_near']) {
      const keys = Object.values(entry.layers).filter((key) =>
        part === 'body' ? !key.includes('_rig_') : key.endsWith(part),
      );
      if (!keys.length) continue;
      const name = body.name + '_' + heading + '_' + part;
      sprites.push(crop(part === 'body' ? body : sails, keys, name));
      for (const key of keys) sheetByFrame[key] = name;
    }
  }
  const { pivot, pixelsPerTile, drawOrder, headings } = plan;
  return { sprites, manifest: { pivot, pixelsPerTile, drawOrder, headings, sheetByFrame } };
}

if (import.meta.main) {
  mkdirSync(out, { recursive: true });
  const save = (name, data) => writeFileSync(new URL(name + '.json', out), JSON.stringify(data) + '\n');
  for (const id of argv[2] ? [argv[2]] : ids) {
    const source = bake(id);
    for (const wood of argv[3] ? [argv[3]] : finishes) {
      const art = finish(source, id, wood);
      const { sprites, manifest } = sheets(art);
      for (const sprite of sprites) save(sprite.name + '.sprite', sprite);
      if (manifest) save(art.body.name + (manifest.sheetByFrame ? '.fleet' : '.ship'), manifest);
    }
  }
}
