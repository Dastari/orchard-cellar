import { describe, expect, it } from 'vitest';
import { CAMP_COLOURS, CAMP_SIGNS, CAMP_STAMP_NAMES, CAMP_STAMPS, campFeet, campTileFree, placeCamp } from './camp-stamps.js';
import { bootstrapContentDefinitions } from './content/bootstrap-registry.js';
import { JOIN_BOUNDS, objectBounds } from './object-bounds.js';

// This package does without the types of Node, so its file reader is named here.
const node: string = 'node:fs', { readFileSync } = await import(node) as { readFileSync(file: URL, encoding: 'utf8'): string };
const frames = (asset: string) => (JSON.parse(readFileSync(new URL(`../../assets/props/${asset}.sprite.json`, import.meta.url), 'utf8')) as { frames: Record<string, readonly unknown[]> }).frames;
const objects = new Map(bootstrapContentDefinitions().flatMap((entry) => (entry.kind === 'object' ? [[entry.id as string, entry] as const] : [])));

/** Which pixels a player can stand on, by their foot point, when they come in from the south. */
function walk(name: typeof CAMP_STAMP_NAMES[number]) {
  const { wide, deep, pieces } = placeCamp(name), width = wide * 16, height = (deep + 1) * 16, seen = new Uint8Array(width * height);
  for (const [l, t, r, b] of pieces.flatMap(campFeet)) for (let y = Math.max(0, t + 7); y < Math.min(height, b + 12); y += 1) for (let x = Math.max(0, l - 3); x < Math.min(width, r + 4); x += 1) seen[y * width + x] = 2;
  const queue = [(height - 1) * width + 8]; seen[queue[0]!] = 1;
  for (let at = queue.pop(); at !== undefined; at = queue.pop()) for (const next of [at % width > 0 ? at - 1 : at, at % width < width - 1 ? at + 1 : at, at - width, at + width]) if (next >= 0 && next < seen.length && seen[next] === 0) { seen[next] = 1; queue.push(next); }
  return ({ tileX, tileY }: { tileX: number; tileY: number }) => seen[((tileY + 1) * 16 - 1) * width + tileX * 16 + 8] === 1;
}

describe('the pieces of a camp', () => {
  it('each sign has an object with a picture, in every colour of its cloth', () => {
    for (const [sign, { object, asset, coloured, touch }] of Object.entries(CAMP_SIGNS)) {
      const looks = [object, ...(touch?.looks ?? []), ...(coloured ? CAMP_COLOURS.filter((colour) => colour !== 'plain').map((colour) => `${object}_${colour}`) : [])];
      for (const look of looks) {
        const sprite = objects.get(look)?.components.sprite; expect(sprite, `${sign} ${look}`).toBeDefined();
        expect(sprite!.asset).toBe(asset); expect(frames(asset)[sprite!.animationByState!.default!], look).toBeDefined();
      }
    }
  });
  it('a thing stands on the same feet whether it is broken, being mended or whole, so a quest never shuts a way', () => {
    for (const { object, touch } of Object.values(CAMP_SIGNS)) if (touch !== undefined) {
      expect(touch.looks.at(-1)).toBe(object); expect(new Set(touch.looks).size).toBe(touch.looks.length);
      if (touch.does === 'light') expect(objects.get(object)!.components.sprite!.animationByState!.lit, object).toBeDefined(); else expect(touch.looks.length, object).toBeGreaterThan(1);
      expect(new Set(touch.looks.map((look) => JSON.stringify([objects.get(look)!.components.sprite!.asset, objects.get(look)!.components.collision]))).size, object).toBe(1);
    }
  });
  it('a gate shut is wider than a person and a gate open lets one through', () => {
    for (const [open, shut] of [['prop_camp_gate_open', 'prop_camp_gate'], ['prop_camp_pen_gate_open', 'prop_camp_pen_gate']] as const) {
      const [left, right] = objectBounds(open)!.feet; expect(right![0] - left![2]).toBeGreaterThanOrEqual(12);
      expect(objectBounds(shut)!.feet).toHaveLength(1);
    }
  });
});

describe.each(CAMP_STAMP_NAMES)('the stamp %s', (name) => {
  const camp = placeCamp(name), { rows, people } = CAMP_STAMPS[name], reached = walk(name);
  it('is a whole drawing: rows of one length, every sign known, everybody in it once', () => {
    expect(new Set(rows.map(({ length }) => length)).size).toBe(1);
    const digits = [...rows.join('')].filter((mark) => /\d/u.test(mark)); expect([...digits].sort()).toEqual(Object.keys(people).sort());
    for (const mark of rows.join('')) expect('.- h'.includes(mark) || /\d/u.test(mark) || CAMP_SIGNS[mark] !== undefined, mark).toBe(true);
    for (const { job } of camp.people) expect(job).toMatch(/^[a-z ]+$/u);
  });
  it('has no two things on one piece of ground', () => {
    const feet = camp.pieces.map((piece) => ({ piece, boxes: campFeet(piece) }));
    feet.forEach((one, at) => feet.slice(at + 1).forEach((other) => {
      // The logs of a row, and the ends of a wall beside its gate, stand close together on purpose.
      if (['#x=GWgDd'].some((close) => close.includes(one.piece.sign) && close.includes(other.piece.sign))) return;
      for (const [l, t, r, b] of one.boxes) for (const [L, T, R, B] of other.boxes) expect(r <= L || R <= l || b <= T || B <= t, `${one.piece.sign} ${one.piece.tileX},${one.piece.tileY} and ${other.piece.sign} ${other.piece.tileX},${other.piece.tileY}`).toBe(true);
    }));
  });
  it('can be walked: everybody, every mount and every thing for a quest is reached from outside', () => {
    const feet = camp.pieces.flatMap(campFeet);
    for (const spot of [...camp.people, ...camp.mounts, ...camp.touches.map(({ stand }) => stand)]) { expect(campTileFree(feet, spot), `${spot.tileX},${spot.tileY} is free`).toBe(true); expect(reached(spot), `${spot.tileX},${spot.tileY} is reached`).toBe(true); }
  });
  it('shows everybody: no place of a person or a mount lies behind something tall', () => {
    for (const piece of camp.pieces) {
      const { family } = CAMP_SIGNS[piece.sign]!, bounds = objectBounds(piece.asset), tall = family === undefined ? bounds?.height : JOIN_BOUNDS[family]!.height;
      // Whoever cooks stands behind the pots and looks over them.
      if (tall === undefined || piece.sign === 'K') continue;
      campFeet(piece).forEach(([left, top, right], at) => {
        const height = typeof tall === 'number' ? tall : tall[at] ?? 0;
        for (const { tileX, tileY } of [...camp.people, ...camp.mounts]) {
          const x = tileX * 16 + 8, y = (tileY + 1) * 16 - 9; // the middle of their feet
          expect(x > left && x < right && y < top && y > top - height + 12, `${tileX},${tileY} behind ${piece.sign}`).toBe(false);
        }
      });
    }
  });
  it('stands anywhere, in any colour, with the same things to touch', () => {
    const there = placeCamp(name, { tileX: 500, tileY: 90 }, 'blue');
    expect(there.pieces.map(({ asset, tileX, tileY, mask }) => ({ asset, tileX: tileX - 500, tileY: tileY - 90, mask }))).toEqual(camp.pieces.map(({ asset, tileX, tileY, mask }) => ({ asset, tileX, tileY, mask })));
    expect(there.touches.map(({ id }) => id)).toEqual(camp.touches.map(({ id }) => id)); expect(new Set(camp.touches.map(({ id }) => id)).size).toBe(camp.touches.length);
    for (const { object } of there.pieces) expect(objects.has(object), object).toBe(true);
  });
});

it('every camp gives a quest something to do', () => { for (const name of CAMP_STAMP_NAMES) if (name !== 'pen') expect(placeCamp(name).touches.length, name).toBeGreaterThan(0); });
