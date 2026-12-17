import { readFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import type { Direction } from '@orchard/sim';
import { idleAvatarAnimationForDirection } from '@orchard/sim/character-animation';
import { assetsRoot } from './assets/load.js';
import type { AssetSource } from './assets/types.js';

// IDs reference standing sprites directly. Action and mounted sheets have different timelines.
type Clothes = { shirt: string; pants: string; shoes?: string };
type Identity = {
  id: string;
  name: string;
  features: { hair: string } | { actor: string; headRows: number };
  work: Clothes | 'authored';
  sleep: Clothes;
  travel: Clothes;
};

export const people = [
  {
    id: 'npc:willow_innkeeper',
    name: 'Mara',
    // Katy is the source sheet name. Mara is the innkeeper in game content.
    features: { actor: 'npc_cf_bartender_katy', headRows: 24 },
    work: 'authored',
    sleep: { shirt: 'player_cf_shirt_farmer_white_brown', pants: 'player_cf_pants_farmer_red' },
    travel: {
      shirt: 'player_cf_shirt_farmer_purple',
      pants: 'player_cf_pants_farmer_black',
      shoes: 'player_cf_shoes',
    },
  },
  {
    id: 'player:sample',
    name: 'Player',
    features: { hair: 'player_cf_hair_4_ginger' },
    work: { shirt: 'player_cf_farmer_shirt', pants: 'player_cf_farmer_pants', shoes: 'player_cf_shoes' },
    sleep: { shirt: 'player_cf_shirt_farmer_blue', pants: 'player_cf_farmer_pants' },
    travel: {
      shirt: 'player_cf_shirt_farmer_orange',
      pants: 'player_cf_pants_farmer_blue',
      shoes: 'player_cf_shoes_black',
    },
  },
] as const satisfies readonly Identity[];

export const directions = ['down', 'right', 'up', 'left'] as const;
export const scenarios = [
  { label: 'Work', outfit: 'work' },
  { label: 'Sleep', outfit: 'sleep' },
  { label: 'Travel', outfit: 'travel' },
  { label: 'Travel + plate', outfit: 'travel', chest: true },
  { label: 'Full helm', outfit: 'travel', chest: true, helmet: true },
] as const;

interface Change {
  outfit: 'work' | 'travel' | 'sleep';
  chest?: boolean;
  helmet?: boolean;
}
interface Layer {
  asset: string;
  endRow?: number;
}

/** Resolve once for every view. Equipment replaces covered slots without changing the recipe. */
export function resolveLook(person: Identity, change: Change): Layer[] {
  const clothes = person[change.outfit];
  const features = person.features;
  if (clothes === 'authored') {
    if (!('actor' in features) || change.chest || change.helmet) {
      throw new Error('Authored work poses require their own equipment art');
    }
    return [{ asset: features.actor }];
  }
  const layers: Layer[] = [
    { asset: 'player_cf_base' },
    { asset: clothes.pants },
    { asset: change.chest ? 'wearable_cf_plate_chest' : clothes.shirt },
  ];
  if (clothes.shoes !== undefined) {
    layers.push({ asset: clothes.shoes });
  }
  layers.push({ asset: 'player_cf_hands' });
  if (change.helmet) layers.push({ asset: 'wearable_cf_plate_helmet' });
  else if ('actor' in features) layers.push({ asset: features.actor, endRow: features.headRows });
  else layers.push({ asset: features.hair });
  return layers;
}

const assets = new Map<string, AssetSource>();
function source(name: string): AssetSource {
  const cached = assets.get(name);
  if (cached) return cached;
  const data: AssetSource = JSON.parse(
    readFileSync(new URL('characters/' + name + '.sprite.json', assetsRoot), 'utf8'),
  );
  if (data.name !== name || data.size.join() !== '32,40' || data.anchor.join() !== '16,39') {
    throw new Error('Incompatible idle layer ' + name);
  }
  assets.set(name, data);
  return data;
}

export function renderIdle(layers: readonly Layer[], facing: Direction) {
  const canvas = createCanvas(32, 40);
  const ctx = canvas.getContext('2d');
  const pose = idleAvatarAnimationForDirection(facing);
  for (const { asset, endRow } of layers) {
    const data = source(asset);
    const frame = data.frames[pose]?.[0];
    if (!frame) throw new Error('Missing ' + asset + ' ' + pose);
    let painted = false;
    for (const [y, row] of frame.slice(0, endRow).entries()) {
      for (const [x, key] of [...row].entries()) {
        if (key === '.') continue;
        const colour = data.sourcePalette?.[key];
        if (!colour) throw new Error('Missing native colour in ' + asset);
        ctx.fillStyle = colour;
        ctx.fillRect(facing === 'left' ? 31 - x : x, y, 1, 1);
        painted = true;
      }
    }
    if (!painted) throw new Error('Empty ' + asset + ' ' + pose);
  }
  return canvas;
}
