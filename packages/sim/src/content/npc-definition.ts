import { parsePersonLifeFields, requireChildsDay, type PersonLifeFields } from './people-life-definition.js';
import { parseTraversalAbilities } from './traversal-definition.js';
import type { QuestDefinitionId } from './quest-definition.js';
export * from './quest-definition.js';
import type { PlayerAppearanceSelection } from '../appearance.js';

export type NpcDefinitionId = `npc:${string}`;
export type DialogueDefinitionId = `dialogue:${string}`;

export interface NpcVillageOrderContentDefinition {
  readonly id: string;
  readonly title: string;
  readonly item: `item:${string}`;
  readonly quantity: number;
  /** Only goods with so many stars or more will do. */
  readonly stars?: number;
  readonly bonusBronze: number;
  readonly sortOrder: number;
}

export interface NpcRecipeExchangeContentDefinition {
  readonly payment: { readonly item: `item:${string}`; readonly count: number };
  readonly recipes: readonly `recipe:${string}`[];
}

export interface NpcFishingCycleContentDefinition {
  readonly kind: 'fishing_cycle';
  readonly castTicks: number;
  readonly waitTicks: { readonly minimum: number; readonly maximum: number; readonly step: number };
  readonly reelTicks: number;
  readonly restTicks: { readonly minimum: number; readonly maximum: number; readonly step: number };
  readonly initialRestTicks: { readonly minimum: number; readonly maximum: number; readonly step: number };
  readonly barkChanceOneIn: number;
  readonly barks: readonly string[];
}

export type NpcAiContentDefinition =
  | { readonly kind: 'stationary' }
  | NpcFishingCycleContentDefinition;

export interface NpcWildlifeProfileContentDefinition {
  readonly species: string;
  readonly variant: number;
  /** Decimal u64 text matching the durable wildlife profile schema. */
  readonly packId: string;
  readonly habitat: string;
}

export interface NpcHorseMountContentDefinition {
  readonly traversalAbilities?: readonly string[];
  readonly replacesAbilities?: readonly string[];
  readonly adapter: 'horse';
  readonly requiredSkill?: string;
  readonly jumpSkill?: string;
  readonly reachFixed: number;
  readonly dismountDistanceFixed: number;
  readonly jump: {
    readonly maximumBlockedTiles: number;
    readonly maximumApproachTiles: number;
    readonly durationTicks: number;
  };
  readonly wander: {
    readonly radiusFixed: number;
    readonly speedFixed: number;
    readonly decisionMinimumTicks: number;
    readonly decisionJitterTicks: number;
    readonly blockedRetryTicks: number;
  };
}

export interface NpcBoatMountContentDefinition {
  readonly traversalAbilities?: readonly string[];
  readonly replacesAbilities?: readonly string[];
  readonly adapter: 'boat';
  readonly requiredSkill?: string;
  readonly jumpSkill?: string;
  readonly reachFixed: number;
}

export type NpcMountContentDefinition =
  | NpcBoatMountContentDefinition
  | NpcHorseMountContentDefinition;

/** The same names as `APPEARANCE_FIELDS`, which cannot be read here: its file reads the content itself. */
export const NPC_LOOKS = ['hairKind', 'shirtKind', 'pantsKind', 'shoesKind', 'hairColour', 'skin', 'eyes', 'beard'] as const satisfies readonly (keyof PlayerAppearanceSelection)[];
/** The places of a person's clothes. A shield is for fighting and stays with the players. */
export const NPC_OUTFIT_PLACES = ['head', 'body', 'cloak', 'legs', 'feet', 'hands'] as const;
export type NpcOutfitPlace = typeof NPC_OUTFIT_PLACES[number];
/** The full hours a shift can have: people sleep from 22 to 6. */
export const NPC_DAY_HOURS = { first: 6, last: 22, shortest: 2 } as const;

export interface NpcOutfitPieceContentDefinition {
  /** A design of the wardrobe. A name that the game does not know is left out of the picture. */
  readonly piece: string;
  /** Four colours in place of the design's own, such as `cloth.blue/cloth.purple/metal.gold/-`. */
  readonly way?: string;
}

/** A person put together from the wardrobe instead of one drawing. */
export interface NpcOutfitContentDefinition {
  readonly looks: PlayerAppearanceSelection;
  readonly wears?: {
    readonly head?: NpcOutfitPieceContentDefinition;
    readonly body?: NpcOutfitPieceContentDefinition;
    readonly cloak?: NpcOutfitPieceContentDefinition;
    readonly legs?: NpcOutfitPieceContentDefinition;
    readonly feet?: NpcOutfitPieceContentDefinition;
    readonly hands?: NpcOutfitPieceContentDefinition;
  };
  readonly holds?: NpcOutfitPieceContentDefinition;
}

/** What a person does with their day. What is left out stays as the village keeps it. */
export interface NpcDayContentDefinition {
  /** Full hours at their place. Whoever looks after a landmark fire keeps the hours of the fire. */
  readonly hours?: {
    readonly from: number;
    readonly to: number;
    /** The hour in which the break of half an hour begins. Left out: the middle of the shift. */
    readonly rest?: number;
  };
  /** Whoever has a bed walks between bed and place by themselves. */
  readonly bed?: {
    readonly spaceId: number;
    readonly tileX: number;
    readonly tileY: number;
    /** Their own cupboard or wardrobe in the same house. */
    readonly cupboard?: { readonly tileX: number; readonly tileY: number };
  };
  /** Stays at their place after the shift while somebody new, who has never spoken to them, is in the world. */
  readonly waitsForNew?: {
    /** The full hour at which even they go to bed: 19 to 23, or 0 to 4 in the night after. */
    readonly until: number;
    /** So many minutes of play make somebody no longer new. */
    readonly playedMinutes: number;
  };
  /** What they do for customers after the hours of the shop. */
  readonly night?: {
    /** Stays at the counter until this full hour every evening: 19 to 23, or 0 to 4 in the night after. */
    readonly until?: number;
    /** How a customer calls them when they are in bed: a knock at the door that is closed, or the bell on the counter of a house that is open. */
    readonly call?: 'knock' | 'bell';
    /** What they ask more for being woken, in thousandths. */
    readonly dearerPermille?: number;
    /** What they say when they come to the counter, one of these each time. */
    readonly words?: readonly string[];
  };
}

interface AuthoredBase<K extends 'npc' | 'dialogue', I extends string> {
  readonly id: I;
  readonly kind: K;
  readonly schemaVersion: 1;
  readonly retired?: boolean;
  readonly replacement?: I;
}

export interface NpcContentDefinition extends AuthoredBase<'npc', NpcDefinitionId>, PersonLifeFields {
  readonly traversalAbilities?: readonly string[];
  readonly legacyCompatibility?: true;
  readonly runtimeId: string;
  readonly actorAsset: string;
  readonly displayName: string;
  /** What people call them, if that is not the whole name: Farmer Bob is Bob. A text says it with `{first:npc:…}`. */
  readonly shortName?: string;
  /** Their family's name, where they have one: Nell is Nell Swigg. Never above a head, only where the full name is said. A text says it with `{family:npc:…}`. */
  readonly familyName?: string;
  readonly home: { readonly spaceId: number; readonly tileX: number; readonly tileY: number };
  readonly facing: 'up' | 'down' | 'left' | 'right';
  readonly ai: NpcAiContentDefinition;
  readonly dialogue?: DialogueDefinitionId;
  /** Dynamic templates are instantiated only by an authorized lifecycle. */
  readonly spawnPolicy?: 'dynamic';
  readonly mount?: NpcMountContentDefinition;
  /** Optional durable wildlife projection for an authored fixed NPC. */
  readonly wildlifeProfile?: NpcWildlifeProfileContentDefinition;
  readonly shop?: `shop:${string}`;
  readonly questGiver: readonly QuestDefinitionId[];
  readonly health: number;
  readonly barks?: readonly string[];
  readonly runtimeKind?: string;
  readonly initialDecisionDelayTicks?: number;
  readonly protectedPack?: {
    readonly packId: string;
    readonly response: string;
    readonly durationTicks: number;
  };
  /** Bounded peaceful commerce owned by this NPC. Transactional settlement
   * remains engine code; these fields only author the offers and payment. */
  readonly commerce?: {
    readonly villageOrders?: readonly NpcVillageOrderContentDefinition[];
    readonly recipeExchange?: NpcRecipeExchangeContentDefinition;
  };
  readonly day?: NpcDayContentDefinition;
  /** One of the children of the town: nobody can hurt, rob or fight them, and no enemy ever sees them (`children.ts`). */
  readonly child?: true;
  readonly outfit?: NpcOutfitContentDefinition;
}

export interface DialogueChoiceContentDefinition {
  readonly id: string;
  readonly label: string;
  readonly nextNodeId: string | null;
  readonly tone?: 'normal' | 'accept' | 'decline';
  readonly questMarker?: 'offer' | 'complete';
  readonly quest?: {
    readonly quest: QuestDefinitionId;
    readonly requires: 'available' | 'active' | 'complete' | 'turned_in';
    readonly action?: 'accept' | 'turn_in';
  };
}

export interface DialogueNodeContentDefinition {
  readonly id: string;
  readonly speaker: string;
  readonly body: string;
  readonly mode: 'dialogue' | 'shop';
  readonly frameId?: `frame:${string}`;
  readonly choices: readonly DialogueChoiceContentDefinition[];
}

export interface DialogueContentDefinition extends AuthoredBase<'dialogue', DialogueDefinitionId> {
  readonly initialNodeId: string;
  readonly shop?: `shop:${string}`;
  readonly nodes: readonly DialogueNodeContentDefinition[];
}

const object = (value: unknown, path: string): Record<string, unknown> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`${path}: expected object`);
  return value as Record<string, unknown>;
};
const string = (value: unknown, path: string): string => {
  if (typeof value !== 'string' || value.length === 0) throw new Error(`${path}: expected non-empty string`);
  return value;
};
const integer = (value: unknown, path: string, minimum = 0): number => {
  if (!Number.isSafeInteger(value) || (value as number) < minimum) throw new Error(`${path}: expected safe integer >= ${minimum}`);
  return value as number;
};
const boundedInteger = (value: unknown, path: string, minimum: number, maximum: number): number => {
  const result = integer(value, path, minimum);
  if (result > maximum) throw new Error(`${path}: expected safe integer <= ${maximum}`);
  return result;
};
const stableName = (value: unknown, path: string): string => {
  const result = string(value, path);
  if (!/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/u.test(result)) throw new Error(`${path}: expected stable name`);
  return result;
};
const unsignedIntegerText = (value: unknown, path: string): string => {
  const result = string(value, path);
  if (!/^\d+$/u.test(result) || BigInt(result) > 0xffff_ffff_ffff_ffffn) {
    throw new Error(`${path}: expected unsigned 64-bit integer text`);
  }
  return result;
};
const array = (value: unknown, path: string): readonly unknown[] => {
  if (!Array.isArray(value)) throw new Error(`${path}: expected array`);
  return value;
};
const decoded = (value: string | unknown) => typeof value === 'string' ? JSON.parse(value) as unknown : value;
const id = <K extends string>(value: unknown, kind: K, path: string): `${K}:${string}` => {
  const result = string(value, path);
  if (!new RegExp(`^${kind}:[a-z0-9]+(?:_[a-z0-9]+)*$`).test(result)) throw new Error(`${path}: expected ${kind}: slug`);
  return result as `${K}:${string}`;
};
const common = <K extends 'npc' | 'dialogue'>(source: Record<string, unknown>, kind: K) => {
  if (source.kind !== kind || source.schemaVersion !== 1) throw new Error(`$: invalid ${kind} kind or schemaVersion`);
  return {
    id: id(source.id, kind, '$.id'), kind, schemaVersion: 1 as const,
    ...(source.retired === undefined ? {} : {
      retired: source.retired === true
        ? true
        : (() => { throw new Error('$.retired: expected true'); })(),
    }),
    ...(source.replacement === undefined ? {} : {
      replacement: id(source.replacement, kind, '$.replacement'),
    }),
  };
};
const COLOUR_WAY = /^(?:-|[a-z]+\.[a-z][a-z0-9_]*)(?:\/(?:-|[a-z]+\.[a-z][a-z0-9_]*)){3}$/u;
const outfitPiece = (value: unknown, path: string): NpcOutfitPieceContentDefinition => {
  const source = object(value, path);
  const way = source.way === undefined ? undefined : string(source.way, `${path}.way`);
  if (way !== undefined && !COLOUR_WAY.test(way)) throw new Error(`${path}.way: expected four colours`);
  return { piece: stableName(source.piece, `${path}.piece`), ...(way === undefined ? {} : { way }) };
};
export const parseNpcOutfit = (value: unknown): NpcOutfitContentDefinition => {
  const source = object(value, '$.outfit');
  const looks = object(source.looks, '$.outfit.looks');
  const wears = source.wears === undefined ? undefined : object(source.wears, '$.outfit.wears');
  const strange = Object.keys(wears ?? {}).find((place) => !(NPC_OUTFIT_PLACES as readonly string[]).includes(place));
  if (strange !== undefined) throw new Error(`$.outfit.wears.${strange}: unknown place`);
  return {
    looks: Object.fromEntries(NPC_LOOKS.map((field) => (
      [field, stableName(looks[field], `$.outfit.looks.${field}`)]))) as unknown as PlayerAppearanceSelection,
    ...(wears === undefined ? {} : { wears: Object.fromEntries(NPC_OUTFIT_PLACES.flatMap((place) => (
      wears[place] === undefined ? [] : [[place, outfitPiece(wears[place], `$.outfit.wears.${place}`)]]))) }),
    ...(source.holds === undefined ? {} : { holds: outfitPiece(source.holds, '$.outfit.holds') }),
  };
};
const personDay = (value: unknown): NpcDayContentDefinition => {
  const source = object(value, '$.day');
  const hours = source.hours === undefined ? undefined : (() => {
    const shift = object(source.hours, '$.day.hours');
    const from = boundedInteger(shift.from, '$.day.hours.from', NPC_DAY_HOURS.first, NPC_DAY_HOURS.last);
    const to = boundedInteger(shift.to, '$.day.hours.to', NPC_DAY_HOURS.first, NPC_DAY_HOURS.last);
    if (to - from < NPC_DAY_HOURS.shortest) throw new Error(`$.day.hours: expected at least ${NPC_DAY_HOURS.shortest} hours`);
    return { from, to, ...(shift.rest === undefined ? {} : {
      rest: boundedInteger(shift.rest, '$.day.hours.rest', from + 1, to - 1),
    }) };
  })();
  const bed = source.bed === undefined ? undefined : (() => {
    const place = object(source.bed, '$.day.bed');
    const cupboard = place.cupboard === undefined ? undefined : object(place.cupboard, '$.day.bed.cupboard');
    return {
      spaceId: integer(place.spaceId, '$.day.bed.spaceId'),
      tileX: integer(place.tileX, '$.day.bed.tileX'),
      tileY: integer(place.tileY, '$.day.bed.tileY'),
      ...(cupboard === undefined ? {} : { cupboard: {
        tileX: integer(cupboard.tileX, '$.day.bed.cupboard.tileX'),
        tileY: integer(cupboard.tileY, '$.day.bed.cupboard.tileY'),
      } }),
    };
  })();
  const waitsForNew = source.waitsForNew === undefined ? undefined : (() => {
    const wait = object(source.waitsForNew, '$.day.waitsForNew'), until = boundedInteger(wait.until, '$.day.waitsForNew.until', 0, 23);
    if (until > 4 && until < 19) throw new Error('$.day.waitsForNew.until: expected an hour of the evening or of the night');
    return { until, playedMinutes: boundedInteger(wait.playedMinutes, '$.day.waitsForNew.playedMinutes', 1, 1_440) };
  })();
  const night = source.night === undefined ? undefined : (() => {
    const after = object(source.night, '$.day.night'), until = after.until === undefined ? undefined : boundedInteger(after.until, '$.day.night.until', 0, 23);
    if (until !== undefined && until > 4 && until < 19) throw new Error('$.day.night.until: expected an hour of the evening or of the night');
    if (after.call !== undefined && after.call !== 'knock' && after.call !== 'bell') throw new Error('$.day.night.call: expected knock or bell');
    if (until === undefined && after.call === undefined) throw new Error('$.day.night: expected an hour or a way to call them');
    if (after.words !== undefined && (!Array.isArray(after.words) || after.words.length === 0 || after.words.length > 8)) throw new Error('$.day.night.words: expected 1..8 lines');
    const words = (after.words as readonly unknown[] | undefined)?.map((line, index) => {
      const said = string(line, `$.day.night.words[${index}]`); if (said.length > 80) throw new Error(`$.day.night.words[${index}]: expected at most 80 letters`); return said;
    });
    // Whoever can be called has something to say about it.
    if (after.call !== undefined && words === undefined) throw new Error('$.day.night.words: expected 1..8 lines');
    return { ...(until === undefined ? {} : { until }), ...(after.call === undefined ? {} : { call: after.call as 'knock' | 'bell' }),
      ...(after.dearerPermille === undefined ? {} : { dearerPermille: boundedInteger(after.dearerPermille, '$.day.night.dearerPermille', 0, 1_000) }), ...(words === undefined ? {} : { words }) };
  })();
  return { ...(hours === undefined ? {} : { hours }), ...(bed === undefined ? {} : { bed }), ...(waitsForNew === undefined ? {} : { waitsForNew }), ...(night === undefined ? {} : { night }) };
};

export function parseNpcDefinition(value: string | unknown): NpcContentDefinition {
  const source = object(decoded(value), '$');
  const home = object(source.home, '$.home');
  const ai = object(source.ai, '$.ai');
  const facing = string(source.facing, '$.facing');
  const aiKind = string(ai.kind, '$.ai.kind');
  const commerce = source.commerce === undefined ? undefined : object(source.commerce, '$.commerce');
  const villageOrders = commerce?.villageOrders === undefined ? undefined
    : array(commerce.villageOrders, '$.commerce.villageOrders').map((entry, index) => {
      const order = object(entry, `$.commerce.villageOrders[${index}]`);
      const quantity = integer(order.quantity, `$.commerce.villageOrders[${index}].quantity`, 1);
      const bonusBronze = integer(order.bonusBronze, `$.commerce.villageOrders[${index}].bonusBronze`);
      const stars = order.stars === undefined ? undefined : integer(order.stars, `$.commerce.villageOrders[${index}].stars`, 1);
      if (stars !== undefined && stars > 5) throw new Error(`$.commerce.villageOrders[${index}].stars: there are five stars`);
      if (quantity > 65_535) throw new Error(`$.commerce.villageOrders[${index}].quantity: exceeds bounded order quantity`);
      if (bonusBronze > 4_294_967_295) throw new Error(`$.commerce.villageOrders[${index}].bonusBronze: exceeds bounded bronze bonus`);
      const orderId = string(order.id, `$.commerce.villageOrders[${index}].id`);
      if (!/^[a-z0-9]+(?:_[a-z0-9]+)*$/u.test(orderId)) {
        throw new Error(`$.commerce.villageOrders[${index}].id: expected stable order id`);
      }
      return {
        id: orderId,
        title: string(order.title, `$.commerce.villageOrders[${index}].title`),
        item: id(order.item, 'item', `$.commerce.villageOrders[${index}].item`),
        quantity,
        ...(stars === undefined ? {} : { stars }),
        bonusBronze,
        sortOrder: integer(order.sortOrder, `$.commerce.villageOrders[${index}].sortOrder`),
      };
    });
  if ((villageOrders?.length ?? 0) > 64) throw new Error('$.commerce.villageOrders: exceeds 64 offers');
  const recipeExchange = commerce?.recipeExchange === undefined ? undefined : (() => {
    const exchange = object(commerce.recipeExchange, '$.commerce.recipeExchange');
    const payment = object(exchange.payment, '$.commerce.recipeExchange.payment');
    const count = integer(payment.count, '$.commerce.recipeExchange.payment.count', 1);
    const recipes = array(exchange.recipes, '$.commerce.recipeExchange.recipes')
      .map((entry, index) => id(entry, 'recipe', `$.commerce.recipeExchange.recipes[${index}]`));
    if (count > 65_535) throw new Error('$.commerce.recipeExchange.payment.count: exceeds bounded payment quantity');
    if (recipes.length === 0 || recipes.length > 64) throw new Error('$.commerce.recipeExchange.recipes: expected 1 to 64 recipes');
    return { payment: { item: id(payment.item, 'item', '$.commerce.recipeExchange.payment.item'), count }, recipes };
  })();
  if (!['up', 'down', 'left', 'right'].includes(facing)) throw new Error('$.facing: invalid facing');
  if (aiKind !== 'stationary' && aiKind !== 'fishing_cycle') throw new Error('$.ai.kind: invalid AI kind');
  const fishingAi = ai;
  const legacyFishing=aiKind==='fishing_cycle'&&fishingAi.castTicks===undefined
    &&fishingAi.waitTicks===undefined&&fishingAi.reelTicks===undefined&&fishingAi.restTicks===undefined
    &&fishingAi.initialRestTicks===undefined&&fishingAi.barkChanceOneIn===undefined&&fishingAi.barks===undefined;
  const legacyFishingDefaults=legacyFishing?{
    castTicks:20,waitTicks:{minimum:500,maximum:900,step:20},reelTicks:20,
    restTicks:{minimum:300,maximum:600,step:20},initialRestTicks:{minimum:120,maximum:240,step:20},
    barkChanceOneIn:5,barks:["I swear it was THIS big...","The lake's keeping its secrets today.",
      'Patience catches more fish than fancy bait.',"Easy now... don't spook the silverfin.",
      'A quiet line is still a hopeful line.','Nearly had that one!',
      'The best bites come when nobody is watching.','Just one more cast...'],
  }:undefined;
  const fishingSource=legacyFishingDefaults??fishingAi;
  const tickRange = (key: 'waitTicks' | 'restTicks' | 'initialRestTicks') => {
    const range = object(fishingSource[key], `$.ai.${key}`);
    const minimum = integer(range.minimum, `$.ai.${key}.minimum`, 1);
    const maximum = integer(range.maximum, `$.ai.${key}.maximum`, 1);
    const step = integer(range.step, `$.ai.${key}.step`, 1);
    if (minimum > maximum) throw new Error(`$.ai.${key}: minimum exceeds maximum`);
    if (maximum > 72_000) throw new Error(`$.ai.${key}.maximum: exceeds bounded phase duration`);
    if ((maximum - minimum) % step !== 0) throw new Error(`$.ai.${key}.step: must divide phase duration range`);
    return { minimum, maximum, step };
  };
  const parsedAi: NpcAiContentDefinition = aiKind === 'stationary'
    ? { kind: 'stationary' }
    : (() => {
      const castTicks = integer(fishingSource.castTicks, '$.ai.castTicks', 1);
      const reelTicks = integer(fishingSource.reelTicks, '$.ai.reelTicks', 1);
      const barkChanceOneIn = integer(fishingSource.barkChanceOneIn, '$.ai.barkChanceOneIn', 1);
      const barks = array(fishingSource.barks, '$.ai.barks').map((entry, index) => {
        const bark = string(entry, `$.ai.barks[${index}]`);
        if (bark.length > 160) throw new Error(`$.ai.barks[${index}]: exceeds 160 characters`);
        return bark;
      });
      if (castTicks > 72_000) throw new Error('$.ai.castTicks: exceeds bounded phase duration');
      if (reelTicks > 72_000) throw new Error('$.ai.reelTicks: exceeds bounded phase duration');
      if (barkChanceOneIn > 1_000_000) throw new Error('$.ai.barkChanceOneIn: exceeds bounded chance denominator');
      if (barks.length > 64) throw new Error('$.ai.barks: exceeds 64 barks');
      return {
        kind: 'fishing_cycle' as const,
        castTicks,
        waitTicks: tickRange('waitTicks'),
        reelTicks,
        restTicks: tickRange('restTicks'),
        initialRestTicks: tickRange('initialRestTicks'),
        barkChanceOneIn,
        barks,
      };
    })();
  const runtimeId = unsignedIntegerText(source.runtimeId, '$.runtimeId');
  const parsedMount: NpcMountContentDefinition | undefined = source.mount === undefined ? undefined : (() => {
    const mount = object(source.mount, '$.mount');
    if (mount.adapter !== 'boat' && mount.adapter !== 'horse') throw new Error('$.mount.adapter: invalid mount adapter');
    const skills = {
      ...(mount.traversalAbilities === undefined ? {} : { traversalAbilities: parseTraversalAbilities(mount.traversalAbilities, '$.mount.traversalAbilities') }),
      ...(mount.replacesAbilities === undefined ? {} : { replacesAbilities: parseTraversalAbilities(mount.replacesAbilities, '$.mount.replacesAbilities') }),
      ...(mount.requiredSkill === undefined ? {} : { requiredSkill: stableName(mount.requiredSkill, '$.mount.requiredSkill') }),
      ...(mount.jumpSkill === undefined ? {} : { jumpSkill: stableName(mount.jumpSkill, '$.mount.jumpSkill') }),
    };
    if (mount.adapter === 'boat') return {
      adapter: 'boat',
      ...skills,
      reachFixed: boundedInteger(mount.reachFixed, '$.mount.reachFixed', 1, 0xffff_ffff),
    };
    const jump = object(mount.jump, '$.mount.jump');
    const wander = object(mount.wander, '$.mount.wander');
    return {
      adapter: 'horse',
      ...skills,
      reachFixed: boundedInteger(mount.reachFixed, '$.mount.reachFixed', 1, 0xffff_ffff),
      dismountDistanceFixed: boundedInteger(mount.dismountDistanceFixed, '$.mount.dismountDistanceFixed', 1, 0xffff_ffff),
      jump: {
        maximumBlockedTiles: boundedInteger(jump.maximumBlockedTiles, '$.mount.jump.maximumBlockedTiles', 1, 64),
        maximumApproachTiles: boundedInteger(jump.maximumApproachTiles, '$.mount.jump.maximumApproachTiles', 0, 64),
        durationTicks: boundedInteger(jump.durationTicks, '$.mount.jump.durationTicks', 1, 72_000),
      },
      wander: {
        radiusFixed: boundedInteger(wander.radiusFixed, '$.mount.wander.radiusFixed', 1, 0xffff_ffff),
        speedFixed: boundedInteger(wander.speedFixed, '$.mount.wander.speedFixed', 1, 0xffff_ffff),
        decisionMinimumTicks: boundedInteger(wander.decisionMinimumTicks, '$.mount.wander.decisionMinimumTicks', 1, 72_000),
        decisionJitterTicks: boundedInteger(wander.decisionJitterTicks, '$.mount.wander.decisionJitterTicks', 1, 72_000),
        blockedRetryTicks: boundedInteger(wander.blockedRetryTicks, '$.mount.wander.blockedRetryTicks', 1, 72_000),
      },
    };
  })();
  const parsedWildlifeProfile: NpcWildlifeProfileContentDefinition | undefined = source.wildlifeProfile === undefined
    ? undefined
    : (() => {
      const profile = object(source.wildlifeProfile, '$.wildlifeProfile');
      return {
        species: stableName(profile.species, '$.wildlifeProfile.species'),
        variant: boundedInteger(profile.variant, '$.wildlifeProfile.variant', 0, 65_535),
        packId: unsignedIntegerText(profile.packId, '$.wildlifeProfile.packId'),
        habitat: stableName(profile.habitat, '$.wildlifeProfile.habitat'),
      };
    })();
  if (parsedMount?.adapter === 'horse' && parsedWildlifeProfile === undefined) {
    throw new Error('$.wildlifeProfile: horse mount requires an authored wildlife profile');
  }
  const life = parsePersonLifeFields(source);
  return {
    ...common(source, 'npc'),
    ...(source.traversalAbilities === undefined ? {} : { traversalAbilities: parseTraversalAbilities(source.traversalAbilities) }),
    ...(legacyFishing||source.legacyCompatibility===true?{legacyCompatibility:true as const}:{}),
    runtimeId,
    actorAsset: string(source.actorAsset, '$.actorAsset'),
    displayName: string(source.displayName, '$.displayName'),
    ...(source.shortName === undefined ? {} : { shortName: string(source.shortName, '$.shortName') }),
    ...(source.familyName === undefined ? {} : { familyName: string(source.familyName, '$.familyName') }),
    home: { spaceId: integer(home.spaceId, '$.home.spaceId'), tileX: integer(home.tileX, '$.home.tileX'), tileY: integer(home.tileY, '$.home.tileY') },
    facing: facing as NpcContentDefinition['facing'],
    ai: parsedAi,
    ...(source.dialogue === undefined ? {} : { dialogue: id(source.dialogue, 'dialogue', '$.dialogue') }),
    ...(source.spawnPolicy === undefined ? {} : { spawnPolicy: (() => {
      if (source.spawnPolicy !== 'dynamic') throw new Error('$.spawnPolicy: invalid spawn policy');
      return 'dynamic' as const;
    })() }),
    ...(parsedMount === undefined ? {} : { mount: parsedMount }),
    ...(parsedWildlifeProfile === undefined ? {} : { wildlifeProfile: parsedWildlifeProfile }),
    ...(source.shop === undefined ? {} : { shop: id(source.shop, 'shop', '$.shop') }),
    questGiver: array(source.questGiver, '$.questGiver').map((entry, index) => id(entry, 'quest', `$.questGiver[${index}]`)),
    health: integer(source.health, '$.health', 1),
    ...(source.barks === undefined || aiKind === 'fishing_cycle' ? {} : {
      barks: array(source.barks, '$.barks').map((entry, index) => string(entry, `$.barks[${index}]`)),
    }),
    ...(source.runtimeKind === undefined ? {} : { runtimeKind: string(source.runtimeKind, '$.runtimeKind') }),
    ...(source.initialDecisionDelayTicks === undefined ? {} : {
      initialDecisionDelayTicks: integer(source.initialDecisionDelayTicks, '$.initialDecisionDelayTicks', 1),
    }),
    ...(source.protectedPack === undefined ? {} : (() => {
      const pack = object(source.protectedPack, '$.protectedPack');
      return { protectedPack: {
        packId: string(pack.packId, '$.protectedPack.packId'),
        response: string(pack.response, '$.protectedPack.response'),
        durationTicks: integer(pack.durationTicks, '$.protectedPack.durationTicks', 1),
      } };
    })()),
    ...(commerce === undefined ? {} : { commerce: {
      ...(villageOrders === undefined ? {} : { villageOrders }),
      ...(recipeExchange === undefined ? {} : { recipeExchange }),
    } }),
    ...(source.child === undefined ? {} : { child: childOnly(source, life) }),
    ...(source.day === undefined ? {} : { day: personDay(source.day) }),
    ...(source.outfit === undefined ? {} : { outfit: parseNpcOutfit(source.outfit) }),
    ...life,
  };
}

/** What could be fought, ridden, hunted or robbed is never a child. */
function childOnly(source: Record<string, unknown>, { rounds }: PersonLifeFields): true {
  if (source.child !== true) throw new Error('$.child: expected true');
  const never = ['mount', 'wildlifeProfile', 'protectedPack', 'spawnPolicy', 'shop', 'commerce', 'work'].find((key) => source[key] !== undefined);
  if (never !== undefined) throw new Error(`$.${never}: a child has no such thing`);
  requireChildsDay(rounds);
  return true;
}

export function parseDialogueDefinition(value: string | unknown): DialogueContentDefinition {
  const source = object(decoded(value), '$');
  return {
    ...common(source, 'dialogue'),
    initialNodeId: string(source.initialNodeId, '$.initialNodeId'),
    ...(source.shop === undefined ? {} : { shop: id(source.shop, 'shop', '$.shop') }),
    nodes: array(source.nodes, '$.nodes').map((entry, nodeIndex) => {
      const node = object(entry, `$.nodes[${nodeIndex}]`);
      const mode = string(node.mode, `$.nodes[${nodeIndex}].mode`);
      if (mode !== 'dialogue' && mode !== 'shop') throw new Error(`$.nodes[${nodeIndex}].mode: invalid mode`);
      return {
        id: string(node.id, `$.nodes[${nodeIndex}].id`), speaker: string(node.speaker, `$.nodes[${nodeIndex}].speaker`),
        body: string(node.body, `$.nodes[${nodeIndex}].body`), mode,
        ...(node.frameId === undefined ? {} : { frameId: id(node.frameId, 'frame', `$.nodes[${nodeIndex}].frameId`) }),
        choices: array(node.choices, `$.nodes[${nodeIndex}].choices`).map((entry, choiceIndex) => {
          const choice = object(entry, `$.nodes[${nodeIndex}].choices[${choiceIndex}]`);
          const quest = choice.quest === undefined ? undefined : object(choice.quest, `$.nodes[${nodeIndex}].choices[${choiceIndex}].quest`);
          if (choice.tone !== undefined && !['normal', 'accept', 'decline'].includes(choice.tone as string)) {
            throw new Error('choice.tone: invalid tone');
          }
          if (choice.questMarker !== undefined && choice.questMarker !== 'offer' && choice.questMarker !== 'complete') {
            throw new Error('choice.questMarker: invalid marker');
          }
          if (quest !== undefined && !['available', 'active', 'complete', 'turned_in'].includes(quest.requires as string)) {
            throw new Error('choice.quest.requires: invalid quest state');
          }
          if (quest?.action !== undefined && quest.action !== 'accept' && quest.action !== 'turn_in') {
            throw new Error('choice.quest.action: invalid quest action');
          }
          return {
            id: string(choice.id, 'choice.id'), label: string(choice.label, 'choice.label'),
            nextNodeId: choice.nextNodeId === null ? null : string(choice.nextNodeId, 'choice.nextNodeId'),
            ...(choice.tone === undefined ? {} : {
              tone: string(choice.tone, 'choice.tone') as NonNullable<DialogueChoiceContentDefinition['tone']>,
            }),
            ...(choice.questMarker === undefined ? {} : { questMarker: string(choice.questMarker, 'choice.questMarker') as 'offer' | 'complete' }),
            ...(quest === undefined ? {} : { quest: {
              quest: id(quest.quest, 'quest', 'choice.quest.quest'),
              requires: string(quest.requires, 'choice.quest.requires') as 'available' | 'active' | 'complete' | 'turned_in',
              ...(quest.action === undefined ? {} : { action: string(quest.action, 'choice.quest.action') as 'accept' | 'turn_in' }),
            } }),
          };
        }),
      };
    }),
  };
}
