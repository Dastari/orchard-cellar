import { webglWorldBackend } from '@orchard/engine/webgl/hooks';
import {
  EQUIPMENT_SLOTS,
  hearthInteriorNativePlacements,
  runtimeHearthInteriorForSpace,
  type ContentRegistry,
  type Direction,
  type NpcContentDefinition,
} from '@orchard/sim';
import { actionToolFlipsForDirection, characterSheetFacing } from '@orchard/sim/character-animation';
import { receiverFrameSource } from '@orchard/engine/receiver-frame-source';
import { groundSpriteSource } from '@orchard/engine/ground-light-source';
import {
  paintResident,
  playerResident,
  residentFrame,
  residentPortrait,
  residents,
  type Dress,
  type Motion,
  type Resident,
  type Sheet,
  type Tier,
} from '@orchard/ui/resident-kit';
import type { OverworldView } from './net/overworld-connection.js';

type Look = { person: Resident; dress: Dress };
type Clothes = Resident['wardrobe']['work'];
function profession(
  id: string,
  professionHead: NonNullable<Resident['professionHead']>,
  shirt: Clothes['shirt'],
  pants: Clothes['pants'],
): Resident {
  return {
    id,
    professionHead,
    hair: 'bald',
    skin: professionHead.startsWith('npc_cf_desert_') ? 'umber' : 'natural',
    eyes: 'dark',
    beard: 'none',
    wardrobe: {
      work: { shirt, pants, shoes: 'brown' },
      travel: { shirt, pants: 'farmer_black', shoes: 'black' },
      sleep: { shirt: 'farmer_white_brown', pants },
    },
  };
}

const villagers = new Map(
  [
    ...residents.filter((person) => person.id.startsWith('npc:')),
    profession('npc:delve_quartermaster', 'npc_cf_miner_mike', 'farmer_orange', 'farmer_black'),
    profession('npc:farmer_bob', 'npc_cf_farmer_bob', 'farmer_green', 'farmer_black'),
    profession('npc:fisherman_fin', 'npc_cf_fisherman_fin', 'farmer_orange', 'farmer_green'),
    profession('npc:willow_archivist', 'npc_cf_witch', 'farmer_purple', 'farmer_black'),
    profession('npc:willow_harbour_guide', 'npc_cf_desert_person_01', 'farmer_blue', 'farmer_white_brown'),
    profession('npc:willow_resident_farmer', 'npc_cf_desert_trader_02', 'farmer_red', 'farmer_white_brown'),
    profession('npc:willow_resident_orchard', 'npc_cf_desert_person_02', 'farmer_green', 'farmer_red'),
    profession('npc:willow_storekeeper', 'npc_cf_desert_trader_01', 'farmer_orange', 'farmer_white_brown'),
    profession('npc:willow_furnisher', 'npc_cf_desert_person_03', 'farmer_red', 'farmer_black'),
    profession('npc:willow_resident_reader', 'npc_cf_desert_person_04', 'farmer_purple', 'farmer_blue'),
    profession('npc:marlow', 'npc_cf_bartender_bruno', 'farmer_white_brown', 'farmer_black'),
    profession('npc:willow_cook', 'npc_cf_chef_chloe', 'farmer_white_brown', 'farmer_blue'),
    profession('npc:willow_carpenter', 'npc_cf_lumberjack_jack', 'farmer_red', 'farmer_black'),
    profession('npc:willow_resident_gardener', 'npc_cf_farmer_buba', 'farmer_green', 'farmer_blue'),
    profession('npc:willow_smith', 'npc_cf_miner_mike', 'farmer_blue', 'farmer_black'),
  ].map((person) => [person.id, person]),
);

type ResidentSignal = {
  wanderDirection: string;
  moving: boolean;
  residentAction?: string;
  residentMood?: string;
};

const activities = new Map([
  ['meal', 'eat'],
  ['eating', 'eat'],
  ['service', 'working'],
  ['washing', 'wash'],
  ['rest', 'sit'],
  ['resting', 'sit'],
  ['break', 'sit'],
  ['sitting', 'sit'],
  ['lying', 'sleep'],
  ['sleeping', 'sleep'],
  ['travel', 'walking'],
]);

export function residentActivity(npc: ResidentSignal): string {
  const direction = npc.wanderDirection;
  if (direction.startsWith('fish') || direction === 'sleep' || direction === 'blocked') return direction;
  if (npc.moving || direction === 'walking') return 'walking';
  const action = npc.residentAction || direction;
  return activities.get(action) ?? action;
}

const intentions = new Map([
  ['eat', 'Time for a bite.'],
  ['working', 'Back to work.'],
  ['wash', 'Just washing up.'],
  ['sit', 'Taking a breather.'],
  ['sleep', 'Zzz...'],
  ['walking', 'On my way.'],
  ['blocked', "I can't get through."],
  ['fish', 'Waiting for a bite.'],
]);

export function residentAside(definition: NpcContentDefinition | null, npc: ResidentSignal) {
  const activity = residentActivity(npc);
  if (!npcLook(definition, activity)) return;
  const mood =
    npc.residentMood === 'low'
      ? "I'm worn out."
      : npc.residentMood === 'bright'
        ? "I'm feeling good."
        : npc.residentMood === 'steady'
          ? "I'm alright."
          : '';
  const intent = intentions.get(activity.startsWith('fish') ? 'fish' : activity);
  if (activity === 'sleep') return intent;
  return [mood, intent].filter(Boolean).join(' ') || undefined;
}

export function npcLook(definition: NpcContentDefinition | null, activity: string): Look | undefined {
  if (!definition || (definition.ai.kind !== 'stationary' && definition.ai.kind !== 'fishing_cycle')) return;
  const person = villagers.get(definition.id);
  if (!person || definition.actorAsset !== (person.professionHead ?? 'npc_cf_bartender_katy')) return;
  const action = activities.get(activity) ?? activity;
  const outfit = action === 'sleep' ? 'sleep' : action === 'walking' ? 'travel' : 'work';
  // Legacy 'work' chooses the outfit only. 'working' signals the tool cycle.
  const pose = action === 'working' ? 'work'
    : action === 'sleep' || action === 'sit' || action === 'eat' || action === 'wash' ? action : undefined;
  const tool = /_(smith|carpenter|furnisher)$/.test(person.id)
    ? 'hammer'
    : /_(cook|innkeeper)$/.test(person.id)
      ? 'spoon'
      : /_(farmer|orchard|gardener|bob)$/.test(person.id)
        ? 'trowel'
        : 'ledger';
  return { person, dress: { outfit, pose, tool } };
}

const armour = /^hearth_(common|uncommon|rare|epic|legendary)_(head|body|legs|feet|hands)$/;
function applyEquipment(dress: Dress, slot: string, kind: string) {
  const match = armour.exec(kind);
  if (!match || match[2] !== slot) return;
  const tier = match[1] as Tier;
  const tiers = (dress.tiers ??= {});
  if (slot === 'head') {
    dress.head = 'item:helm';
    tiers.head = tier;
  }
  if (slot === 'body') {
    dress.body = 'item:tunic';
    tiers.body = tier;
  }
  if (slot === 'legs') {
    dress.legs = 'item:pants';
    tiers.legs = tier;
  }
  if (slot === 'feet') {
    dress.feet = 'item:boots';
    tiers.feet = tier;
  }
  if (slot === 'hands') {
    dress.hands = 'item:gloves';
    tiers.hands = tier;
  }
}

// Optional public projection on PlayerAppearance. Legacy rows lack these
// fields. Only cosmetic item kinds are needed, never private inventory cells.
type PublicLook = {
  hat?: string;
  visibleGear?: string;
  gear?: Partial<Record<'head' | 'body' | 'legs' | 'feet' | 'hands', string>>;
};
export function playerLook(
  snapshot: Pick<OverworldView, 'appearances' | 'identityHex' | 'playerCells'>,
  id: string,
  held = 'empty',
): Look | undefined {
  const appearance = snapshot.appearances.get(id);
  const person = appearance && playerResident(id, appearance);
  if (!person) return;
  const dress: Dress = { outfit: 'work' };
  const projected: PublicLook = appearance as PublicLook;
  if (projected.hat === 'straw') dress.head = 'straw';
  // Only the owner subscribes to equipment cells. Never leak their kit onto a remote avatar.
  if (snapshot.identityHex === id) {
    for (const cell of snapshot.playerCells.container('equipment')) {
      const slot = EQUIPMENT_SLOTS[cell.index]?.id;
      if (slot && cell.quantity) applyEquipment(dress, slot, cell.itemKind);
    }
  } else if (typeof projected.visibleGear === 'string') {
    for (const kind of projected.visibleGear.split(',', 5)) {
      const slot = armour.exec(kind)?.[2];
      if (slot) applyEquipment(dress, slot, kind);
    }
  } else if (projected.gear) {
    for (const [slot, kind] of Object.entries(projected.gear)) applyEquipment(dress, slot, kind);
  }
  if (held === 'apple') dress.hand = 'item:apple';
  if (held === 'iron_axe') dress.hand = 'item:iron_axe';
  if (
    /^(?:(?:hearth_(?:common|uncommon|rare|epic|legendary)|copper|silver|gold|stone|wooden)_)?sword$/.test(
      held,
    )
  ) {
    dress.hand = 'item:sword';
    dress.weaponIcon = held.startsWith('hearth_')
      ? 'icon_gear_' + held
      : 'icon_weapon_' + (held === 'sword' ? 'iron_sword' : held);
  }
  if (/^(?:(?:hearth_(?:common|uncommon|rare|epic|legendary)|copper|iron|silver|gold)_)?bow$/.test(held)) {
    dress.hand = 'item:bow';
    dress.weaponIcon = 'icon_weapon_' + (held === 'bow' ? 'wooden_bow' : held);
  }
  return { person, dress };
}

type Point = { x: number; y: number };
export type PlayerAnchor = Point & { hand?: Point; tip?: Point };
type Cell = {
  revision: number;
  image: HTMLCanvasElement;
  origin: readonly number[];
  tip?: readonly number[];
};

// The indexed sheets are immutable for this client build. Cache only drawn
// frames, never the product of wardrobe options. 256 x 64 x 64 RGBA = 4 MiB.
// Canvas lighting caches by image identity. Only recycle canvases in WebGL,
// where texture pages retain each image and accept explicit revisions.
const canvasFrames = new Map<string, Cell>();
const gpuFrames = new Map<string, Cell>();
let revision = 0;
let sheets: Map<string, Sheet> | undefined;
let pending: Promise<void> | undefined;
// Row of the chin in the 64 px idle frame, whose feet stand on row 47.
const SLEEPER_CHIN = 32;
const bedsByRegistry = new WeakMap<ContentRegistry, Map<number, ReadonlyMap<string, number>>>();
/** Residents rest from the floor tile below their bed. Returns the pillow
 * position to draw them at, or null when no authored bed stands there. */
export function residentPillow(registry: ContentRegistry, spaceId: number, x: number, y: number): Point | null {
  let spaces = bedsByRegistry.get(registry);
  if (!spaces) bedsByRegistry.set(registry, (spaces = new Map()));
  let beds = spaces.get(spaceId);
  if (!beds) {
    const interior = runtimeHearthInteriorForSpace(registry, spaceId);
    // A double bed's left pillow sits two pixels further inside its frame.
    beds = new Map((interior ? hearthInteriorNativePlacements(registry, interior) : [])
      .filter((item) => item.shape.id.endsWith('_bed'))
      .map((item) => [item.tileX + ':' + item.tileY, item.shape.width % 2 === 0 ? 2 : 0]));
    spaces.set(spaceId, beds);
  }
  const tileX = Math.floor(x / 16);
  const tileY = Math.floor(y / 16);
  // The bed's foot meets the top of this tile; its covers begin 19 px higher.
  const inset = beds.get(tileX + ':' + (tileY - 1));
  return inset === undefined ? null : { x: tileX * 16 + 8 + inset, y: tileY * 16 - 19 + 47 - SLEEPER_CHIN };
}
export function drawTuckedResident(context: CanvasRenderingContext2D, look: Look | undefined, pillow: Point,
  cameraX: number, cameraY: number, scale: number) {
  return drawWorldResident(context, look && { ...look, dress: { ...look.dress, pose: undefined } },
    pillow.x, pillow.y, 'down', false, 0, cameraX, cameraY, scale, undefined, null, true);
}

export function warmResidentSheets() {
  return (pending ??= import('./gameplay-resident-sheets.js')
    .then((module) => {
      sheets = module.sheets;
    })
    .catch(() => {
      /* The atlas renderer remains available offline. */
    }));
}

/** Keep the front-facing head, lower its eyelids and leave the rest under the covers. */
function tuckIn(ctx: CanvasRenderingContext2D, image: HTMLCanvasElement) {
  for (const eye of [29, 33]) {
    ctx.drawImage(image, eye, 29, 1, 1, eye, 30, 1, 1);
    ctx.drawImage(image, 31, 29, 1, 1, eye, 29, 1, 1);
  }
  ctx.clearRect(0, SLEEPER_CHIN + 1, 64, 63 - SLEEPER_CHIN);
}

function cell(look: Look, motion: Motion, facing: Direction, index: number, portrait = false, gpu = false, tucked = false) {
  const frames = gpu ? gpuFrames : canvasFrames;
  if (typeof document === 'undefined') return;
  if (!sheets) {
    void warmResidentSheets();
    return;
  }
  const { person, dress } = look;
  const side = actionToolFlipsForDirection(facing) ? 'left' : characterSheetFacing(facing);
  const clothes = person.wardrobe[dress.outfit];
  const key = [
    person.professionHead && person.id,
    person.professionHead,
    person.skin,
    person.eyes,
    person.hair,
    person.beard,
    clothes.shirt,
    clothes.pants,
    clothes.shoes,
    dress.pose,
    dress.tool,
    dress.hands,
    dress.weaponIcon,
    dress.tiers?.head,
    dress.tiers?.body,
    dress.tiers?.legs,
    dress.tiers?.feet,
    dress.tiers?.hands,
    dress.head,
    dress.body,
    dress.legs,
    dress.feet,
    dress.hand,
    motion,
    side,
    index,
    portrait,
    tucked,
  ].join('|');
  const cached = frames.get(key);
  if (cached) {
    frames.delete(key);
    frames.set(key, cached);
    return cached;
  }
  const read = (id: string) => sheets?.get(id);
  const frame = portrait
    ? residentPortrait(read, person, dress)
    : residentFrame(read, person, dress, motion, side, index);
  if (!frame || frame.fallback) return;
  let recycled: HTMLCanvasElement | undefined;
  if (frames.size >= 128) {
    const oldest = frames.keys().next().value!;
    if (gpu) recycled = frames.get(oldest)?.image;
    frames.delete(oldest);
  }
  const image = recycled ?? document.createElement('canvas');
  image.width = image.height = 64;
  const ctx = image.getContext('2d');
  if (!ctx) return;
  paintResident(ctx, frame, ...frame.foot);
  if (tucked) tuckIn(ctx, image);
  const result = { revision: ++revision, image, origin: frame.origin, tip: frame.tip };
  frames.set(key, result);
  return result;
}

export function drawResidentPortrait(
  context: CanvasRenderingContext2D,
  look: Look | undefined,
  rect: Point & { width: number; height: number },
) {
  const face =
    look &&
    cell(
      { person: look.person, dress: { ...look.dress, hand: undefined, pose: undefined } },
      'idle',
      'down',
      0,
      true,
    );
  if (!face) return false;
  const size = Math.min(rect.width, rect.height);
  context.imageSmoothingEnabled = false;
  context.drawImage(
    face.image,
    22,
    16,
    20,
    20,
    Math.round(rect.x + (rect.width - size) / 2),
    Math.round(rect.y + (rect.height - size) / 2),
    size,
    size,
  );
  return true;
}

export function drawWorldResident(
  context: CanvasRenderingContext2D,
  look: Look | undefined,
  x: number,
  y: number,
  facing: Direction,
  moving: boolean,
  clock: number,
  cameraX: number,
  cameraY: number,
  scale: number,
  action?: string,
  actionFrame?: number | null,
  tucked = false,
) {
  if (!look) return;
  let motion: Motion = moving ? 'walk' : 'idle';
  let index = !moving && look.dress.pose === 'sit' ? Math.floor(clock / 3) % 2 : clock % 6;
  if (actionFrame != null) {
    if (action === 'swing_axe' && look.dress.hand === 'item:iron_axe') motion = action;
    else if (action === 'swing_sword' && look.dress.hand === 'item:sword') motion = action;
    else if (action === 'ranged_weapon' && look.dress.hand === 'item:bow') motion = action;
    else return;
    index = actionFrame;
  } else if (look.dress.hand === 'item:apple') {
    motion = moving ? 'hold_walk' : 'hold_idle';
    index = moving ? clock % 5 : 0;
  }
  const gpu = webglWorldBackend(context);
  const sprite = cell(look, motion, facing, index, false, !!gpu, tucked);
  if (!sprite) return;
  const left = x - (actionToolFlipsForDirection(facing) ? 31 : 32);
  const top = y - 47;
  const source = groundSpriteSource(
    context,
    receiverFrameSource(context, {
      image: sprite.image,
      x: 0,
      y: 0,
      width: 64,
      height: 64,
    }),
    left,
    top,
  );
  gpu?.associateSource(source, { revision: sprite.revision });
  context.drawImage(
    source.image,
    source.x,
    source.y,
    source.width,
    source.height,
    Math.round(left * scale) - Math.round(cameraX * scale),
    Math.round(top * scale) - Math.round(cameraY * scale),
    64 * scale,
    64 * scale,
  );
  const point = (p: readonly number[]) => ({ x: left + p[0]!, y: top + p[1]! });
  return { hand: point(sprite.origin), tip: sprite.tip && point(sprite.tip) };
}
