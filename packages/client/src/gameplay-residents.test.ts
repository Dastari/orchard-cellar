import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createCanvas, ImageData, type Canvas } from '@napi-rs/canvas';
import { setWorldDetail } from '@orchard/engine/world-detail';
import { bootstrapContentRegistry } from '@orchard/sim';
import { actorPose, facesLeft, wardrobeArt, wardrobeFigures } from '@orchard/ui/wardrobe';
import { wardrobeFetch } from '@orchard/ui/wardrobe/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import {
  drawResidentPortrait,
  drawTuckedResident,
  drawWorldResident,
  npcLook,
  residentActivity,
  residentAside,
  residentWords,
  SpokenRemarks,
  villagers,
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
const activities = ['work', 'walking', 'working', 'eating', 'washing', 'sitting', 'sleep'] as const;
const directions = ['down', 'right', 'up', 'left'] as const;
const npc = (kind: string, activity = 'work') => npcLook(registry.npcs.get('npc:' + kind)!, activity)!;
const page = (width = 64, height = 64) => {
  const canvas = createCanvas(width, height);
  return { canvas, context: canvas.getContext('2d') as unknown as CanvasRenderingContext2D };
};
const pixels = (canvas: Canvas) => {
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  return new Uint32Array(new Uint8ClampedArray(data).buffer);
};
beforeAll(async () => {
  vi.stubGlobal('fetch', await wardrobeFetch());
  vi.stubGlobal('ImageData', ImageData);
  vi.stubGlobal('document', { createElement: () => createCanvas(64, 64) });
  await warmResidentSheets(1);
  await warmResidentSheets(2);
}, 30_000);
afterAll(() => vi.unstubAllGlobals());

it('knows everybody of the village, in their clothes for work, the way and the night', () => {
  const people = [...registry.npcs.values()].filter((n) => n.actorAsset?.startsWith('npc_cf_') && !n.outfit).map((n) => n.id);
  // The law of the town has people of its own. They wear an outfit from the wardrobe, day and night the same one, as the people of the roads do.
  for (const id of ['quay_night_buyer', 'town_guard_east', 'town_guard_west']) expect(registry.npcs.get(`npc:${id}`)?.outfit, id).toBeDefined();
  expect(ids.map((id) => 'npc:' + id).sort()).toEqual(people.sort());
  expect([...villagers.keys()].sort()).toEqual(people);
  const clothes = (activity: string) => npc('willow_innkeeper', activity).figure.worn!.body!.piece;
  expect([clothes('work'), clothes('travel'), clothes('sleep')]).toEqual(['body_villager_white_brown', 'body_villager_purple', 'body_villager_white_brown']);
  expect(npc('fisherman_fin', 'sleep').figure.worn!.body!.piece).toBe('body_villager_white_brown');
  expect(npcLook(registry.npcs.get('npc:horse') ?? null, 'work')).toBeUndefined();
  expect(npcLook({ ...registry.npcs.get('npc:willow_innkeeper')!, actorAsset: 'replacement' }, 'work')).toBeUndefined();
});

// BUG-195: fifteen of them were put together from the old coarse parts although redrawn sheets existed.
it('draws nobody from the old coarse parts who has a redrawn sheet', () => {
  const redrawn = new Set(readdirSync(new URL('../../assets/detail/creatures/', import.meta.url)).map((file) => file.replace('.hd2.png', '')));
  const people = [...registry.npcs.values()].filter(({ ai, actorAsset }) => (ai.kind === 'stationary' || ai.kind === 'fishing_cycle') && actorAsset !== undefined && redrawn.has(actorAsset)).filter(({ outfit, child }) => outfit === undefined && child !== true); // gameplay-people-cast.test.ts looks at the others, and a child is a drawing of its own
  expect(people.length).toBeGreaterThanOrEqual(ids.length);
  const { wardrobe } = wardrobeArt;
  for (const person of people) for (const activity of activities) {
    const look = npcLook(person, activity)!;
    // Their own face, never one that is there already in the wardrobe of the players.
    if (!person.outfit) expect(look.figure.worn!.head!.piece, person.id).toBe(person.id.replace('npc:', 'head_'));
    for (const facing of directions) for (let frame = 0; frame < 6; frame++) {
      const pose = actorPose(look.figure, { facing, moving: activity === 'walking', frame, ...(look.task ? { task: look.task } : {}) }, wardrobe), where = [person.id, activity, facing, frame].join('/');
      const figure = wardrobeFigures.figure(look.figure, pose);
      expect(figure, where).not.toBeNull();
      if (!person.outfit) for (const { part, sheet } of figure!.layers) if (part !== 'shoes' && part !== 'pants') expect(wardrobe!.sheets.get(sheet)!.groups.has(pose.group), `${where} ${sheet}`).toBe(true);
      if (frame !== 3) continue;
      // The denser picture is a finer drawing: it has details that no enlarged coarse part can have.
      const { image } = figure!.redrawn()!, fine = pixels(image as unknown as Canvas), side = 128;
      expect([image.width, image.height], where).toEqual([side, side]);
      let details = 0;
      for (let y = 0; y < side; y += 2) for (let x = 0; x < side; x += 2) { const at = y * side + x; if (new Set([fine[at], fine[at + 1], fine[at + side], fine[at + side + 1]]).size > 1) details++; }
      expect(details, where).toBeGreaterThan(60);
    }
  }
  // The parts themselves are out of the game.
  const client = new URL('./', import.meta.url), files = readdirSync(client).filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'));
  expect(files.filter((file) => readFileSync(new URL(file, client), 'utf8').includes('resident-kit'))).toEqual([]);
}, 30_000);

it('shows the whole village at work, on its way and at rest in all four directions', () => {
  for (const id of ids) {
    const seen = new Set<string>();
    for (const activity of activities) for (const facing of directions) {
      const shown = page();
      expect(drawWorldResident(shown.context, npc(id, activity), 32, 47, facing, activity === 'walking', 2, 0, 0, 1), [id, activity, facing].join('/')).toBeDefined();
      const drawn = pixels(shown.canvas);
      expect(drawn.some(Boolean)).toBe(true);
      // From behind, a wide hat can hide what the hands do.
      if (facing !== 'up') seen.add(Buffer.from(drawn.buffer).toString('base64'));
    }
    // A sleeper lies on the one side or on the other, the rest have three sides.
    expect(seen.size, id).toBe(activities.length * 3 - 1);
  }
});

it('moves while they work, eat, wash and walk, and mirrors what is done to the left', () => {
  for (const activity of ['walking', 'working', 'eating', 'washing'] as const) {
    const at = (facing: 'left' | 'right', frame: number) => {
      const shown = page(), { context } = shown;
      // The mirror stands one pixel further left, as for every actor.
      drawWorldResident(context, npc('willow_smith', activity), facing === 'left' ? 31 : 32, 47, facing, activity === 'walking', frame, 0, 0, 1);
      return pixels(shown.canvas);
    };
    expect(new Set([0, 1, 2, 3, 4, 5].map((frame) => at('right', frame).join())).size, activity).toBeGreaterThan(2);
    const [left, right] = [at('left', 1), at('right', 1)];
    expect(left.every((colour, i) => colour === right[(i >> 6) * 64 + 63 - (i & 63)]), activity).toBe(true);
  }
  expect([facesLeft('left'), facesLeft('right')]).toEqual([true, false]);
});

it('keeps the tool out of the portrait, and tucks them into bed up to the chin', () => {
  for (const id of ids) {
    const [plain, busy] = ['work', 'working'].map((activity) => { const shown = page(20, 20); expect(drawResidentPortrait(shown.context, npc(id, activity), { x: 0, y: 0, width: 20, height: 20 })).toBe(true); return pixels(shown.canvas); });
    expect(plain!.some(Boolean)).toBe(true);
    expect(busy).toEqual(plain);
    const bed = page();
    expect(drawTuckedResident(bed.context, npc(id, 'sleep'), { x: 32, y: 47 }, 0, 0, 1)).toBeDefined();
    const rows = pixels(bed.canvas);
    expect([rows.subarray(33 * 64).some(Boolean), rows.subarray(20 * 64, 33 * 64).some(Boolean)]).toEqual([false, true]);
  }
});

it.runIf(process.env.RESIDENT_PROOF)('writes a picture of all of them for a look', () => {
  const cell = 128, sheet = page(cell * 24, cell * ids.length * activities.length), { context } = sheet;
  context.imageSmoothingEnabled = false;
  setWorldDetail(context, 2);
  // What the renderer of the world does with a denser picture.
  const plain = context.drawImage.bind(context) as (...args: unknown[]) => void;
  context.drawImage = ((image: HTMLCanvasElement, x: number, y: number, width: number, height: number, ...to: number[]) => { const by = image.width / 64; plain(image, x * by, y * by, width * by, height * by, ...to); }) as typeof context.drawImage;
  ids.forEach((id, row) => activities.forEach((activity, line) => directions.forEach((facing, column) => {
    for (let frame = 0; frame < 6; frame++) drawWorldResident(context, npc(id, activity), 64 * (column * 6 + frame) + 32, 64 * (row * activities.length + line) + 47, facing, activity === 'walking', frame, 0, 0, 2);
  })));
  writeFileSync(process.env.RESIDENT_PROOF!, sheet.canvas.toBuffer('image/png'));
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
    expect(aside).toBe('Just washing up.');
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
    sleep: 'lie',
  })) {
    expect(npc(ids[0]!, residentActivity({ ...npcRow, residentAction })).task).toBe(pose);
  }
});

it('says a line once in a bubble, and does not repeat itself', () => {
  const spoken = new SpokenRemarks(), work = 'Back to work.';
  expect([spoken.shown('7', work, 1_000), spoken.shown('7', work, 6_999), spoken.shown('7', work, 7_000)]).toEqual([work, work, undefined]);
  // Away and back, also by way of somebody else: nothing new at once, whatever they are doing now.
  expect(spoken.shown('8', 'On my way.', 8_000)).toBe('On my way.');
  expect([spoken.shown('7', work, 20_000), spoken.shown('7', 'Time for a bite.', 20_000)]).toEqual([undefined, undefined]);
  // After a minute new words are said, the old ones only after ten.
  expect([spoken.shown('7', work, 61_000), spoken.shown('7', 'Time for a bite.', 61_000)]).toEqual([undefined, 'Time for a bite.']);
  expect([spoken.shown('7', work, 600_999), spoken.shown('7', work, 601_000)]).toEqual([undefined, work]);
  // Words that change while the bubble stands wait until it is gone.
  expect(spoken.shown('7', 'On my way.', 602_000)).toBe(work);
});

it('lets them say a line of their own, unless they sleep, are worn out or cannot get through', () => {
  const smith = registry.npcs.get('npc:willow_smith')!, own = () => 'Mind the sparks.';
  const words = (extra: object, line: () => string | undefined = own) => residentWords(smith, { wanderDirection: 'work', moving: false, residentAction: 'service', residentMood: 'bright', ...extra }, line);
  expect([words({}), words({}, () => undefined)]).toEqual(['Mind the sparks.', 'Back to work.']);
  expect(words({ residentAction: 'sleep' })).toBe('Zzz...');
  expect(words({ residentMood: 'low' })).toBe("I'm worn out. Back to work.");
  expect(words({ wanderDirection: 'blocked', residentAction: '' })).toBe("I can't get through.");
});

it('keeps the bubble out of the action hint', () => {
  const main = readFileSync(new URL('./overworld-main.ts', import.meta.url), 'utf8');
  expect(main).toContain("feedbackSpeech.push({ id: `aside:");
  expect(main).not.toMatch(/prompt:[^\n]*aside/);
});
