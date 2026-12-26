import { createHash } from 'node:crypto';

/** A bridge is painted for the land it stands in; nobody sees two of them at once. */
const BRIDGE_LANDS: ReadonlySet<string> = new Set(['cinder', 'desert', 'farm', 'fell', 'old', 'quay', 'tower', 'village']);
/** What the north has by the dozen. */
const NORTH_KINDS: ReadonlySet<string> = new Set(['boulder', 'rapids', 'sight', 'tor', 'tree', 'wayside']);

/** Stable families, independent of catalog order/count and global release revision. */
function semanticFamily(asset: { readonly category: string; readonly name: string }): string {
  const { category, name } = asset;
  const stem = name.replace(/^[a-z]+_cf_/, '');
  let family: string;
  if (category === 'tiles') {
    family = /(?:desert|savanna|shroom|volcanic|dungeon|cave|snow|swamp|beach|hearth|wood|interior|cellar)/.exec(stem)?.[0] ?? 'core';
    return `terrain-${family}`;
  }
  if (category === 'characters') {
    if (/^(npc|enemy|wildlife)_/.test(name)) {
      return `${name.split('_')[0]}-${stem.split('_')[0]}`;
    }
    if (/(?:hair|shirt|pants|shoes)_/.test(stem)) {
      // Standing, mounted and action frames for one cosmetic travel together.
      return `player-${stem.replace(/_(?:idle|running|action)$/, '')}`;
    }
    return playerCorePack(name);
  }
  if (category === 'trees') return `trees-${stem.split('_')[0]}`;
  if (category === 'props') {
    // The rooms of the mage tower: nobody else needs them.
    if (name.startsWith('prop_tower_')) return 'props-tower';
    // A wall that joins itself has some sixty pictures to a sheet: each stone comes only where a map has such a wall.
    if (/^prop_(?:garden|old_stone)_/.test(name)) return `props-${name.startsWith('prop_garden_') ? 'garden' : 'old-stone'}${/_wall(?:_|$)/.test(name) ? '-wall' : ''}`;
    // The two castle sets, some three hundred pictures: each stone comes only where it stands, its wall sheets, its towers and gates and what lies under snow apart.
    const castle = /^prop_(?:bridge_[a-z]+_)?(fortress|palace)(_(?:high_|low_)?wall(?=$|_(?:broken|pier|snow))|_walk(?=$|_(?:open|span|floor|snow)))?/.exec(name);
    if (castle !== null) return `props-${castle[1]}${castle[2] === undefined ? '' : castle[2] === '_walk' ? '-walk' : '-wall'}${name.endsWith('_snow') ? '-snow' : ''}`;
    if (name.startsWith('prop_castle_')) return 'props-castle';
    const castleHouse = /^prop_house_(fortress|palace)(_snow)?_(?:(roof|slates)|(wall|gable|parapet))?/.exec(name);
    if (castleHouse !== null) return `props-house-${castleHouse[1]}${castleHouse[2] ?? ''}-${castleHouse[3] !== undefined ? 'roof' : castleHouse[4] !== undefined ? 'wall' : 'parts'}`;
    // Painted houses: the roofs by the colour of their slates and by their pitch, the walls and what hangs on them by their stone.
    const house = /^prop_house_(pale|old|later)_(?:(?:roof|slates)_([a-z]+)|(wall|gable|parapet))?/.exec(name);
    if (house !== null) return `props-house-${house[1]}-${house[2] === undefined ? house[3] === undefined ? 'parts' : 'wall' : `roof-${house[2]}`}`;
    // A great foe is some eighty megabytes of drawings: each family of its moves comes by itself, what all share too.
    const boss = /^boss_([a-z]+_[a-z]+|effects|portraits)_([a-z]+)/.exec(name); // `breath` and `breath3` travel together
    if (boss !== null) return `props-boss-${boss[1]}-${boss[2]}`;
    // Pictures of today are named without `cf`: the word after `prop_` is their family. Taken for one family, 1,650 of them made a
    // single pack of twenty pages, and a map with one of them fetched all twenty.
    const own = /^prop_(?!cf_)([a-z]+)(?:_([a-z]+))?(?:_([a-z]+))?/.exec(name);
    if (own !== null) {
      const [, first, second, third] = own;
      if (first === 'bridge' && third !== undefined && BRIDGE_LANDS.has(third)) return `props-bridge-${third}`;
      if (first === 'old' && second !== undefined) return `props-old-${second}`;
      if (first === 'north' && second !== undefined && NORTH_KINDS.has(second)) return `props-north-${second}`;
      return `props-${first}`;
    }
    // A sailing ship is some twenty megabytes of drawings: each kind is fetched only where one is in view.
    family = stem.split('_')[0]!;
    if (family === 'ship' || family === 'hearth' || family === 'willow') family += `-${stem.split('_')[1] ?? 'core'}`;
    return `props-${family}`;
  }
  return category;
}

/**
 * Static world S6: the former `player-core` pack (seven 2 MiB pages, about 27 MB decoded), split so a
 * client loads only what it draws. The standing and mounted frames of the default outfit (the
 * `player_cf_hair`-style names without a cosmetic suffix) join that cosmetic's own pack.
 */
const DEFAULT_OUTFIT_PACKS: Readonly<Record<string, string>> = {
  hair: 'player-hair-1-brown', farmer_shirt: 'player-shirt-farmer-green',
  farmer_pants: 'player-pants-farmer-white-brown', shoes: 'player-shoes-brown',
};
function playerCorePack(name: string): string {
  // The body every player draws: standing, mounted and action frames (loaded at startup).
  if (/^(?:player|rider|action)_cf_(?:base|hands)$/.test(name) || name === 'avatar_base') return 'player-body';
  const outfit = /^(?:player|rider)_cf_(hair|farmer_shirt|farmer_pants|shoes)$/.exec(name)?.[1];
  if (outfit !== undefined) return DEFAULT_OUTFIT_PACKS[outfit]!;
  // Torch and lantern: the held sheets and their hands.
  if (/^(?:tool|hands)_cf_(?:torch|lantern)_/.test(name)) return 'player-held-light';
  // One pack per swing or cast sheet, and one per tool kind for the tiered tool sheets.
  const action = /^tool_cf_(?:iron_|wooden_)?(axe|hoe|pickaxe|sword|bow|fishing_rod|watering_can)_action$/.exec(name)?.[1];
  if (action !== undefined) return `player-action-${action}`;
  const tiered = /^tool_(?:wood|stone|copper|iron|silver|gold)_(axe|hoe|pickaxe)$/.exec(name)?.[1];
  if (tiered !== undefined) return `player-tools-${tiered}`;
  if (/^wearable_cf_/.test(name)) return 'player-wearable-plate';
  // Humanoid actors (angels, goblins, knights, orcs): one pack per family.
  const actor = /^actor_cf_([a-z]+)_/.exec(name)?.[1];
  if (actor !== undefined) return `actor-${actor}`;
  if (/^horse_/.test(name)) return 'mount-horse';
  if (/^avatar_cf_/.test(name)) return 'player-avatar-legacy';
  return 'player-core';
}

export function contentAddressedFilename(kind: 'atlas' | 'pack', bytes: Uint8Array | string): string {
  return `${kind}-${createHash('sha256').update(bytes).digest('hex')}.${kind === 'atlas' ? 'png' : 'json'}`;
}

export function semanticAtlasPack(asset: { readonly category: string; readonly name: string }): string {
  return semanticFamily(asset).replaceAll('_', '-');
}
