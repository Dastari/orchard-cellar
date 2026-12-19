import { writeFileSync } from 'node:fs';
import { createCanvas, GifEncoder } from '@napi-rs/canvas';
import { registerWebGLWorldBackend, unregisterWebGLWorldBackend } from '@orchard/engine/webgl/hooks';
import { bootstrapContentRegistry, runtimePlayerAppearanceCatalog } from '@orchard/sim';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import {
  drawResidentPortrait,
  drawWorldResident,
  npcLook,
  playerLook,
  residentActivity,
  residentAside,
  warmResidentSheets,
} from './gameplay-residents.js';

const registry = bootstrapContentRegistry();
const appearance = {
  hairKind: 'hair_4_ginger',
  shirtKind: 'farmer_red',
  shoesKind: 'brown',
  pantsKind: 'farmer_blue',
};
const equipment = ['head', 'body', 'legs', 'feet', 'hands'].map((slot, i) => ({
  index: [1, 9, 7, 8, 6][i],
  itemKind: 'hearth_rare_' + slot,
  quantity: 1,
}));
const snapshot = {
  identityHex: 'me',
  playerCells: { container: () => equipment },
  appearances: new Map([
    ['me', appearance],
    ['peer', appearance],
  ]),
} as unknown as Parameters<typeof playerLook>[0];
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
const npc = (kind: string, activity = 'work') => npcLook(registry.npcs.get('npc:' + kind)!, activity);
const canvas = createCanvas(960, (ids.length + 3) * 164);
const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
beforeAll(async () => {
  await warmResidentSheets();
  vi.stubGlobal('document', { createElement: () => createCanvas(64, 64) });
  ctx.imageSmoothingEnabled = false;
});
afterAll(() => vi.unstubAllGlobals());

it('uses current selections and owner-only equipment without mutating the saved outfit', () => {
  expect(playerLook(snapshot, 'me')?.dress).toMatchObject({
    head: 'item:helm',
    body: 'item:tunic',
    legs: 'item:pants',
    feet: 'item:boots',
    hands: 'item:gloves',
  });
  expect(playerLook(snapshot, 'peer')?.dress).toEqual({ outfit: 'work' });
  expect(playerLook(snapshot, 'absent')).toBeUndefined();
  const saved = equipment.splice(0);
  expect(playerLook(snapshot, 'me')).toMatchObject({
    dress: { outfit: 'work' },
    person: { hair: 'hair_4_ginger' },
  });
  equipment.push(...saved);
  appearance.hairKind = 'hair_2_black';
  expect(playerLook(snapshot, 'me')?.person.hair).toBe('hair_2_black');
  appearance.hairKind = 'missing';
  expect(playerLook(snapshot, 'me')).toBeUndefined();
  appearance.hairKind = 'hair_4_ginger';
});

it('retains authored identities, wardrobe state and unsupported art', () => {
  expect(npc('willow_innkeeper', 'walking')?.dress.outfit).toBe('travel');
  expect(npc('willow_innkeeper', 'sleep')?.dress.outfit).toBe('sleep');
  expect(npc('willow_innkeeper', 'travel')?.person).toBe(npc('willow_innkeeper')?.person);
  expect(npc('horse')).toBeUndefined();
  expect(
    npcLook({ ...registry.npcs.get('npc:willow_innkeeper')!, actorAsset: 'replacement' }, 'work'),
  ).toBeUndefined();
});

it('projects mirrored weapon tips and rejects unrelated action rows', () => {
  const swing = (facing: 'left' | 'right', frame: number, kind = 'swing_sword') =>
    drawWorldResident(
      ctx,
      playerLook(snapshot, 'me', 'sword'),
      60,
      80,
      facing,
      false,
      0,
      0,
      0,
      1,
      kind,
      frame,
    );
  expect(swing('right', 0)?.tip).toEqual({ x: 67, y: 64 });
  expect(swing('left', 0)?.tip).toEqual({ x: 53, y: 64 });
  expect(swing('left', 3)?.tip).toBeUndefined();
  expect(swing('left', 3)?.hand).toBeDefined();
  expect(swing('right', 0, 'fish_cast')).toBeUndefined();
});

it('renders native gameplay portraits and all four directions for villagers, carrying and combat', () => {
  const rows = [
    ...ids.map((id) => npc(id)),
    playerLook(snapshot, 'peer', 'apple'),
    playerLook(snapshot, 'peer', 'iron_axe'),
    playerLook(snapshot, 'me', 'sword'),
  ];
  ctx.fillStyle = '#222e36';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  rows.forEach((look, i) => {
    const y = i * 164;
    expect(look, ids[i]).toBeDefined();
    expect(drawResidentPortrait(ctx, look, { x: 160, y: y + 26, width: 92, height: 92 })).toBe(true);
    const action = i === ids.length + 1 ? 'swing_axe' : i === ids.length + 2 ? 'swing_sword' : undefined;
    ctx.fillStyle = '#fff1cc';
    ctx.font = '18px sans-serif';
    ctx.fillText(
      i < ids.length
        ? registry.npcs.get('npc:' + ids[i])!.displayName
        : ['Carry', 'Axe', 'Blade'][i - ids.length]!,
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
          action,
          action ? 1 : null,
        ),
      ).toBeDefined();
    });
  });
  if (process.env.RESIDENT_PROOF) writeFileSync(process.env.RESIDENT_PROOF, canvas.toBuffer('image/png'));
});

it('draws the entire legacy catalogue through a fixed pool of revisioned WebGL sources', () => {
  const catalog = runtimePlayerAppearanceCatalog(registry)!;
  const images = new Set<CanvasImageSource>();
  const revisions = new Set<number>();
  const target = { drawImage() {} } as unknown as CanvasRenderingContext2D;
  const backend = {
    associateSource(source: { image: CanvasImageSource }, options: { revision: number }) {
      images.add(source.image);
      revisions.add(options.revision);
      return source;
    },
  };
  registerWebGLWorldBackend(target, backend as unknown as Parameters<typeof registerWebGLWorldBackend>[1]);
  const saved = { ...appearance };
  try {
    for (const hairKind of catalog.hairKinds)
      for (const shirtKind of catalog.shirtKinds)
        for (const pantsKind of catalog.pantsKinds)
          for (const shoesKind of catalog.shoesKinds) {
            Object.assign(appearance, { hairKind, shirtKind, pantsKind, shoesKind });
            expect(
              drawWorldResident(target, playerLook(snapshot, 'peer'), 0, 0, 'down', false, 0, 0, 0, 1),
            ).toBeDefined();
          }
    expect(revisions.size).toBe(900);
    expect(images.size).toBe(128);
  } finally {
    Object.assign(appearance, saved);
    unregisterWebGLWorldBackend(target);
  }
});

it('takes the portrait directly from each world face without the held prop', () => {
  const world = createCanvas(64, 64);
  const portrait = createCanvas(20, 20);
  for (const look of [
    ...ids.map((id) => npc(id)),
    playerLook(snapshot, 'me'),
    playerLook(snapshot, 'peer'),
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

it('renders every human activity and tier through the production sheet loader', () => {
  const sheet = createCanvas(64 * 6 * 4, 64 * 16);
  const scene = sheet.getContext('2d') as unknown as CanvasRenderingContext2D;
  scene.fillStyle = '#456455';
  scene.fillRect(0, 0, sheet.width, sheet.height);
  const tiers = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
  const slots = ['head', 'body', 'legs', 'feet', 'hands'];
  const gear = (tier: string) =>
    Object.fromEntries(slots.map((slot) => [slot, 'hearth_' + tier + '_' + slot]));
  const projected = {
    ...snapshot,
    appearances: new Map(),
  } as unknown as typeof snapshot;
  const peers = projected.appearances as unknown as Map<string, unknown>;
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
    action: undefined as string | undefined,
  }));
  for (const tier of tiers) {
    peers.set(tier, { ...appearance, visibleGear: Object.values(gear(tier)).join(',') });
    for (const weapon of ['bow', 'sword']) {
      const look = playerLook(projected, tier, 'hearth_' + tier + '_' + weapon);
      if (tier === 'rare')
        expect(look?.dress).toEqual(playerLook(snapshot, 'me', 'hearth_rare_' + weapon)?.dress);
      expect(look?.dress.hands).toBe('item:gloves');
      expect(look?.dress.tiers?.feet).toBe(tier);
      rows.push({
        look,
        action: weapon === 'bow' ? 'ranged_weapon' : 'swing_sword',
      });
    }
  }
  rows.forEach(({ look, action }, row) => {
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
          action,
          action && (action !== 'swing_sword' || frame < 4) ? frame : null,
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

it('keeps optional appearance data cosmetic and rejects mismatched gear slots', () => {
  const peers = new Map([
    [
      'peer',
      {
        ...appearance,
        skin: 'umber',
        eyes: 'green',
        beard: 'short',
        hat: 'straw',
        gear: { feet: 'hearth_rare_body', hands: 'hearth_epic_hands' },
      },
    ],
  ]);
  const look = playerLook({ ...snapshot, appearances: peers } as unknown as typeof snapshot, 'peer');
  expect(look?.person).toMatchObject({
    skin: 'umber',
    eyes: 'green',
    beard: 'short',
  });
  expect(look?.dress).toEqual({
    outfit: 'work',
    head: 'straw',
    hands: 'item:gloves',
    tiers: { hands: 'epic' },
  });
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

it('matches remote armour to the owner and clears stale gear on unequip', () => {
  const peer = {
    ...appearance,
    visibleGear: equipment.map((cell) => cell.itemKind).join(','),
  };
  const remote = {
    ...snapshot,
    appearances: new Map([['peer', peer]]),
    playerCells: {
      container: () => {
        throw Error('private');
      },
    },
  } as unknown as typeof snapshot;
  expect(playerLook(remote, 'peer', 'sword')?.dress).toEqual(playerLook(snapshot, 'me', 'sword')?.dress);
  peer.visibleGear = 'hearth_rare_neck,not_a_helm';
  expect(playerLook(remote, 'peer')?.dress).toEqual({ outfit: 'work' });
  peer.visibleGear = '';
  expect(playerLook(remote, 'peer')?.dress).toEqual({ outfit: 'work' });
});
