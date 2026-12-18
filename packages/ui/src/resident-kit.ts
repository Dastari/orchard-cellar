import {
  hearthHelmet,
  activityLayer,
  bowAnchors,
  plateRamps,
  type WorkProp,
  type ActivityPose,
  type Tier,
} from './resident-layers.js';
import { CUTE_FANTASY_PLAYER_ROWS } from '@orchard/sim/character-animation';
import { extraParts } from './resident-kit-parts.js';
import {
  PLAYER_RIG_CORE_ASSETS as core,
  PLAYER_RIG_HAIR_ASSETS as hair,
  PLAYER_RIG_PANTS_ASSETS as pants,
  PLAYER_RIG_SHIRT_ASSETS as shirts,
  PLAYER_RIG_SHOE_ASSETS as shoes,
  playerRigAssetEntry,
} from './player-rig-assets.js';

type Clothes = {
  shirt: (typeof shirts)[number][0];
  pants: (typeof pants)[number][0];
  shoes?: (typeof shoes)[number][0];
};
export interface Resident {
  id: string;
  skin: 'natural' | 'umber';
  eyes: 'dark' | 'green' | 'blue';
  hair: (typeof hair)[number][0] | 'bun' | 'bald';
  beard: 'none' | 'short' | 'moustache';
  /** Profession heads retain their authored features and headwear. */
  professionHead?:
    | 'npc_cf_chef_chloe'
    | 'npc_cf_lumberjack_jack'
    | 'npc_cf_bartender_bruno'
    | 'npc_cf_farmer_buba'
    | 'npc_cf_miner_mike'
    | 'npc_cf_fisherman_fin'
    | 'npc_cf_witch'
    | 'npc_cf_farmer_bob'
    | 'npc_cf_desert_person_01'
    | 'npc_cf_desert_person_02'
    | 'npc_cf_desert_trader_01'
    | 'npc_cf_desert_trader_02'
    | 'npc_cf_desert_person_03'
    | 'npc_cf_desert_person_04';
  wardrobe: Record<'work' | 'sleep' | 'travel', Clothes>;
}

// Serializable records keyed by individual, independent of activity and equipment.
export const residents: readonly Resident[] = [
  {
    id: 'npc:willow_innkeeper',
    skin: 'natural',
    eyes: 'green',
    hair: 'bun',
    beard: 'none',
    wardrobe: {
      work: {
        shirt: 'farmer_white_brown',
        pants: 'farmer_red',
        shoes: 'brown',
      },
      sleep: { shirt: 'farmer_white_brown', pants: 'farmer_red' },
      travel: { shirt: 'farmer_purple', pants: 'farmer_black', shoes: 'brown' },
    },
  },
  {
    id: 'player:sample',
    skin: 'umber',
    eyes: 'blue',
    hair: 'hair_4_ginger',
    beard: 'short',
    wardrobe: {
      work: {
        shirt: 'farmer_green',
        pants: 'farmer_white_brown',
        shoes: 'brown',
      },
      sleep: { shirt: 'farmer_blue', pants: 'farmer_white_brown' },
      travel: { shirt: 'farmer_orange', pants: 'farmer_blue', shoes: 'black' },
    },
  },
];

/** Store only personal choices. The caller owns the save namespace and current equipment. */
export function residentStore(storage: Pick<Storage, 'getItem' | 'setItem'>) {
  const key = (id: string) => 'resident:v1:' + id;
  return {
    save(person: Resident) {
      storage.setItem(key(person.id), JSON.stringify(person));
    },
    load(initial: Resident): Resident {
      const raw = storage.getItem(key(initial.id));
      if (raw === null) return initial;
      try {
        const p = JSON.parse(raw);
        if (
          p.id !== initial.id ||
          !['natural', 'umber'].includes(p.skin) ||
          !['dark', 'green', 'blue'].includes(p.eyes) ||
          !['none', 'short', 'moustache'].includes(p.beard) ||
          !(p.hair === 'bun' || p.hair === 'bald' || hair.some(([id]) => id === p.hair))
        )
          return initial;
        for (const outfit of ['work', 'travel', 'sleep']) {
          const c = p.wardrobe[outfit];
          if (
            !shirts.some(([id]) => id === c.shirt) ||
            !pants.some(([id]) => id === c.pants) ||
            (c.shoes !== undefined && !shoes.some(([id]) => id === c.shoes))
          )
            return initial;
        }
        return p;
      } catch {
        return initial;
      }
    },
  };
}

export type { Tier } from './resident-layers.js';
export type Facing = 'down' | 'right' | 'left' | 'up';
export type Motion =
  'idle' | 'walk' | 'hold_idle' | 'hold_walk' | 'swing_axe' | 'swing_sword' | 'ranged_weapon';
export interface Dress {
  outfit: keyof Resident['wardrobe'];
  head?: 'straw' | 'item:helm';
  body?: 'item:tunic';
  legs?: 'item:pants';
  feet?: 'item:boots';
  pose?: ActivityPose;
  tool?: WorkProp;
  hands?: 'item:gloves';
  tiers?: Partial<Record<'head' | 'body' | 'legs' | 'feet' | 'hands', Tier>>;
  weaponIcon?: string;
  hand?: 'item:bow' | 'item:apple' | 'item:iron_axe' | 'item:sword';
}
export interface Sheet {
  frames: Record<string, string[][]>;
  sourcePalette: Record<string, string>;
}
export type ReadPart = (id: string) => Sheet | undefined;
type Point = readonly [number, number];
type Layer = {
  rows: string[];
  palette: Record<string, string> | string[];
  x: number;
  y: number;
};
function layer(read: ReadPart, id: string, pose: string, index: number, x = 16, y = 8): Layer | undefined {
  const part = extraParts[id];
  const compact = part?.poses[pose]?.[index];
  if (part && compact) return { rows: compact.split('/'), palette: part.palette, x, y };
  const sheet = read(id);
  const rows = sheet?.frames[pose]?.[index];
  if (rows && sheet) return { rows, palette: sheet.sourcePalette, x, y };
}

// Native 64px cell coordinates. The swing trail extends beyond the actual blade.
// Final sword recovery has no blade. Keep the hand origin available for effects.
const swing = {
  swing_axe: {
    down: [
      [25, 33, 20, 20],
      [27, 38, 29, 50],
      [28, 37, 32, 49],
      [28, 36, 32, 48],
      [25, 35, 18, 46],
      [25, 34, 13, 27],
    ],
    right: [
      [26, 35, 14, 28],
      [37, 38, 49, 35],
      [37, 37, 49, 32],
      [36, 36, 48, 31],
      [33, 38, 44, 44],
      [30, 37, 23, 48],
    ],
    up: [
      [38, 36, 42, 48],
      [35, 26, 29, 13],
      [34, 25, 30, 13],
      [33, 24, 30, 14],
      [39, 28, 44, 16],
      [39, 32, 50, 38],
    ],
  },
  swing_sword: {
    down: [
      [25, 34, 25, 23],
      [36, 34, 46, 35],
      [37, 33, 38, 28],
      [35, 35],
    ],
    right: [
      [38, 36, 39, 31],
      [26, 35, 18, 40],
      [27, 34, 21, 38],
      [29, 35],
    ],
    up: [
      [38, 31, 38, 37],
      [27, 32, 17, 33],
      [26, 34, 18, 39],
      [28, 35],
    ],
  },
} as const;

// Grip pixels sampled from player_cf_hands. Where the far arm is hidden,
// follow its swing through the silhouette instead of switching hands.
const grips = {
  idle: {
    down: [
      [27, 35],
      [27, 36],
      [26, 36],
      [26, 36],
      [27, 36],
      [27, 35],
    ],
    right: [
      [35, 35],
      [35, 36],
      [36, 36],
      [36, 36],
      [35, 36],
      [35, 35],
    ],
    up: [
      [35, 35],
      [35, 36],
      [36, 35],
      [36, 35],
      [35, 36],
      [35, 35],
    ],
  },
  walk: {
    down: [
      [27, 33],
      [26, 34],
      [26, 36],
      [27, 33],
      [27, 34],
      [27, 36],
    ],
    right: [
      [31, 34],
      [32, 34],
      [31, 36],
      [30, 34],
      [29, 34],
      [30, 36],
    ],
    up: [
      [36, 33],
      [35, 34],
      [35, 35],
      [35, 33],
      [35, 34],
      [35, 35],
    ],
  },
} as const;

const skin: Record<string, string> = {
  '#d29f70': '#874937',
  '#e9bc95': '#ad6242',
  '#f6ca9f': '#c57b52',
};
const eyes = { dark: '#0e071b', green: '#196447', blue: '#244c86' };
const held = {
  hold_walk: 'item:apple',
  hold_idle: 'item:apple',
  ranged_weapon: 'item:bow',
  swing_axe: 'item:iron_axe',
  swing_sword: 'item:sword',
} as const;

// Small world silhouettes share their inventory sprite's native palette.
export const handVisuals = {
  'item:bow': {
    icon: 'icon_weapon_wooden_bow',
    rows: [
      '00....',
      '010...',
      '0700..',
      '07.20.',
      '07.310',
      '07..20',
      '07..20',
      '07..20',
      '07.310',
      '07.20.',
      '0700..',
      '010...',
      '00....',
    ],
  },
  'item:apple': {
    icon: 'icon_item_apple',
    rows: [
      '....8032.',
      '....810..',
      '.0000000.',
      '076656650',
      '066666650',
      '056666550',
      '.0555550.',
      '..00400..',
    ],
  },
  'item:iron_axe': {
    icon: 'icon_tool_iron_axe',
    rows: ['..AA...', '.ADCA..', 'ADDCBA.', 'ACB12A.', '.AA10..', '..010..', '..010..', '..010..', '..000..'],
  },
  'item:sword': {
    icon: 'icon_weapon_iron_sword',
    rows: [
      '...5...',
      '..515..',
      '..425..',
      '..125..',
      '..125..',
      '..135..',
      '5522255',
      '.55555.',
      '..575..',
      '..575..',
      '..555..',
    ],
  },
} as const;

function compose(
  read: ReadPart,
  person: Resident,
  dress: Dress,
  motion: Motion,
  facing: Facing,
  index: number,
) {
  const dir = facing === 'left' ? 'right' : facing;
  const mirror = (x: number) => (facing === 'left' ? 63 - x : x);
  const point = (x: number, y: number): Point => [mirror(x), y];
  const seated = motion === 'idle' && dress.pose === 'sit' && !dress.hand;
  const pose = (seated ? 'sitting' : motion) + '_' + dir;
  const row = CUTE_FANTASY_PLAYER_ROWS.find((r) => r.name === pose);
  if (!row || !Number.isInteger(index) || index < 0 || index >= row.outputFrameCount) return;
  const slot = !seated && (motion === 'idle' || motion === 'walk') ? 0 : 2;
  if (slot === 2 && !seated && !Object.hasOwn(held, motion)) return;
  const part = (id: string) => layer(read, id, pose, index);
  const base = part(core.base[slot]);
  if (!base) return;
  const clothes = person.wardrobe[dress.outfit];
  const garment = (entries: Parameters<typeof playerRigAssetEntry>[0], id: string) =>
    part(playerRigAssetEntry(entries, id)[slot === 0 ? 1 : 3]);
  const pixels = new Map<number, string>();
  let missing = false;
  function paint(p: Layer | undefined, face = false) {
    if (!p) {
      missing = true;
      return;
    }
    p.rows.forEach((line, j) => {
      for (let i = 0; i < line.length; i++) {
        const key = line[i]!;
        if (key === '.') continue;
        const colour = Array.isArray(p.palette) ? p.palette[parseInt(key, 36)] : p.palette[key];
        if (!colour) {
          missing = true;
          continue;
        }
        if (colour === '#00000064') continue;
        pixels.set(
          (j + p.y) * 64 + mirror(i + p.x),
          face && person.skin === 'umber' ? (skin[colour] ?? colour) : colour,
        );
      }
    });
  }
  // Track the crown on the body before clothes and hands occlude it.
  const crown = base.rows.findIndex((line) => /[^.]/.test(line));
  if (crown < 0) return;
  const dx = base.rows[crown]!.search(/[^.]/) - (dir === 'right' ? 13 : 12);
  const dy = crown - 15;
  const grip = motion === 'idle' || motion === 'walk' ? grips[motion][dir][index]! : undefined;
  let origin = seated
    ? dir === 'right'
      ? point(32, 33)
      : point(dir === 'up' ? 37 : 28, 33)
    : grip
      ? point(grip[0], grip[1])
      : point(32 + dx, 34 + dy);
  let tip: Point | undefined;
  let prop: Layer | undefined;
  const active = motion === 'idle' || motion === 'walk' ? dress.hand : held[motion];
  if (active && dress.hand && dress.hand !== active) return;
  const icon = dress.weaponIcon && read(dress.weaponIcon)?.sourcePalette;
  const hearth = dress.weaponIcon?.includes('hearth_');
  // Dark, mid and lit limb keys from each weapon icon's indexed palette.
  const bowKeys = dress.weaponIcon?.includes('legendary')
    ? '341'
    : dress.weaponIcon?.includes('hearth_common')
      ? '413'
      : dress.weaponIcon?.includes('uncommon')
        ? '721'
        : hearth
          ? '431'
          : '213';
  const bladeKeys = hearth ? '875946' : '123457';
  const remap = (palette: Record<string, string>, from: string, to: string) => {
    const result = { ...palette };
    if (icon)
      [...from].forEach((key, i) => {
        result[key] = icon[to[i]!] ?? palette[key]!;
      });
    return result;
  };
  if (motion === 'ranged_weapon') {
    const [x, y, tx, ty] = bowAnchors[dir][index]!;
    origin = point(x, y);
    if (tx !== undefined && ty !== undefined) tip = point(tx, ty);
    prop = layer(read, 'tool_cf_wooden_bow_action', pose, index, 0, 0);
    if (prop && !Array.isArray(prop.palette)) prop.palette = remap(prop.palette, '246', bowKeys);
  } else if (motion === 'swing_axe' || motion === 'swing_sword') {
    const [x, y, tx, ty] = swing[motion][dir][index]!;
    origin = point(x, y);
    if (tx !== undefined && ty !== undefined) tip = point(tx, ty);
    prop =
      motion === 'swing_axe'
        ? layer(read, 'tool_cf_iron_axe_action', 'axe_' + dir, index, 0, 0)
        : layer(read, 'tool_cf_iron_sword_action', pose, index, 0, 0);
    if (prop && !Array.isArray(prop.palette) && motion === 'swing_sword')
      prop.palette = remap(prop.palette, '1234', hearth ? '5679' : '3214');
  } else if (active) {
    const visual = handVisuals[active];
    const rows = visual.rows;
    const palette = read(visual.icon)?.sourcePalette;
    if (!palette) return;
    const carrying = motion === 'hold_walk' || motion === 'hold_idle';
    const x = carrying ? (dir === 'right' ? 39 : 31) : grip![0];
    const y = carrying ? (dir === 'up' ? 31 : 34) : grip![1];
    origin = point(x, y);
    prop = { rows: [...rows], palette, x: x - Math.floor(rows[0].length / 2), y: y - rows.length + 2 };
    if (active === 'item:bow') {
      prop.x = x - 4;
      prop.y = y - 6;
      prop.palette = remap(palette, '213', bowKeys);
    }
    if (active === 'item:sword') prop.palette = remap(palette, '123457', bladeKeys);
    if (active !== 'item:apple') tip = point(active === 'item:bow' ? prop.x : x, prop.y);
  }
  const behind = dir === 'up';
  if (active && behind) paint(prop);
  const ramp = (slot: keyof NonNullable<Dress['tiers']>) => plateRamps[dress.tiers?.[slot] ?? 'uncommon'];
  function plate(slot: 'legs' | 'body' | 'head', id: string) {
    const piece = part(id);
    if (piece && dress.tiers?.[slot]) {
      const colours = ramp(slot);
      const metal = ['#0e071b', '#424c6e', '#6c7c9d', '#8e9ab4', '#c0cbdc'];
      piece.palette = Object.fromEntries(
        Object.entries(piece.palette).map(([k, c]) => [
          Number(k).toString(36),
          colours[metal.indexOf(c.slice(0, 7))] ?? c,
        ]),
      );
    }
    paint(piece);
  }
  paint(base, true);
  if (dress.legs) plate('legs', 'wearable_cf_plate_legs');
  else paint(garment(pants, clothes.pants));
  if (dress.body) plate('body', 'wearable_cf_plate_chest');
  else paint(garment(shirts, clothes.shirt));
  if (dress.tiers?.body && dress.body) {
    // Pin the pauldrons to the shirt, independent of the swinging arms.
    const chest = part('wearable_cf_plate_chest');
    if (chest) {
      const top = chest.rows.findIndex((row) => /[^.]/.test(row));
      if (top >= 0) {
        const shoulder = chest.rows[top]!;
        const left = shoulder.search(/[^.]/);
        const right = shoulder.trimEnd().replace(/\.+$/, '').length - 1;
        const palette = ramp('body');
        if (dir !== 'right')
          paint({
            rows: ['.00.', '0430', '0320', '0110'],
            palette,
            x: chest.x + left - 3,
            y: chest.y + top - 1,
          });
        paint({
          rows: ['.00.', '0430', '0320', '0110'],
          palette,
          x: chest.x + right + (dir === 'right' ? -3 : 0),
          y: chest.y + top - 1,
        });
      }
    }
  }
  const shoe = dress.feet ? 'black' : clothes.shoes;
  if (shoe) {
    const soles = garment(shoes, shoe);
    paint(soles);
    if (dress.feet && soles) {
      const colours = ramp('feet');
      soles.rows.forEach((row, j) =>
        [...row].forEach((key, i) => {
          if (key === '.') return;
          const x = i + soles.x,
            y = j + soles.y;
          pixels.set(y * 64 + mirror(x), colours[1]!);
          pixels.set((y - 1) * 64 + mirror(x), colours[row[i - 1] === '.' ? 4 : 3]!);
          if (!row[i + 1] || row[i + 1] === '.') pixels.set(y * 64 + mirror(x + 1), colours[0]!);
        }),
      );
    }
  }
  if (dress.head === 'item:helm' && dress.tiers?.head) {
    paint({ rows: hearthHelmet[dir], palette: ramp('head'), x: 25 + dx, y: 21 + dy });
  } else if (dress.head === 'item:helm') plate('head', 'wearable_cf_plate_helmet');
  else {
    if (person.professionHead || person.hair === 'bun') {
      const id = person.professionHead ?? 'npc_cf_bartender_katy';
      const trader = id.startsWith('npc_cf_desert_trader');
      const fin = id === 'npc_cf_fisherman_fin';
      const inset = fin
        ? -8
        : trader && dir === 'down'
          ? 7
          : id === 'npc_cf_witch'
            ? 4
            : id.startsWith('npc_cf_desert_')
              ? 8
              : 0;
      // Both traders only ship a frontal idle. Use the matching wrapped
      // headdress from the same set in profile, retaining Otto's red checks.
      const head = layer(
        read,
        trader && dir !== 'down' ? 'npc_cf_desert_person_01' : id,
        trader && dir === 'down' ? 'idle' : 'idle_' + dir,
        0,
        (fin ? 0 : 16) + dx,
        8 + inset + dy,
      );
      if (!head) return;
      let rows = head.rows.slice(0, 25 - inset);
      if (person.id === 'npc:delve_quartermaster') {
        head.palette = { ...head.palette, 5: '#874937', 8: '#d68f40', b: '#ffdc89' };
      }
      if (id === 'npc_cf_desert_trader_02' && dir !== 'down') {
        head.palette = { ...head.palette, r: '#b0363e' };
        rows = rows.map((row, j) => row.replace(/[89]/g, (c, i) => ((i + j) % 2 ? 'r' : c)));
      }
      paint({ ...head, rows }, true);
    } else if (person.hair !== 'bald') paint(garment(hair, person.hair), true);
    const dot = (x: number, y: number, c: string) => pixels.set((8 + dy + y) * 64 + mirror(16 + dx + x), c);
    if (dir !== 'up' && !person.professionHead) {
      for (const x of dir === 'right' ? [16] : [13, 17]) dot(x, 22, eyes[person.eyes]);
      if (person.beard !== 'none') {
        const colour = person.hair === 'hair_4_ginger' ? '#a04417' : '#39232a';
        const start = dir === 'right' ? 16 : 14;
        for (let i = 0; i < 3; i++) dot(start + i, 23, colour);
        if (person.beard === 'short') for (let i = -1; i < 4; i++) dot(start + i, 24, colour);
      }
    }
    if (dress.head === 'straw')
      paint(
        seated || motion === 'ranged_weapon'
          ? layer(read, 'straw', 'idle_' + dir, 0, 16 + dx, 8 + dy)
          : part('straw'),
      );
  }
  if (dress.pose === 'sleep' && motion === 'idle' && dir !== 'up' && !dress.head) {
    for (const x of dir === 'right' ? [32] : [29, 33]) {
      const eye = (30 + dy) * 64 + mirror(x + dx);
      // Close only visible eyes. Leave glasses, veils and helmet rims intact.
      if (!Object.values(eyes).includes(pixels.get(eye) ?? '')) continue;
      const cheek = pixels.get(eye + 64);
      if (cheek && cheek !== eyes.dark) {
        pixels.set(eye - 64, cheek);
        pixels.set((30 + dy) * 64 + mirror(x + dx + 1), eyes.dark);
      }
    }
  }
  if (active && !behind) paint(prop);
  const hands = part(core.hands[slot]);
  if (dress.hands && hands) {
    const colours = ramp('hands');
    hands.palette = Object.fromEntries(
      Object.entries(hands.palette).map(([key, c]) => [
        key,
        c === '#0e071b' ? colours[0]! : c === '#f6ca9f' ? colours[3]! : colours[2]!,
      ]),
    );
    hands.rows.forEach((row, j) =>
      [...row].forEach((key, i) => {
        if (key === '.' || key === '0' || hands.rows[j - 1]?.[i] !== '0') return;
        pixels.set((hands.y + j - 1) * 64 + mirror(hands.x + i), colours[4]!);
        pixels.set((hands.y + j - 2) * 64 + mirror(hands.x + i), colours[1]!);
      }),
    );
  }
  const activity = motion === 'idle' && !active ? dress.pose : undefined;
  if (activity !== 'work' && activity !== 'eat' && activity !== 'wash') paint(hands, true);
  if (seated) {
    // Native riding rows leave the front of the saddle open. Join the
    // trousers across the lap when the resident sits without a mount.
    if (dir === 'down') {
      const fabric = pixels.get(27 * 64 + mirror(28)) ?? '#483349';
      paint({
        rows: ['..0011100..', '.011111110.', '01110001110'],
        palette: ['#0e071b', fabric],
        x: 27,
        y: 25,
      });
    }
    if (dir !== 'right') {
      const palm = dress.hands ? ramp('hands')[3]! : person.skin === 'umber' ? '#c57b52' : '#f6ca9f';
      for (const x of [27, 36])
        paint({ rows: ['.00.', '0110', '0110', '.00.'], palette: ['#0e071b', palm], x: x - 1, y: 24 });
    }
    const source = [...pixels];
    pixels.clear();
    for (const [offset, colour] of source) pixels.set(offset + 8 * 64, colour);
  }
  if (activity && activity !== 'sit')
    origin = activityLayer(
      pixels,
      activity,
      dir,
      index,
      mirror,
      origin,
      person.skin === 'umber' ? '#c57b52' : '#f6ca9f',
      dress.tool ?? 'ledger',
    );
  if (missing) return;
  const items = [dress.head, dress.body, dress.legs, dress.feet, dress.hands, active].filter(
    (id): id is Exclude<typeof id, undefined | 'straw'> => !!id && id !== 'straw',
  );
  return {
    pose,
    index,
    facing,
    origin,
    tip,
    foot: [32, 47] as const,
    items,
    pixels,
    frameCount: row.outputFrameCount,
  };
}

/** Cache by person, dress, facing, motion and index. Missing idle returns undefined for caller's placeholder. */
export function residentFrame(
  read: ReadPart,
  person: Resident,
  dress: Dress,
  motion: Motion,
  facing: Facing,
  index: number,
) {
  const frame = compose(read, person, dress, motion, facing, index);
  if (frame) return { ...frame, fallback: false };
  const idle = compose(read, person, dress, 'idle', facing, 0);
  if (idle) return { ...idle, fallback: true };
}

export function residentPortrait(read: ReadPart, person: Resident, dress: Dress) {
  const frame = residentFrame(
    read,
    person,
    { ...dress, pose: undefined, hand: undefined },
    'idle',
    'down',
    0,
  );
  if (!frame) return;
  return {
    ...frame,
    pixels: new Map([...frame.pixels].filter(([i]) => i < 36 * 64)),
  };
}

/** Paint once into a cached canvas at native resolution. Coordinates are relative to the foot. */
export function paintResident(
  context: { fillStyle: unknown; fillRect(x: number, y: number, width: number, height: number): void },
  frame: NonNullable<ReturnType<typeof residentFrame>>,
  footX: number,
  footY: number,
) {
  const colour = context.fillStyle;
  for (const [offset, value] of frame.pixels) {
    context.fillStyle = value;
    context.fillRect(
      footX - frame.foot[0] + (offset % 64),
      footY - frame.foot[1] + Math.floor(offset / 64),
      1,
      1,
    );
  }
  context.fillStyle = colour;
}

/** Validate legacy wire strings before the strict rig lookup. */
export function playerResident(
  id: string,
  appearance: {
    skin?: string;
    eyes?: string;
    beard?: string;
    hairKind: string;
    shirtKind: string;
    pantsKind: string;
    shoesKind: string;
  },
): Resident | undefined {
  const cut = hair.find(([key]) => key === appearance.hairKind)?.[0];
  const shirt = shirts.find(([key]) => key === appearance.shirtKind)?.[0];
  const legs = pants.find(([key]) => key === appearance.pantsKind)?.[0];
  const feet = shoes.find(([key]) => key === appearance.shoesKind)?.[0];
  if (!cut || !shirt || !legs || !feet) return;
  const clothes = { shirt, pants: legs, shoes: feet };
  return {
    id,
    hair: cut,
    skin: appearance.skin === 'umber' ? 'umber' : 'natural',
    eyes: appearance.eyes === 'blue' || appearance.eyes === 'green' ? appearance.eyes : 'dark',
    beard: appearance.beard === 'short' || appearance.beard === 'moustache' ? appearance.beard : 'none',
    wardrobe: { work: clothes, travel: clothes, sleep: clothes },
  };
}
