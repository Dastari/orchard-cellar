import { distance, type Point } from '../../sim/src/pixel-magic.js';
import { MagicEncounter, type Spell } from './encounter.js';
import { BasicObjectLight } from '../../engine/src/basic-object-light.js';
import type { PointLight } from '../../engine/src/lighting.js';
import { installCanvasDetail } from '../../engine/src/world-detail.js';
import type { WorldDepthItem } from '../../engine/src/renderer.js';
import { FIXED_UNITS_PER_PIXEL as U } from '../../sim/src/index.js';
import { labBook } from './book.js';
import type { MagicCast } from '@orchard/world-bindings/types';
import { SpellStage } from '../src/spell-stage.js';
export const stage = new SpellStage();
const light = new BasicObjectLight(), owner = { toHexString: () => 'caster' };
/** The practice encounter's casts in the shape of the replicated rows. */
function* rows(s: MagicEncounter): Generator<MagicCast> {
  for (const c of s.casts) yield { id: BigInt(c.id), owner, spaceId: 1, spell: c.spell, focus: 'ash_staff', x: s.caster.x * U, y: s.caster.y * U, aimX: c.aim.x * U, aimY: c.aim.y * U,
    start: BigInt(c.start), release: BigInt(c.release ?? 0), impact: BigInt(c.release === undefined ? 0 : c.impact ?? c.release + Math.max(1, Math.ceil(distance(c.origin, c.aim) / 12))), expires: 0n, power: 0, target: 0n,
    cells: c.cells.reduce((mask, cell) => mask | 1 << Math.round((cell.x - c.aim.x) / 16) + 1 + (Math.round((cell.y - c.aim.y) / 16) + 1) * 3, 0) } as unknown as MagicCast;
}
export function garden() {
  const plots = Array.from({ length: 9 }, (_, i) => ({
    x: 216 + (i % 3) * 16,
    y: 120 + Math.floor(i / 3) * 16,
    wet: false,
    eligible: true,
  }));
  return new MagicEncounter({ x: 64, y: 98, facing: 1 }, plots, [
    { x: 256, y: 72, radius: 10, hp: 100 },
    { x: 154, y: 118, radius: 9 },
  ]);
}

/** `night`: 0 is noon, 1 is midnight. Draws two pixels for each native one. */
export function render(ctx: CanvasRenderingContext2D, s: MagicEncounter, tick: number, night: number, calm: boolean, selected: Spell, pointer?: Point) {
  ctx.setTransform(2, 0, 0, 2, 0, 0); ctx.imageSmoothingEnabled = false;
  const box = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), w, h);
  };
  box(0, 0, 352, 192, '#203a3c');
  for (let i = 0; i < 850; i++) {
    const x = (i * 131) % 352,
      y = (i * i * 13 + i * 47) % 193;
    box(x, y, 2 + (i % 4), 1, i % 2 ? '#274646' : '#1b3438');
    if (i % 13 === 0) box(x, y - 2, 1, 3, '#3d6253');
  }
  function pine(x: number, y: number) {
    box(x - 3, y - 12, 6, 14, '#161f2b');
    for (let j = 0; j < 3; j++) {
      for (let i = 0; i < 7; i++) {
        const r = 2 + i * 2 - j;
        box(x - r, y - 24 + i * 3 - j * 9, 2 * r, 4, '#101f2d');
        box(x - r + 1, y - 24 + i * 3 - j * 9, r + 2, 2, '#285052');
        box(x - r + 1, y - 24 + i * 3 - j * 9, 3, 1, '#477468');
      }
    }
  }
  for (let i = 0; i < 21; i++) pine(i * 18, 29 + ((i * 7) % 14));
  for (let i = 0; i < 12; i++) {
    pine(i % 2 ? 5 : 346, 54 + i * 14);
  }
  for (let i = 0; i < 20; i++) pine(i * 19, 224 - ((i * 7) % 15));
  for (const p of s.plots) {
    box(p.x - 8, p.y - 8, 16, 16, '#302638');
    box(p.x - 7, p.y - 7, 14, 14, p.wet ? '#3c394b' : '#96614b');
    for (let i = -4; i <= 4; i += 4) box(p.x - 5, p.y + i, 10, 2, p.wet ? '#232d42' : '#68403b');
    if (p.wet) box(p.x + 2, p.y + 3, 3, 1, '#86dbea');
    box(p.x, p.y - 2, 1, 5, '#97bb56');
    box(p.x - 3, p.y - 2, 3, 2, '#4e985a');
    box(p.x + 1, p.y - 4, 3, 3, '#c4db6d');
  }
  for (const b of s.bodies) {
    if (b.hp === undefined) {
      box(b.x - 9, b.y - 6, 18, 13, '#141e2c');
      box(b.x - 7, b.y - 9, 14, 12, '#455064');
      box(b.x - 6, b.y - 9, 9, 3, '#778399');
      continue;
    }
    const { x, y } = b;
    box(x - 2, y, 4, 19, '#a87749');
    box(x - 9, y + 18, 18, 2, '#131e25');
    if (!b.hp) continue;
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = [
        '#331f31',
        '#a56442',
        '#dba563',
        '#fde6ac',
        '#fde6ac',
        '#ba4741',
        '#ba4741',
        '#fde6ac',
        '#fde6ac',
        '#ba4741',
      ][i]!;
      for (let j = -10; j <= 10; j++)
        for (let k = -10; k <= 10; k++)
          if (j * j + k * k <= (10 - i) ** 2) ctx.fillRect(x + j, y + k, 1, 1);
    }
    box(x - 13, y - 18, 26, 3, '#151c28');
    box(x - 13, y - 18, (26 * b.hp) / 100, 2, '#fd7653');
    if ((b.burnUntil ?? 0) > s.tick)
      for (let i = 0; i < 6; i++)
        box(x - 8 + i * 3, y - 6 - ((s.tick + i * 7) % 9), 2, 4, i % 2 ? '#fd7836' : '#ffcd61');
  }
  const { x, y, facing } = s.caster;
  const sprite = [
    '      ll    ',
    '     hhhl   ',
    '    hhhhhl  ',
    '   vhvvvvv  ',
    ' vvvvvvvvvv ',
    '   dssssds  ',
    '   dssdsds  ',
    '   dhssss   ',
    '  gggggggg  ',
    '  vvhhvv s  ',
    ' vvvhhvv    ',
    ' vvhhvvvv   ',
    'vvvvvvvvvv  ',
    '  dd  dd    ',
  ];
  const ink: Record<string, string> = {
    l: '#cec1ff',
    h: '#967bdd',
    v: '#513f87',
    d: '#171b30',
    s: '#ffcd92',
    g: '#ffc055',
  };
  box(x - 10, y - 1, 20, 3, '#11242c');
  sprite.forEach((row, j) =>
    [...row].forEach((ch, i) => {
      if (ch !== ' ') box(x + (i - 5) * 2 * facing, y - 28 + j * 2, 2, 2, ink[ch]!);
    }),
  );
  const tip = s.tip;
  box(tip.x - 1, tip.y, 2, 16, '#aa7548');
  box(tip.x - 2, tip.y - 2, 5, 5, '#563958');
  box(tip.x - 1, tip.y - 1, 3, 3, '#ffe695');
  ctx.setTransform(1, 0, 0, 1, 0, 0); installCanvasDetail(ctx, 2);
  const lights: PointLight[] = [], items: WorldDepthItem[] = [], shade = (day: number, dark: number) => Math.round(day + (dark - day) * night), ambient = { r: shade(255, 62), g: shade(255, 64), b: shade(255, 86) };
  stage.update({ rows: rows(s), book: labBook, space: 1, tick, anchors: new Map([['caster', { x, y: y + 8, tip, hand: { x: tip.x, y: tip.y + 12 }, holding: true }]]), project: () => 0, own: 'caster', centreX: 176, centreY: 96, calm });
  stage.enqueue(items, ctx, 0, 0, 2, 0); for (const item of items) item.draw();
  stage.pushLights(lights); light.composite(ctx, 704, 384, 2, 0, 0, ambient, lights); stage.compose(ctx, 0, 0, 2, ambient, false);
  ctx.setTransform(2, 0, 0, 2, 0, 0); ctx.lineWidth = 1;
  if (pointer && selected !== 'wisp') {
    const { aim, reason } = s.preview(selected, pointer);
    ctx.strokeStyle = reason ? '#f28279' : '#aeeec6';
    if (selected === 'rain') {
      ctx.strokeRect(aim.x - 24.5, aim.y - 24.5, 49, 49);
      for (const p of s.footprint(aim)) ctx.strokeRect(p.x - 6.5, p.y - 6.5, 13, 13);
    } else {
      ctx.strokeRect(Math.floor(aim.x) - 4.5, Math.floor(aim.y) - 4.5, 9, 9);
    }
  } else if (!s.casts.some((c) => c.spell === selected)) {
    ctx.strokeStyle = '#f3dba479';
    if (selected === 'rain') ctx.strokeRect(207.5, 111.5, 49, 49);
    if (selected === 'fire') ctx.strokeRect(242.5, 58.5, 27, 27);
  }
  return stage.lights;
}
