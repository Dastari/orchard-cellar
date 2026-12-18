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
  professionHead?: 'npc_cf_chef_chloe' | 'npc_cf_lumberjack_jack' | 'npc_cf_bartender_bruno' | 'npc_cf_farmer_buba' | 'npc_cf_miner_mike'
    | 'npc_cf_desert_person_03' | 'npc_cf_desert_person_04';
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

export type Facing = 'down' | 'right' | 'left' | 'up';
export type Motion = 'idle' | 'walk' | 'hold_idle' | 'hold_walk' | 'swing_axe' | 'swing_sword';
export interface Dress {
  outfit: keyof Resident['wardrobe'];
  head?: 'straw' | 'item:helm';
  body?: 'item:tunic';
  legs?: 'item:pants';
  feet?: 'item:boots';
  hand?: 'item:apple' | 'item:iron_axe' | 'item:sword';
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
    down: [[27,35],[27,36],[26,36],[26,36],[27,36],[27,35]],
    right: [[35,35],[35,36],[36,36],[36,36],[35,36],[35,35]],
    up: [[35,35],[35,36],[36,35],[36,35],[35,36],[35,35]],
  },
  walk: {
    down: [[27,33],[26,34],[26,36],[27,33],[27,34],[27,36]],
    right: [[31,34],[32,34],[31,36],[30,34],[29,34],[30,36]],
    up: [[36,33],[35,34],[35,35],[35,33],[35,34],[35,35]],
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
  swing_axe: 'item:iron_axe',
  swing_sword: 'item:sword',
} as const;

// Small world silhouettes share their inventory sprite's native palette.
export const handVisuals = {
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
  const pose = motion + '_' + dir;
  const row = CUTE_FANTASY_PLAYER_ROWS.find((r) => r.name === pose);
  if (!row || !Number.isInteger(index) || index < 0 || index >= row.outputFrameCount) return;
  const slot = motion === 'idle' || motion === 'walk' ? 0 : 2;
  if (slot === 2 && !Object.hasOwn(held, motion)) return;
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
  let origin = grip ? point(grip[0], grip[1]) : point(32 + dx, 34 + dy);
  let tip: Point | undefined;
  let prop: Layer | undefined;
  const active = motion === 'idle' || motion === 'walk' ? dress.hand : held[motion];
  if (active && dress.hand && dress.hand !== active) return;
  if (motion === 'swing_axe' || motion === 'swing_sword') {
    const [x, y, tx, ty] = swing[motion][dir][index]!;
    origin = point(x, y);
    if (tx !== undefined && ty !== undefined) tip = point(tx, ty);
    prop =
      motion === 'swing_axe'
        ? layer(read, 'tool_cf_iron_axe_action', 'axe_' + dir, index, 0, 0)
        : layer(read, 'tool_cf_iron_sword_action', pose, index, 0, 0);
  } else if (active) {
    const { icon, rows } = handVisuals[active];
    const palette = read(icon)?.sourcePalette;
    if (!palette) return;
    const carrying = motion === 'hold_walk' || motion === 'hold_idle';
    const x = carrying ? (dir === 'right' ? 39 : 31) : grip![0];
    const y = carrying ? (dir === 'up' ? 31 : 34) : grip![1];
    origin = point(x, y);
    prop = { rows: [...rows], palette, x: x - Math.floor(rows[0].length / 2), y: y - rows.length + 2 };
    if (active !== 'item:apple') tip = point(x, prop.y);
  }
  const behind = dir === 'up';
  if (active && behind) paint(prop);
  paint(base, true);
  paint(dress.legs ? part('wearable_cf_plate_legs') : garment(pants, clothes.pants));
  paint(dress.body ? part('wearable_cf_plate_chest') : garment(shirts, clothes.shirt));
  const shoe = dress.feet ? 'black' : clothes.shoes;
  if (shoe) paint(garment(shoes, shoe));
  if (dress.head === 'item:helm') paint(part('wearable_cf_plate_helmet'));
  else {
    if (person.professionHead || person.hair === 'bun') {
      const inset = person.professionHead?.startsWith('npc_cf_desert_') ? 8 : 0;
      const head = layer(read, person.professionHead ?? 'npc_cf_bartender_katy', 'idle_' + dir, 0, 16 + dx, 8 + inset + dy);
      if (!head) return;
      paint({ ...head, rows: head.rows.slice(0, 25 - inset) }, true);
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
    if (dress.head === 'straw') paint(part('straw'));
  }
  if (active && !behind) paint(prop);
  paint(part(core.hands[slot]), true);
  if (missing) return;
  const items = [dress.head, dress.body, dress.legs, dress.feet, active].filter(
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
  const frame = residentFrame(read, person, dress, 'idle', 'down', 0);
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
export function playerResident(id: string, appearance: {
  hairKind: string; shirtKind: string; pantsKind: string; shoesKind: string;
}): Resident | undefined {
  const cut = hair.find(([key]) => key === appearance.hairKind)?.[0];
  const shirt = shirts.find(([key]) => key === appearance.shirtKind)?.[0];
  const legs = pants.find(([key]) => key === appearance.pantsKind)?.[0];
  const feet = shoes.find(([key]) => key === appearance.shoesKind)?.[0];
  if (!cut || !shirt || !legs || !feet) return;
  const clothes = { shirt, pants: legs, shoes: feet };
  return {
    id, hair: cut, skin: 'natural', eyes: 'dark', beard: 'none',
    wardrobe: { work: clothes, travel: clothes, sleep: clothes },
  };
}
