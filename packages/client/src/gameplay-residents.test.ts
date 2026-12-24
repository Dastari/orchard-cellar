import { readFileSync, writeFileSync } from 'node:fs';
import { createCanvas, GifEncoder } from '@napi-rs/canvas';
import { bootstrapContentRegistry } from '@orchard/sim';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import {
  drawResidentPortrait,
  drawWorldResident,
  npcLook,
  residentActivity,
  residentAside,
  residentRemark,
  residentRemarkVisible,
  warmResidentSheets,
} from './gameplay-residents.js';

const registry = bootstrapContentRegistry();
const ids = [
  'willow_innkeeper',
  'delve_quartermaster',
  'farmer_bob',
  'fisherman_fin',
  'willow_archivist',
  'willow_harbour_guide',
  'willow_resident_farmer',
  'willow_resident_orchard',
  'willow_storekeeper',
  'marlow',
  'willow_cook',
  'willow_carpenter',
  'willow_resident_gardener',
  'willow_smith',
  'willow_furnisher',
  'willow_resident_reader',
];
const npc = (kind: string, activity = 'work') => {
  const look = npcLook(registry.npcs.get('npc:' + kind)!, activity);
  return look && 'dress' in look ? look : undefined;
};
const canvas = createCanvas(960, ids.length * 164);
const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
beforeAll(async () => {
  await warmResidentSheets();
  vi.stubGlobal('document', { createElement: () => createCanvas(64, 64) });
  ctx.imageSmoothingEnabled = false;
});
afterAll(() => vi.unstubAllGlobals());

it('retains authored identities, wardrobe state and unsupported art', () => {
  expect(npc('willow_innkeeper', 'walking')?.dress.outfit).toBe('travel');
  expect(npc('willow_innkeeper', 'sleep')?.dress.outfit).toBe('sleep');
  expect(npc('willow_innkeeper', 'travel')?.person).toBe(npc('willow_innkeeper')?.person);
  expect(npc('horse')).toBeUndefined();
  expect(
    npcLook({ ...registry.npcs.get('npc:willow_innkeeper')!, actorAsset: 'replacement' }, 'work'),
  ).toBeUndefined();
});

it('renders native gameplay portraits and all four directions for villagers', () => {
  const rows = [
    ...ids.map((id) => npc(id)),
  ];
  ctx.fillStyle = '#222e36';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  rows.forEach((look, i) => {
    const y = i * 164;
    expect(look, ids[i]).toBeDefined();
    expect(drawResidentPortrait(ctx, look, { x: 160, y: y + 26, width: 92, height: 92 })).toBe(true);
    ctx.fillStyle = '#fff1cc';
    ctx.font = '18px sans-serif';
    ctx.fillText(
      registry.npcs.get('npc:' + ids[i])!.displayName,
      24,
      y + 80,
    );
    (['down', 'right', 'up', 'left'] as const).forEach((dir, j) => {
      expect(
        drawWorldResident(
          ctx,
          look,
          86 + j * 43,
          y / 4 + 37,
          dir,
          true,
          2,
          0,
          0,
          4,
        ),
      ).toBeDefined();
    });
  });
  if (process.env.RESIDENT_PROOF) writeFileSync(process.env.RESIDENT_PROOF, canvas.toBuffer('image/png'));
});

it('takes the portrait directly from each world face without the held prop', () => {
  const world = createCanvas(64, 64);
  const portrait = createCanvas(20, 20);
  for (const look of [
    ...ids.map((id) => npc(id)),
  ]) {
    const scene = world.getContext('2d');
    const head = portrait.getContext('2d');
    scene.clearRect(0, 0, 64, 64);
    head.clearRect(0, 0, 20, 20);
    drawWorldResident(scene as unknown as CanvasRenderingContext2D, look, 32, 47, 'down', false, 0, 0, 0, 1);
    drawResidentPortrait(head as unknown as CanvasRenderingContext2D, look, {
      x: 0,
      y: 0,
      width: 20,
      height: 20,
    });
    const pixels = head.getImageData(0, 0, 20, 20).data;
    expect(pixels.some((value) => value !== 0)).toBe(true);
    expect(pixels).toEqual(scene.getImageData(22, 16, 20, 20).data);
  }
});

it('renders every human activity through the production sheet loader', () => {
  const sheet = createCanvas(64 * 6 * 4, 64 * 6);
  const scene = sheet.getContext('2d') as unknown as CanvasRenderingContext2D;
  scene.fillStyle = '#456455';
  scene.fillRect(0, 0, sheet.width, sheet.height);
  const directions = ['down', 'right', 'up', 'left'] as const;
  const rows = ['sleep', 'sitting', 'eating', 'working', 'washing', 'walking'].map((activity, i) => ({
    look: npc(
      [
        'willow_cook',
        'willow_archivist',
        'willow_innkeeper',
        'willow_smith',
        'willow_carpenter',
        'willow_furnisher',
      ][i]!,
      activity,
    ),
  }));
  rows.forEach(({ look }, row) => {
    for (let frame = 0; frame < 6; frame++) {
      const anchors = directions.map((dir, i) => {
        const x = 32 + 64 * (i * 6 + frame),
          y = row * 64 + 47;
        const result = drawWorldResident(
          scene,
          look,
          x,
          y,
          dir,
          look?.dress.outfit === 'travel',
          frame,
          0,
          0,
          1,
        );
        expect(result, [row, dir, frame].join('/')).toBeDefined();
        return result!.hand.x - x;
      });
      expect(anchors[1]! + anchors[3]!).toBe(0);
    }
  });
  const pixels = (row: number) =>
    Buffer.from(scene.getImageData(0, row * 64, 384, 64).data).toString('base64');
  expect(new Set(rows.map((_, i) => pixels(i))).size).toBe(rows.length);
  if (process.env.RESIDENT_LAYERS) {
    writeFileSync(process.env.RESIDENT_LAYERS, sheet.toBuffer('image/png'));
    const loop = createCanvas(256, sheet.height);
    const painter = loop.getContext('2d');
    const gif = new GifEncoder(loop.width, loop.height, { repeat: 0 });
    for (let frame = 0; frame < 6; frame++) {
      for (let d = 0; d < 4; d++)
        painter.drawImage(sheet, (d * 6 + frame) * 64, 0, 64, sheet.height, d * 64, 0, 64, sheet.height);
      const data = painter.getImageData(0, 0, loop.width, loop.height).data;
      gif.addFrame(new Uint8Array(data.buffer), loop.width, loop.height, {
        delay: 150,
      });
    }
    writeFileSync(process.env.RESIDENT_LAYERS + '.gif', gif.finish());
  }
});

it('keeps all sixteen named residents drawable throughout each activity', () => {
  expect(ids.map((id) => 'npc:' + id).sort()).toEqual(
    [...registry.npcs.values()]
      .filter((n) => n.actorAsset?.startsWith('npc_cf_'))
      .map((n) => n.id)
      .sort(),
  );
  for (const id of ids)
    for (const activity of ['sleep', 'sitting', 'eating', 'working', 'washing', 'walking']) {
      const look = npc(id, activity);
      for (const dir of ['down', 'right', 'up', 'left'] as const)
        for (let i = 0; i < 6; i++) {
          expect(
            drawWorldResident(ctx, look, 32, 47, dir, activity === 'walking', i, 0, 0, 1),
            [id, activity, dir, i].join('/'),
          ).toBeDefined();
        }
    }
});

it('keeps all sixteen asides bounded and never displays private routine text', () => {
  const npcRow = {
    wanderDirection: 'break',
    moving: false,
    residentMood: 'bright',
    residentAction: 'wash',
    line: 'private',
  };
  for (const id of ids) {
    const definition = registry.npcs.get('npc:' + id)!;
    const aside = residentAside(definition, npcRow)!;
    expect(aside).toBe("I'm feeling good. Just washing up.");
    expect(aside.length).toBeLessThanOrEqual(40);
    expect(
      residentAside(definition, {
        ...npcRow,
        residentMood: 'private',
        residentAction: 'private',
      }),
    ).toBeUndefined();
  }
  expect(residentAside(null, npcRow)).toBeUndefined();
  expect(residentActivity({ ...npcRow, moving: true })).toBe('walking');
  expect(residentActivity({ ...npcRow, wanderDirection: 'fish_cast' })).toBe('fish_cast');
  expect(residentActivity({ wanderDirection: 'break', moving: false })).toBe('sit');
  for (const [residentAction, pose] of Object.entries({
    meal: 'eat',
    service: 'work',
    wash: 'wash',
    rest: 'sit',
    sleep: 'sleep',
  })) {
    expect(npc(ids[0]!, residentActivity({ ...npcRow, residentAction }))?.dress.pose).toBe(pose);
  }
});

it('says a line once in a bubble, and keeps it out of the action hint', () => {
  const line = '7:On my way.';
  let remark = residentRemark(null, undefined, 0);
  expect(residentRemarkVisible(remark, undefined, 0)).toBe(false);
  remark = residentRemark(remark, line, 1_000);
  expect(residentRemarkVisible(remark, line, 1_000)).toBe(true);
  expect(residentRemarkVisible(remark, line, 7_000)).toBe(false);
  // One step away and back: the same words are not said again at once.
  remark = residentRemark(residentRemark(remark, undefined, 8_000), line, 9_000);
  expect(residentRemarkVisible(remark, line, 9_000)).toBe(false);
  // New words are said at once, old ones after a while.
  const other = residentRemark(remark, '7:Zzz...', 9_000);
  expect(residentRemarkVisible(other, '7:Zzz...', 9_000)).toBe(true);
  expect(residentRemarkVisible(residentRemark(remark, line, 70_000), line, 70_000)).toBe(true);
  const main = readFileSync(new URL('./overworld-main.ts', import.meta.url), 'utf8');
  expect(main).toContain("feedbackSpeech.push({ id: `aside:");
  expect(main).not.toMatch(/prompt:[^\n]*aside/);
});
