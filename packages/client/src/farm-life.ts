import {
  animalCareAction, ANIMAL_CARE_REACH_FIXED, beehiveHoneycombs, crystalBedPieces, directionUnitVector, farmingSkillEffects, placeableObjectDefinition,
  runtimeCreatureDefinition, runtimeItemDefinition, TILE_SIZE_FIXED, wildHiveHoneycombs, type ContentRegistry, type Direction,
} from '@orchard/sim';
import { standsInTub, treadFruit } from '@orchard/sim/vines';
import type { WorldInteraction } from './world-interactions.js';

interface FarmAnimal {
  readonly id: bigint; readonly x: number; readonly y: number; readonly spaceId: number; readonly health: number; readonly rider?: unknown;
}
interface FarmPlaceable {
  readonly id: bigint; readonly kind: string; readonly definitionId: string; readonly tileX: number; readonly tileY: number;
  readonly spaceId: number; readonly carriedBy?: unknown; readonly processStartTick?: bigint;
}
interface FarmHive {
  readonly id: bigint; readonly tileX: number; readonly tileY: number; readonly spaceId: number; readonly honey: number;
}

export interface FarmLifeView {
  readonly registry: ContentRegistry;
  readonly skillRanks: Readonly<Record<string, number>>;
  readonly authorityTick: bigint;
  readonly spaceId: number;
  readonly player: { readonly x: number; readonly y: number; readonly facing: Direction };
  readonly npcs: Iterable<FarmAnimal>;
  readonly speciesOf: (npcId: bigint) => string | undefined;
  readonly placeables: Iterable<FarmPlaceable>;
  readonly hives: Iterable<FarmHive>;
  /** What the flowers round a hive add to its pace, in percent. */
  readonly beePace?: (hive: FarmPlaceable) => number;
  /** What the player holds, for the tub. */
  readonly held?: { readonly itemKind: string; readonly quantity: number; readonly label?: string | undefined } | null | undefined;
  readonly friends: Iterable<{ readonly npcId: bigint; readonly untilTick: bigint }>;
  readonly produce: Iterable<{ readonly npcId: bigint; readonly readyTick: bigint }>;
}

export interface FarmLifeActions {
  readonly gatherHoneycomb: (kept: boolean, id: bigint, success: string) => void;
  readonly tendAnimal: (id: bigint, success: string) => void;
  readonly treadFruit: (tubId: bigint, success: string) => void;
  readonly notReady: (message: string) => void;
}

/** What E offers a farmer with the right skills: honeycomb from hives, and care for farm animals; crystals from a bed and
 * the treading tub to anyone. Without the skills nothing else is offered, so nobody meets a prompt that cannot work. The server decides every action again. */
export function farmLifeInteractions(view: FarmLifeView, actions: FarmLifeActions): WorldInteraction<never>[] {
  const skills = farmingSkillEffects(view.registry, view.skillRanks);
  const offered: WorldInteraction<never>[] = [];
  const near = (x: number, y: number) => Math.hypot(x - view.player.x, y - view.player.y) <= ANIMAL_CARE_REACH_FIXED;
  const offer = (stableId: string, x: number, y: number, prompt: string, activate: () => void) => {
    offered.push({ kind: 'farm-life', stableId, x, y, reachFixed: ANIMAL_CARE_REACH_FIXED, prompt: `[E] ${prompt}`, activate });
  };
  for (const row of view.placeables) {
    const bed = row.spaceId !== view.spaceId || row.carriedBy !== undefined || row.processStartTick === undefined ? undefined
      : placeableObjectDefinition(view.registry, row)?.components.farming?.crystalBed;
    const x = (row.tileX + 0.5) * TILE_SIZE_FIXED, y = (row.tileY + 0.5) * TILE_SIZE_FIXED;
    if (bed === undefined || !near(x, y)) continue;
    const { pieces } = crystalBedPieces(bed, row.processStartTick!, view.authorityTick);
    const grown = `${pieces} ${(runtimeItemDefinition(view.registry, bed.produce.slice('item:'.length))?.displayName ?? 'crystal').toLowerCase()}${pieces === 1 ? '' : 's'}`;
    offer(`crystal-bed:${row.id}`, x, y, pieces > 0 ? `Gather ${grown}` : 'Look at the crystals', pieces > 0
      ? () => actions.gatherHoneycomb(true, row.id, `Gathered ${grown}`)
      : () => actions.notReady('No crystals yet. They are still growing.'));
  }
  for (const row of view.placeables) {
    const tub = row.spaceId !== view.spaceId || row.carriedBy !== undefined ? undefined : placeableObjectDefinition(view.registry, row)?.components.farming?.treadingTub;
    const x = (row.tileX + 0.5) * TILE_SIZE_FIXED, y = (row.tileY + 0.5) * TILE_SIZE_FIXED;
    if (tub === undefined || !near(x, y)) continue;
    const plan = !view.held ? null : treadFruit(view.registry, tub, view.held);
    const say = (prompt: string, message: string) => offer(`tub:${row.id}`, x, y, prompt, () => actions.notReady(message));
    if (!standsInTub(row, view.player)) say('Look at the treading tub', 'Step into the tub with fruit in your hand, and tread it with your feet.');
    else if (plan === null) say('Tread fruit', `Take at least ${tub.fruitPerTread} grapes in your hand, or other fruit for the press.`);
    else {
      const name = (runtimeItemDefinition(view.registry, view.held!.itemKind)?.displayName ?? 'fruit').toLowerCase();
      offer(`tub:${row.id}`, x, y, `Tread ${plan.fruit} ${name}`, () => actions.treadFruit(row.id, `Trodden: ${plan.goods.map(({ itemKind, quantity }) => `${quantity} ${(runtimeItemDefinition(view.registry, itemKind)?.displayName ?? itemKind).toLowerCase()}`).join(', ')}`));
    }
  }
  if (skills.beekeeping) {
    const hive = (kept: boolean, row: FarmPlaceable | FarmHive, combs: number) => {
      const x = row.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2, y = row.tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
      offer(`${kept ? 'beehive' : 'hive'}:${row.id}`, x, y, combs > 0 ? `Gather ${combs} honeycomb` : 'Look at the hive', combs > 0
        ? () => actions.gatherHoneycomb(kept, row.id, `Gathered ${combs} honeycomb`)
        : () => actions.notReady('No honeycomb yet. The bees are still filling the combs.'));
    };
    for (const row of view.hives) {
      if (row.spaceId === view.spaceId && near((row.tileX + 0.5) * TILE_SIZE_FIXED, (row.tileY + 0.5) * TILE_SIZE_FIXED)) {
        hive(false, row, wildHiveHoneycombs(row.honey, skills).combs);
      }
    }
    for (const row of view.placeables) {
      if (row.spaceId !== view.spaceId || row.carriedBy !== undefined
        || !near((row.tileX + 0.5) * TILE_SIZE_FIXED, (row.tileY + 0.5) * TILE_SIZE_FIXED)) continue;
      const beehive = placeableObjectDefinition(view.registry, row)?.components.farming?.beehive;
      if (beehive !== undefined) hive(true, row, beehiveHoneycombs(beehive, row.processStartTick ?? 0n, view.authorityTick, skills, view.beePace?.(row) ?? 0).combs);
    }
  }
  if (skills.herdKeeper > 0 || skills.animalFriend > 0) {
    const friends = new Set([...view.friends].filter((row) => row.untilTick > view.authorityTick).map((row) => row.npcId));
    const resting = new Set([...view.produce].filter((row) => row.readyTick > view.authorityTick).map((row) => row.npcId));
    const [facingX, facingY] = directionUnitVector(view.player.facing);
    for (const npc of view.npcs) {
      if (npc.spaceId !== view.spaceId || npc.health === 0 || npc.rider !== undefined || !near(npc.x, npc.y)) continue;
      const species = view.speciesOf(npc.id);
      const definition = species === undefined ? null : runtimeCreatureDefinition(view.registry, species);
      const husbandry = definition?.husbandry;
      const action = animalCareAction(husbandry, skills, {
        produceReady: !resting.has(npc.id), following: friends.has(npc.id),
      });
      if (action === 'none' || action === 'wait') continue;
      const name = definition!.combat.name.toLowerCase();
      if (action === 'gather') {
        const item = (runtimeItemDefinition(view.registry, husbandry!.produce!.slice('item:'.length))?.displayName ?? 'produce').toLowerCase();
        offer(`animal:${npc.id}`, npc.x, npc.y, `Gather ${item} from the ${name}`,
          () => actions.tendAnimal(npc.id, `The ${name} gave you some ${item}`));
      } else if (action === 'befriend') {
        offer(`animal:${npc.id}`, npc.x, npc.y, `Make friends with the ${name}`,
          () => actions.tendAnimal(npc.id, `The ${name} follows you`));
      } else if ((npc.x - view.player.x) * facingX + (npc.y - view.player.y) * facingY > 0) {
        // A friend is always close by. Only one you face may take E from the things around you.
        offer(`animal:${npc.id}`, npc.x, npc.y, `Send the ${name} home`,
          () => actions.tendAnimal(npc.id, `The ${name} goes home`));
      }
    }
  }
  return offered;
}

const HEART = ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'] as const;
/** Animal Friend: a small heart over each animal that follows the player. */
export function drawFriendHeart(context: CanvasRenderingContext2D, x: number, y: number, pixel: number): void {
  const unit = Math.max(1, Math.round(pixel)), left = Math.round(x) - 3 * unit, top = Math.round(y);
  for (const [color, grow] of [['#2b1914', 1], ['#e8536b', 0]] as const) {
    context.fillStyle = color;
    HEART.forEach((row, rowIndex) => [...row].forEach((cell, column) => {
      if (cell === '#') context.fillRect(left + (column - grow) * unit, top + (rowIndex - grow) * unit, (1 + grow * 2) * unit, (1 + grow * 2) * unit);
    }));
  }
}
