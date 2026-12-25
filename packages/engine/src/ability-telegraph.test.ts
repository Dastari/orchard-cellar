import { describe, expect, it } from 'vitest';
import { commitAbility, FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED as T, WARNING_LEAD_TICKS, type CombatAbilityFields } from '@orchard/sim';
import { drawAbilityWarning, drawEnemyPatch, warningOverDark } from './ability-telegraph.js';

type Arc = { x: number; y: number; radius: number; from: number; to: number };
/** Writes down every filled shape: its arcs and the colour it was filled with. */
function paper() {
  const fills: { colour: string; arcs: Arc[]; alpha: number }[] = []; let arcs: Arc[] = [], corners: number[][] = []; const clips: number[][][] = [];
  const context = { fillStyle: '', strokeStyle: '', lineWidth: 0, lineCap: '', globalAlpha: 1, save() {}, restore() {}, closePath() {}, moveTo(x: number, y: number) { corners = [[x, y]]; }, lineTo(x: number, y: number) { corners.push([x, y]); }, clip() { clips.push(corners); }, stroke() {}, setLineDash() {},
    beginPath() { arcs = []; }, arc(x: number, y: number, radius: number, from: number, to: number) { arcs.push({ x, y, radius, from, to }); },
    fill() { fills.push({ colour: context.fillStyle, arcs, alpha: context.globalAlpha }); } };
  return { context: context as unknown as CanvasRenderingContext2D, fills, clips };
}
const view = { cameraX: 0, cameraY: 0, scale: 1, projectY: (_x: number, y: number) => y - 8 };
const base = { reachTiles: 4, windUpTicks: 20, activeTicks: 4, recoveryTicks: 10, cooldownTicks: 100 } as const;
const drawn = (fields: Partial<CombatAbilityFields> & Pick<CombatAbilityFields, 'form'>, tick: bigint) => {
  const ability = { ...base, ...fields } as CombatAbilityFields, page = paper();
  drawAbilityWarning(page.context, ability, commitAbility(ability, 100n, 100n, { x: 0, y: 0 }, { x: 2 * T, y: 0 }), tick, view);
  return page.fills;
};
const pixels = (tiles: number) => tiles * T / FIXED_UNITS_PER_PIXEL;

describe('the warning of an ability', () => {
  it('shows the whole shape from its first tick, and fills up three ticks before the blow', () => {
    const whole = (tick: bigint) => drawn({ form: 'ring' }, tick)[0]!.arcs[0]!.radius, grown = (tick: bigint) => drawn({ form: 'ring' }, tick)[1]!.arcs[0]!.radius;
    expect([whole(100n), whole(110n)]).toEqual([pixels(4), pixels(4)]);
    expect(grown(100n)).toBe(0); expect(grown(108n)).toBeGreaterThan(0); expect(grown(108n)).toBeLessThan(pixels(4));
    expect(grown(120n - BigInt(WARNING_LEAD_TICKS))).toBe(pixels(4));
  });
  it('turns to another colour while it harms, and goes when it is over', () => {
    const before = drawn({ form: 'arc', degrees: 90 }, 119n), now = drawn({ form: 'arc', degrees: 90 }, 120n);
    expect(now).toHaveLength(1); expect(before.map(fill => fill.colour)).not.toContain(now[0]!.colour);
    expect(drawn({ form: 'arc', degrees: 90 }, 124n)).toEqual([]);
  });
  it('opens an arc as wide as it hits, stands on raised ground, and leaves the middle of a ring free', () => {
    const [arc] = drawn({ form: 'arc', degrees: 90 }, 100n)[0]!.arcs;
    expect(arc!.to - arc!.from).toBeCloseTo(Math.PI / 2); expect(arc!.y).toBe(-8);
    expect(drawn({ form: 'ring', innerTiles: 1 }, 100n)[0]!.arcs.map(part => part.radius)).toEqual([pixels(4), pixels(1)]);
  });
  it('shows every line of a volley, and each missile where it is', () => {
    expect(drawn({ form: 'volley', count: 3, degrees: 40, widthTiles: 0.5 }, 100n)).toHaveLength(6);
    const flying = drawn({ form: 'shot', widthTiles: 0.5 }, 121n);
    expect(flying).toHaveLength(2); expect(flying[1]!.arcs[0]).toMatchObject({ x: pixels(2), radius: 3 });
    // What has a drawing of its own needs no dot.
    expect(drawn({ form: 'shot', widthTiles: 0.5, projectile: 'foe_stone' }, 121n)).toHaveLength(1);
  });
  it('shows where each stone falls until it has fallen, and nothing for what harms nobody', () => {
    const stones = { form: 'lob', count: 3, everyTicks: 10, widthTiles: 1, activeTicks: 30 } as const;
    expect(drawn(stones, 100n)).toHaveLength(6); expect(drawn(stones, 125n)).toHaveLength(4);
    expect(drawn({ form: 'self' }, 100n)).toEqual([]);
  });
});
it('a warning ends where the blow does, and the ground behind stays as it is', () => {
  const wave = { ...base, form: 'shot', widthTiles: 2 } as CombatAbilityFields, cast = commitAbility(wave, 100n, 100n, { x: 0, y: 0 }, { x: 2 * T, y: 0 });
  const clips = (reached: { x: number; y: number }[] | null) => { const page = paper(); drawAbilityWarning(page.context, wave, cast, 110n, view, reached); return page.clips; };
  expect(clips(null)).toEqual([]);
  expect(clips([{ x: 0, y: 0 }, { x: T, y: 0 }, { x: T, y: T }])).toEqual([[[0, -8], [pixels(1), -8], [pixels(1), pixels(1) - 8]]]);
});
it('a warning shines through the night, the more the darker it is, and never by day', () => {
  const [day, moon, dark] = [{ r: 255, g: 250, b: 240 }, { r: 90, g: 100, b: 130 }, { r: 20, g: 20, b: 32 }].map(warningOverDark) as [number, number, number];
  expect(day).toBe(0); expect(moon).toBeGreaterThan(0); expect(dark).toBeGreaterThan(moon); expect(dark).toBeLessThan(0.6);
});
it('what shelters has a whole edge, what harms a broken one', () => {
  const dashes = (shelter: boolean) => { let seen = 0; const page = paper(); (page.context as { setLineDash: unknown }).setLineDash = () => { seen++; };
    drawEnemyPatch(page.context, 'rubble', { x: 0, y: 0, radius: T, until: 200n }, 100n, view, shelter); return seen; };
  expect([dashes(true), dashes(false)]).toEqual([0, 1]);
});
it('ground that stays is drawn as wide as it harms, and fades before it goes', () => {
  const patch = { x: 0, y: 0, radius: 2 * T, until: 200n }, at = (tick: bigint) => { const page = paper(); drawEnemyPatch(page.context, 'frost', patch, tick, view); return page.fills; };
  expect(at(100n)[0]).toMatchObject({ alpha: 1, arcs: [{ radius: pixels(2) }] });
  expect(at(195n)[0]!.alpha).toBeLessThan(0.7); expect(at(200n)).toEqual([]);
});
it('smoke rises in puffs that stay near the patch, move with time and never cover it whole', () => {
  const at = (ground: 'smoke' | 'frost', tick: bigint) => { const page = paper(); drawEnemyPatch(page.context, ground, { x: 0, y: 0, radius: 2 * T, until: 900n }, tick, view); return page.fills; };
  const puffs = at('smoke', 100n).slice(at('frost', 100n).length);
  expect(puffs).toHaveLength(14);
  for (const { alpha, arcs: [arc] } of puffs) { expect(alpha).toBeLessThanOrEqual(0.5); expect(Math.hypot(arc!.x, arc!.y + 8)).toBeLessThan(pixels(2) + 12); }
  expect(at('smoke', 110n).at(-1)!.arcs[0]!.y).not.toBe(puffs.at(-1)!.arcs[0]!.y);
});
