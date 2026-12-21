import { URL } from 'node:url';
// One model unit is one game pixel. Orthographic pitch matches the sloop.
import { readFileSync } from 'node:fs';
export const readAsset = (path) =>
  JSON.parse(readFileSync(new URL('../../packages/assets/' + path, import.meta.url), 'utf8'));
export const { colors } = readAsset('palette.json');
export const headings = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];
const pitch = Math.PI / 5;
const up = Math.sin(pitch),
  front = Math.cos(pitch);
export function camera(size, pivot, heading) {
  const angle = ((2 - headings.indexOf(heading)) * Math.PI) / 4;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const ground = ([x, y]) => [x * c - y * s, x * s + y * c];
  const project = (point) => {
    const [x, y] = ground(point),
      z = point[2];
    return [pivot[0] + x, pivot[1] - y * up - z * front, z * up - y * front, y];
  };
  const socket = (point) => project(point).slice(0, 2).map(Math.round);
  return { size, pivot, ground, project, socket };
}

// Resolve triangles and spars into one depth buffer before splitting layers.
// The rig reuses the bare hull depth, so near bulwarks occlude its feet.
export function paint(view, helm, base) {
  const [w, h] = view.size,
    n = w * h;
  const depth = base ? base.depth.slice() : new Float32Array(n).fill(-Infinity);
  const ink = new Array(n),
    group = new Array(n);
  const hinge = view.ground(helm)[1];
  let part = 'hull';
  function plot(x, y, z, across, color) {
    if (x < 1 || x >= w - 1 || y < 1 || y >= h - 1)
      throw Error('Fleet drawing exceeds frame at ' + [x, y]);
    const i = y * w + x;
    if (z < depth[i] - 0.001) return;
    depth[i] = z;
    ink[i] = color;
    group[i] =
      part === 'rig'
        ? across < hinge
          ? 'rig_near'
          : 'rig_far'
        : part === 'deck'
          ? 'deck'
          : across < hinge
            ? 'rail'
            : 'hull';
  }
  function triangle(a, b, c, color) {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      ex = c[0] - a[0],
      ey = c[1] - a[1],
      det = dx * ey - dy * ex;
    if (Math.abs(det) < 1e-6) return;
    const left = Math.floor(Math.min(a[0], b[0], c[0])),
      right = Math.ceil(Math.max(a[0], b[0], c[0]));
    const top = Math.floor(Math.min(a[1], b[1], c[1])),
      bottom = Math.ceil(Math.max(a[1], b[1], c[1]));
    for (let y = top; y < bottom; y++)
      for (let x = left; x < right; x++) {
        const X = x + 0.5 - a[0],
          Y = y + 0.5 - a[1];
        const u = (X * ey - Y * ex) / det,
          v = (Y * dx - X * dy) / det;
        if (u < -1e-6 || v < -1e-6 || u + v > 1.000001) continue;
        plot(
          x,
          y,
          a[2] * (1 - u - v) + b[2] * u + c[2] * v,
          a[3] * (1 - u - v) + b[3] * u + c[3] * v,
          color,
        );
      }
  }
  function quad(color, ...points) {
    const [a, b, c, d] = points.map(view.project);
    triangle(a, b, c, color);
    triangle(a, c, d, color);
  }
  function rod(color, p, q, r = 0.62) {
    const a = view.project(p),
      b = view.project(q),
      dx = b[0] - a[0],
      dy = b[1] - a[1];
    const length = Math.max(0.0001, dx * dx + dy * dy);
    const left = Math.floor(Math.min(a[0], b[0]) - r),
      right = Math.ceil(Math.max(a[0], b[0]) + r);
    const top = Math.floor(Math.min(a[1], b[1]) - r),
      bottom = Math.ceil(Math.max(a[1], b[1]) + r);
    for (let y = top; y < bottom; y++)
      for (let x = left; x < right; x++) {
        const X = x + 0.5 - a[0],
          Y = y + 0.5 - a[1],
          t = Math.max(0, Math.min(1, (X * dx + Y * dy) / length));
        if ((X - t * dx) ** 2 + (Y - t * dy) ** 2 <= r * r)
          plot(x, y, a[2] + t * (b[2] - a[2]) + r * 0.55, a[3] + t * (b[3] - a[3]), color);
      }
  }
  function box([x, y, z], l, b, height, top, side, end = side) {
    const face = (dz) =>
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([i, j]) => [x + (i * l) / 2, y + (j * b) / 2, z + dz]);
    const low = face(0),
      high = face(height);
    quad(top, ...high);
    low.forEach((p, i) => {
      const j = (i + 1) % 4;
      quad(i % 2 ? end : side, p, low[j], high[j], high[i]);
    });
  }
  function layers() {
    const result = {};
    function mark(key, i, c) {
      result[key] ??= new Array(n).fill('.');
      result[key][i] = c;
    }
    ink.forEach((color, i) => {
      mark(group[i], i, color);
      if ('S01'.includes(color)) return;
      for (const j of [i - w, i + w, i - 1, i + 1]) {
        if (depth[j] === -Infinity) mark(group[i], j, j === i + w ? 'S' : '0');
      }
    });
    return result;
  }
  return {
    depth,
    quad,
    rod,
    box,
    layers,
    setPart: (name) => {
      part = name;
    },
  };
}

const rgb = Object.fromEntries(
  Object.entries(colors).map(([k, s]) => [
    k,
    s
      .slice(1)
      .match(/../g)
      .map((c) => parseInt(c, 16)),
  ]),
);
const distance = (a, b) => rgb[a].reduce((sum, k, i) => sum + (k - rgb[b][i]) ** 2, 0);
// As on the Orchard Sloop, cluster single-pixel facets. Bridge diagonal
// rigging with a stair step before dropping isolated flecks.
export function rows(grid, [w, h]) {
  for (let i = 0; i < grid.length; i++) {
    const c = grid[i];
    if (c === '.') continue;
    const neighbors = [i - 1, i + 1, i - w, i + w];
    if (neighbors.some((j) => grid[j] === c)) continue;
    const side = neighbors.map((j) => grid[j]).filter((k) => k && k !== '.');
    if (side.length) {
      grid[i] = side.reduce((a, b) => (distance(c, a) <= distance(c, b) ? a : b));
    } else {
      const diagonal = [-1, 1].find((dx) => grid[i + dx - w] === c || grid[i + dx + w] === c);
      if (diagonal) grid[i + diagonal] = c;
      else grid[i] = '.';
    }
  }
  const result = [];
  for (let y = 0; y < h; y++) result.push(grid.slice(y * w, (y + 1) * w).join(''));
  return result;
}
