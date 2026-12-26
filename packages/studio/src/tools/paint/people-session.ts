import { NPC_DAY_HOURS, PLAYER_HITBOX_FOOT_OFFSET, positionCollides, TILE_SIZE_FIXED, withName, type ContentRegistry, type DialogueContentDefinition, type MapPoint, type NpcContentDefinition, type NpcOutfitContentDefinition, type NpcOutfitPieceContentDefinition, type NpcOutfitPlace, type SpaceContentDefinition } from '@orchard/sim';
import { hearthInteriorCollision } from '@orchard/sim/hearth-interiors';
import { roomPlanCollisionForSpace } from '@orchard/sim/room-plan-space';
import { harbourSide, homeFaults, islandDoors, livesHere, roomDoors, villageHomes, villageHousing, workHours, type HomeFault } from '@orchard/sim/living/harbour';
import type { UiStudioDayHours } from '@orchard/ui/studio';
import type { Wardrobe } from '@orchard/ui/wardrobe';
import { freshWord, plainName, without } from './content-session.js';
import type { TalkSession } from './talk-session.js';

export type Person = NpcContentDefinition; type Outfit = NpcOutfitContentDefinition; type Looks = Outfit['looks'];

// ---------- people and the world they stand in ----------
/** Everybody who lives here, also those who say nothing yet. Boats, horses and visitors are no people. */
export const everybody = (session: TalkSession): readonly Person[] => [...session.definitions.values()].filter((entry): entry is Person => entry.kind === 'npc' && livesHere(entry)).sort((a, b) => a.displayName.localeCompare(b.displayName));
/** The world as it will be with this draft. */
export const withPeople = (registry: ContentRegistry, session: TalkSession): ContentRegistry => ({ ...registry, npcs: new Map([...session.definitions.values()].flatMap(entry => entry.kind === 'npc' ? [[entry.id, entry] as const] : [])) });
export const spaceOf = (registry: ContentRegistry, spaceId: number): SpaceContentDefinition | null => [...registry.spaces.values()].find(space => space.spaceId === spaceId && space.retired !== true) ?? null;
export const placeName = (registry: ContentRegistry, spaceId: number): string => spaceId === 0 ? 'Main island' : spaceOf(registry, spaceId)?.name ?? 'A place that is gone';
/** Where somebody can stand: outside, and in every room that is not for somebody's own use. */
export function placesToStand(registry: ContentRegistry): readonly { readonly spaceId: number; readonly name: string }[] {
  const rooms = [...registry.spaces.values()].filter(space => space.retired !== true && space.spaceId !== 0 && space.ownerOnly !== true && (space.hearthInterior !== undefined || space.hearthLobby !== undefined || (space.portals ?? []).length > 0));
  return [{ spaceId: 0, name: 'Main island' }, ...rooms.map(({ spaceId, name }) => ({ spaceId, name })).sort((a, b) => a.name.localeCompare(b.name))];
}

const feet = ({ tileX, tileY }: MapPoint) => ({ x: (tileX + .5) * TILE_SIZE_FIXED, y: (tileY + .5) * TILE_SIZE_FIXED + PLAYER_HITBOX_FOOT_OFFSET });
/** Whether a person fits on this tile of a room, by the same rule the world walks by. Null: only the game knows. */
export function roomBlocked(registry: ContentRegistry, spaceId: number, tile: MapPoint): boolean | null { const map = spaceId === 0 ? null : hearthInteriorCollision(registry, spaceId) ?? roomPlanCollisionForSpace(registry, spaceId); return map === null ? null : positionCollides(feet(tile), map); }
/** Who else stands on this tile at work. */
export const standsThere = (people: readonly Person[], self: string, spaceId: number, tile: MapPoint): Person | null => people.find(({ id, home }) => id !== self && home.spaceId === spaceId && home.tileX === tile.tileX && home.tileY === tile.tileY) ?? null;

// ---------- the day ----------
export const clock = (hour: number): string => `${hour}:00`;
/** The day without what is empty in it. */
function withDay(person: Person, day: NonNullable<Person['day']>): Person { const rest = without(person, 'day') as unknown as Person, left = Object.fromEntries(Object.entries(day).filter(([, value]) => value !== undefined)); return Object.keys(left).length > 0 ? { ...rest, day: left } : rest; }
/** Other hours. Null: as the village keeps them. The break in the middle of the shift is not written down. */
export function withHours(person: Person, hours: UiStudioDayHours | null): Person {
  if (hours === null) return withDay(person, without(person.day ?? {}, 'hours'));
  const { first, last, shortest } = NPC_DAY_HOURS, from = Math.max(first, Math.min(last - shortest, hours.from)), to = Math.max(from + shortest, Math.min(last, hours.to)), middle = Math.floor((from + to) / 2), rest = hours.rest === undefined ? undefined : Math.max(from + 1, Math.min(to - 1, hours.rest));
  return withDay(person, { ...person.day, hours: { from, to, ...(rest === undefined || rest === middle ? {} : { rest }) } });
}
export interface BedChoice { readonly spaceId: number; readonly house: string; readonly tileX: number; readonly tileY: number; /** Who sleeps in it. */ readonly sleeper: Person | null; readonly cupboard: { readonly tileX: number; readonly tileY: number } | null }
/** Every bed of the world with the nearest cupboard that is nobody's, or that this person has already. */
export function bedsOf(registry: ContentRegistry, self: string): readonly BedChoice[] {
  const housing = villageHousing(registry), people = [...registry.npcs.values()], mine = registry.npcs.get(self)?.runtimeId ?? '', sleeps = (runtimeId: string | undefined) => people.find(person => person.runtimeId === runtimeId) ?? null;
  return housing.interiors.flatMap(house => house.furniture.filter(({ kind }) => kind.endsWith('_bed')).map((bed): BedChoice => {
    const free = house.furniture.filter(({ id, kind }) => /_(cupboard|wardrobe)$/u.test(kind) && (housing.ownsStorage(mine, house.spaceId, id) || !people.some(({ runtimeId }) => housing.ownsStorage(runtimeId, house.spaceId, id))));
    const far = (thing: MapPoint) => Math.abs(thing.tileX - bed.tileX) + Math.abs(thing.tileY - bed.tileY), near = [...free].sort((a, b) => far(a) - far(b))[0];
    return { spaceId: house.spaceId, house: house.name, tileX: bed.tileX, tileY: bed.tileY, sleeper: sleeps(housing.sleeper(house.spaceId, bed.id)), cupboard: near ? { tileX: near.tileX, tileY: near.tileY } : null };
  }));
}
/** The bed this person has now, by their own data or as the village keeps it. */
export const bedOf = (registry: ContentRegistry, self: string): BedChoice | null => bedsOf(registry, self).find(({ sleeper }) => sleeper?.id === self) ?? null;
/** Another bed. Null: the one the village keeps for them, or none. */
export const withBed = (person: Person, bed: BedChoice | null): Person => withDay(person, bed === null ? without(person.day ?? {}, 'bed') : { ...person.day, bed: { spaceId: bed.spaceId, tileX: bed.tileX, tileY: bed.tileY, ...(bed.cupboard ? { cupboard: bed.cupboard } : {}) } });
export const hasVillageBed = (person: Person): boolean => villageHomes.some(([id]) => id === person.id);

export interface WayStep { readonly icon: 'home' | 'walk' | 'ferry' | 'work'; readonly words: string }
/** How somebody comes from their bed to their place, the way the world walks it. A fault: they cannot. */
export function wayToWork(registry: ContentRegistry, person: Person): { readonly steps: readonly WayStep[]; readonly fault: string | null; readonly tiles: number } {
  const bed = bedOf(registry, person.id), fire = workHours(registry, person).fire, { home } = person, place = placeName(registry, home.spaceId), work: WayStep = { icon: 'work', words: fire ? 'At their fire' : home.spaceId === 0 ? 'At their place outside' : `At their place in ${place}` };
  if (!bed) return { steps: [work], fault: null, tiles: 0 };
  const steps: WayStep[] = [{ icon: 'home', words: `Out of bed in ${bed.house}` }];
  if (home.spaceId === bed.spaceId) return roomDoors(registry, bed.spaceId) ? { steps: [...steps, work], fault: null, tiles: 0 } : { steps, fault: `${bed.house} has no door`, tiles: 0 };
  const out = islandDoors(registry, bed.spaceId); if (!out) return { steps, fault: `${bed.house} has no door to the island. Whoever sleeps there has to work there.`, tiles: 0 };
  const into = home.spaceId === 0 ? null : islandDoors(registry, home.spaceId); if (home.spaceId !== 0 && !into) return { steps, fault: `${place} has no door to the island. Whoever works there has to sleep there.`, tiles: 0 };
  const from = { tileX: out.exit.toTileX, tileY: out.exit.toTileY }, to = into ? { tileX: into.enter.fromTileX, tileY: into.enter.fromTileY } : home, over = harbourSide(from.tileX, from.tileY) !== harbourSide(to.tileX, to.tileY);
  if (over) return { steps: [...steps, { icon: 'walk', words: 'To the jetty' }, { icon: 'ferry', words: 'Over the water by ferry' }, { icon: 'walk', words: 'From the jetty' }, work], fault: null, tiles: 0 };
  const tiles = Math.abs(from.tileX - to.tileX) + Math.abs(from.tileY - to.tileY); return { steps: [...steps, { icon: 'walk', words: `About ${tiles} steps outside` }, work], fault: null, tiles };
}
/** Farther than this the world may not find the way around what stands in it. */
export const FAR_WALK = 220;

/** Others whose home is not right. The world takes no change while there is somebody new among them. */
export const homeless = (next: ContentRegistry, self: string): readonly Person[] => [...new Set(homeFaults(next).map(({ person }) => person))].flatMap(id => id === self ? [] : next.npcs.get(id) ?? []);

export interface PersonFault { readonly job: 'looks' | 'place' | 'day'; readonly words: string }
const HOME_WORDS: Readonly<Record<HomeFault['fault'], string>> = { no_bed: 'Their bed is not there any more', no_cupboard: 'They have no cupboard of their own in that house', bed_taken: 'Somebody else sleeps in their bed', cupboard_taken: 'Their cupboard belongs to somebody else' };
/** What the world would refuse about a person, and what a player would find odd. `next` is the world with the draft in it. */
export function personFaults(next: ContentRegistry, person: Person, wardrobe: Wardrobe | undefined): readonly PersonFault[] {
  const faults: PersonFault[] = homeFaults(next).flatMap(entry => entry.person === person.id ? [{ job: 'day', words: HOME_WORDS[entry.fault] }] : []), { home, outfit } = person, people = [...next.npcs.values()].filter(livesHere);
  if (home.spaceId !== 0 && !spaceOf(next, home.spaceId)) faults.push({ job: 'place', words: 'The room they work in is gone' }); else if (roomBlocked(next, home.spaceId, home)) faults.push({ job: 'place', words: 'Something stands where they work' });
  const other = standsThere(people, person.id, home.spaceId, home); if (other) faults.push({ job: 'place', words: `${other.displayName} stands on the same place` });
  const { fault } = wayToWork(next, person); if (fault) faults.push({ job: 'day', words: fault });
  if (outfit && wardrobe) for (const [place, worn] of Object.entries({ ...outfit.wears, ...(outfit.holds ? { holds: outfit.holds } : {}) })) if (worn && !(place === 'holds' ? wardrobe.held[worn.piece] : wardrobe.pieces[worn.piece])) faults.push({ job: 'looks', words: `The wardrobe has no "${pieceName(worn.piece)}" any more` });
  return faults;
}

// ---------- the looks ----------
const NAMES: Readonly<Record<string, string>> = { head_chefs_hat: "Cook's hat", head_cooks_headscarf: 'Headscarf', head_miners_helmet: "Miner's cap", head_flower_garland: 'Garland', book_quill: 'Quill book', staff_crystal_claw: 'Claw staff', pail_wood: 'Wooden pail', farmer_white_brown: 'White', body_flannel_braces: 'Braces', body_sleeveless_vest: 'Vest', body_chef_jacket: "Cook's coat", body_smith_apron: "Smith's apron", body_cook_apron: "Cook's apron", body_leather_jerkin: 'Jerkin', body_scale_hauberk: 'Scale coat', body_full_cuirass: 'Cuirass', bald: 'None', none: 'None' };
/** `body_long_robe` and `staff_orb` as a person says them: "Long robe", "Orb staff". */
export const pieceName = (piece: string): string => NAMES[piece] ?? plainName(`x.${piece.replace(/^(head|body|cloak|legs|feet|hands|farmer)_/u, '').replace(/^(axe|basket|bow|bucket|can|crossbow|hoe|lantern|pail|pick|rod|shovel|spade|staff|torch|wand)_(.+)$/u, '$2_$1')}`);
export type LookPart = 'skin' | 'eyes' | 'hair' | 'beard' | NpcOutfitPlace | 'holds';
export const LOOK_PARTS: readonly { readonly id: LookPart; readonly name: string }[] = [{ id: 'skin', name: 'Skin' }, { id: 'eyes', name: 'Eyes' }, { id: 'hair', name: 'Hair' }, { id: 'beard', name: 'Beard' }, { id: 'head', name: 'Hat' }, { id: 'body', name: 'Top' }, { id: 'cloak', name: 'Cloak' }, { id: 'legs', name: 'Legs' }, { id: 'feet', name: 'Shoes' }, { id: 'hands', name: 'Gloves' }, { id: 'holds', name: 'In hand' }];
/** What stands under the clothes at these places: a plain shirt, trousers and shoes. */
const PLAIN: Readonly<Partial<Record<LookPart, { readonly fact: 'shirtKind' | 'pantsKind' | 'shoesKind'; readonly of: 'shirt' | 'pants' | 'shoes'; readonly word: string }>>> = { body: { fact: 'shirtKind', of: 'shirt', word: 'shirt' }, legs: { fact: 'pantsKind', of: 'pants', word: 'trousers' }, feet: { fact: 'shoesKind', of: 'shoes', word: 'shoes' } };
const HELD_KINDS = [['magic', 'Magic', /^(staff|wand|spell|book)/u], ['work', 'For work', /^(axe_felling|hatchet|basket|broom|bucket|butterfly|can|frying|hammer_forge|hoe|knife|ladle|lantern|pail|pick|pitchfork|rod|scythe|shovel|sickle|spade|torch|apple)/u], ['weapons', 'Weapons', /./u]] as const;
export type HeldKind = typeof HELD_KINDS[number][0];
export const HELD_GROUPS: readonly { readonly id: HeldKind; readonly name: string }[] = HELD_KINDS.map(([id, name]) => ({ id, name }));
export const heldKind = (piece: string): HeldKind => HELD_KINDS.find(([, , fits]) => fits.test(piece))![0];
/** The armour of the hearth and the blades in steps belong to the players: it shows how far one has come. */
const forPlayers = (piece: string): boolean => /_hearth_/u.test(piece) || /^((?:great)?sword|bow|greataxe|spear|knives|pair)_(wooden|stone|copper|bronze|iron|steel|silver|gold)$/u.test(piece);

export interface LookChoice { readonly id: string; readonly name: string; readonly outfit: Outfit; readonly chosen: boolean }
const wear = (outfit: Outfit, place: NpcOutfitPlace, piece: NpcOutfitPieceContentDefinition | undefined): Outfit => { const wears = Object.fromEntries(Object.entries({ ...outfit.wears, [place]: piece }).filter(([, value]) => value !== undefined)), rest = without(outfit, 'wears') as unknown as Outfit; return Object.keys(wears).length > 0 ? { ...rest, wears } : rest; };
const hold = (outfit: Outfit, piece: NpcOutfitPieceContentDefinition | undefined): Outfit => { const rest = without(outfit, 'holds') as unknown as Outfit; return piece ? { ...rest, holds: piece } : rest; };
const look = (outfit: Outfit, next: Partial<Looks>): Outfit => ({ ...outfit, looks: { ...outfit.looks, ...next } });
/** Everything one part of a person can be, each as the whole outfit it would give. */
export function lookChoices(outfit: Outfit, part: LookPart, wardrobe: Wardrobe, held: HeldKind = 'magic'): readonly LookChoice[] {
  const { looks } = outfit, choice = (id: string, next: Outfit, chosen: boolean, name = pieceName(id)): LookChoice => ({ id, name, outfit: next, chosen });
  switch (part) {
    case 'skin': return Object.keys(wardrobe.colours.skin.tones).map(skin => choice(skin, look(outfit, { skin }), looks.skin === skin));
    case 'eyes': return ['natural', ...Object.keys(wardrobe.colours.eyes.colours)].map(eyes => choice(eyes, look(outfit, { eyes }), looks.eyes === eyes));
    case 'hair': return ['bald', ...wardrobe.hair].map(hairKind => choice(hairKind, look(outfit, { hairKind }), looks.hairKind === hairKind));
    case 'beard': return ['none', ...wardrobe.beards].map(beard => choice(beard, look(outfit, { beard }), looks.beard === beard));
    case 'holds': return [choice('none', hold(outfit, undefined), outfit.holds === undefined), ...Object.keys(wardrobe.held).filter(piece => (!forPlayers(piece) && heldKind(piece) === held) || piece === outfit.holds?.piece).map(piece => choice(piece, hold(outfit, piece === outfit.holds?.piece ? outfit.holds : { piece }), piece === outfit.holds?.piece))];
    default: {
      const plain = PLAIN[part], worn = outfit.wears?.[part], under = plain ? wardrobe.starters[plain.of].map(kind => choice(`${plain.fact}.${kind}`, look(wear(outfit, part, undefined), { [plain.fact]: kind }), worn === undefined && looks[plain.fact] === kind, `${pieceName(kind)} ${plain.word}`)) : [choice('none', wear(outfit, part, undefined), worn === undefined)];
      return [...under, ...Object.entries(wardrobe.pieces).filter(([piece, { slot, people }]) => slot === part && ((!forPlayers(piece) && !people) || piece === worn?.piece)).map(([piece]) => choice(piece, wear(outfit, part, piece === worn?.piece ? worn : { piece }), piece === worn?.piece))];
    }
  }
}

/** The same person without hat and staff, which would stand in front of the clothes. */
export const bareheaded = (outfit: Outfit): Outfit => wear(hold(outfit, undefined), 'head', undefined);
export const WAY_PARTS = ['Main', 'Edge', 'Detail', 'Inside'] as const;
/** Stuffs that can stand for each other: cloth and leather, metals, wood and bone, stones. */
const STUFFS: readonly (readonly string[])[] = [['cloth', 'leather'], ['metal'], ['wood', 'bone'], ['gem']];
export interface ColourChoice { readonly id: string; readonly name: string; readonly inks: readonly [string, string, string]; readonly chosen: boolean; readonly outfit: Outfit }
export interface ColourRow { readonly name: string; readonly choices: readonly ColourChoice[] }
const inksOf = (ramp: readonly string[]): ColourChoice['inks'] => [`#${ramp[1]!}`, `#${ramp[3]!}`, `#${ramp[5]!}`];
/** The colours a part can have: of the hair, or of each part of a piece that takes colour. */
export function colourRows(outfit: Outfit, part: LookPart, wardrobe: Wardrobe): readonly ColourRow[] {
  const { looks } = outfit, { colours } = wardrobe;
  if (part === 'hair' || part === 'beard') return (part === 'hair' ? looks.hairKind === 'bald' : looks.beard === 'none') ? [] : [{ name: 'Colour', choices: Object.entries(colours.hair).map(([hairColour, ramp]) => ({ id: hairColour, name: pieceName(hairColour), inks: inksOf(ramp), chosen: looks.hairColour === hairColour, outfit: look(outfit, { hairColour }) })) }];
  const worn = part === 'holds' ? outfit.holds : part === 'skin' || part === 'eyes' ? undefined : outfit.wears?.[part], own = worn && (part === 'holds' ? wardrobe.held[worn.piece] : wardrobe.pieces[worn.piece])?.way; if (!worn || !own) return [];
  const base = own.split('/'), now = (worn.way ?? own).split('/');
  return base.flatMap((first, index): ColourRow[] => {
    if (first === '-') return []; const stuffs = STUFFS.find(group => group.includes(first.split('.')[0]!)) ?? [first.split('.')[0]!];
    return [{ name: WAY_PARTS[index]!, choices: stuffs.flatMap(stuff => Object.entries(colours.ramps[stuff] ?? {}).map(([name, ramp]): ColourChoice => {
      const id = `${stuff}.${name}`, way = now.map((old, at) => at === index ? id : old).join('/'), piece: NpcOutfitPieceContentDefinition = way === own ? { piece: worn.piece } : { piece: worn.piece, way };
      return { id, name: `${pieceName(name)} ${stuff}`, inks: inksOf(ramp), chosen: now[index] === id, outfit: part === 'holds' ? hold(outfit, piece) : wear(outfit, part as NpcOutfitPlace, piece) };
    })) }];
  });
}

export const PLAIN_LOOKS: Looks = { hairKind: 'curly_short', shirtKind: 'farmer_white_brown', pantsKind: 'farmer_white_brown', shoesKind: 'brown', hairColour: 'brown', skin: 'fair', eyes: 'natural', beard: 'none' };
/** The first outfit of somebody who had a drawing: plain clothes, with choices that this wardrobe has. */
export function plainOutfit(wardrobe: Wardrobe): Outfit {
  const one = (wanted: string, all: readonly string[]) => all.includes(wanted) ? wanted : all[0]!, { starters } = wardrobe;
  return { looks: { ...PLAIN_LOOKS, hairKind: one(PLAIN_LOOKS.hairKind, wardrobe.hair), shirtKind: one(PLAIN_LOOKS.shirtKind, starters.shirt), pantsKind: one(PLAIN_LOOKS.pantsKind, starters.pants), shoesKind: one(PLAIN_LOOKS.shoesKind, starters.shoes) } };
}
type Ready = { readonly name: string } & Pick<Outfit, 'wears' | 'holds'>;
/** Clothes that go together, to begin with. Face and hair stay as they are. */
export const READY_OUTFITS: readonly Ready[] = [
  { name: 'Plain' },
  { name: 'Wizard', wears: { head: { piece: 'head_wizard_hat' }, body: { piece: 'body_long_robe', way: 'cloth.blue/cloth.purple/metal.gold/cloth.charcoal' }, cloak: { piece: 'cloak_ragged_mantle', way: 'cloth.blue/cloth.purple/metal.gold/cloth.charcoal' } }, holds: { piece: 'staff_orb' } },
  { name: 'Scholar', wears: { body: { piece: 'body_long_robe', way: 'cloth.charcoal/cloth.red/metal.silver/cloth.linen' }, feet: { piece: 'feet_soft_shoes' } }, holds: { piece: 'book_quill' } },
  { name: 'Cook', wears: { head: { piece: 'head_chefs_hat' }, body: { piece: 'body_chef_jacket' }, legs: { piece: 'legs_trousers', way: 'cloth.charcoal/leather.brown/metal.brass/cloth.linen' } }, holds: { piece: 'ladle' } },
  { name: 'Smith', wears: { head: { piece: 'head_bandana' }, body: { piece: 'body_smith_apron' }, hands: { piece: 'hands_work_gloves' }, feet: { piece: 'feet_work_boots' } }, holds: { piece: 'hammer_forge' } },
  { name: 'Farmer', wears: { head: { piece: 'head_straw_hat' }, body: { piece: 'body_flannel_braces' }, legs: { piece: 'legs_trousers', way: 'cloth.brown/leather.brown/metal.brass/cloth.linen' }, feet: { piece: 'feet_gumboots' } }, holds: { piece: 'pitchfork' } },
  { name: 'Traveller', wears: { body: { piece: 'body_linen_tunic' }, cloak: { piece: 'cloak_hooded_cloak' }, legs: { piece: 'legs_breeches' }, feet: { piece: 'feet_riding_boots' } } },
  { name: 'Guard', wears: { head: { piece: 'head_kettle_hat' }, body: { piece: 'body_brigandine' }, legs: { piece: 'legs_leather_leggings' }, hands: { piece: 'hands_leather_bracers' }, feet: { piece: 'feet_work_boots' } }, holds: { piece: 'halberd' } },
];
export const dressed = ({ looks }: Outfit, { wears, holds }: Ready): Outfit => ({ looks, ...(wears ? { wears } : {}), ...(holds ? { holds } : {}) });

// ---------- coming and going ----------
/** Another name. Where they speak under the old one in their own letters, they speak under the new one. */
export function renamed(person: Person, talk: DialogueContentDefinition | null, displayName: string): readonly (Person | DialogueContentDefinition)[] {
  const own = talk?.nodes.some(({ speaker }) => speaker === person.displayName); return [withName(person, displayName), ...(talk && own ? [{ ...talk, nodes: talk.nodes.map(node => node.speaker === person.displayName ? { ...node, speaker: displayName } : node) }] : [])];
}
/** Numbers of people count down from here; those above belong to doors. */
const LAST_NUMBER = 4_294_965_999;
/** Somebody new: they stand at this place, look like the person on the page, and have one letter to begin with. */
export function newPerson(session: TalkSession, registry: ContentRegistry, name: string, like: Person, home: Person['home']): { readonly person: Person; readonly talk: DialogueContentDefinition } {
  const taken = new Set([...[...session.definitions.values()].flatMap(entry => entry.kind === 'npc' ? [entry.runtimeId] : []), ...[...registry.npcs.values()].map(({ runtimeId }) => runtimeId), ...[...registry.spaces.values()].flatMap(space => (space.portals ?? []).map(({ runtimeId }) => runtimeId))]);
  let number = LAST_NUMBER; while (taken.has(String(number))) number -= 1;
  const word = freshWord(name, stem => session.definitions.has(`npc:${stem}`) || session.definitions.has(`dialogue:${stem}`) || registry.npcs.has(`npc:${stem}`)), dialogue = `dialogue:${word}` as const;
  return { person: withName<Person>({ id: `npc:${word}`, kind: 'npc', schemaVersion: 1, runtimeId: String(number), actorAsset: like.actorAsset, displayName: name, home, facing: 'down', ai: { kind: 'stationary' }, dialogue, questGiver: [], health: 100, traversalAbilities: ['walk'], ...(like.outfit ? { outfit: like.outfit } : {}) }, name),
    talk: { id: dialogue, kind: 'dialogue', schemaVersion: 1, initialNodeId: 'hello', nodes: [{ id: 'hello', speaker: name, body: 'Good day to you.', mode: 'dialogue', choices: [{ id: 'goodbye', label: 'Goodbye.', nextNodeId: null }] }] } };
}
/** The nearest tile beside somebody where nobody stands and nothing is in the way. */
export function besides(registry: ContentRegistry, people: readonly Person[], { home }: Person, blocked: (tile: MapPoint) => boolean): Person['home'] {
  for (let far = 1; far < 6; far++) for (const [x, y] of [[far, 0], [-far, 0], [0, far], [far, far], [-far, far], [0, -far]] as const) { const tile = { tileX: home.tileX + x, tileY: home.tileY + y }; if (!standsThere(people, '', home.spaceId, tile) && !(home.spaceId === 0 ? blocked(tile) : roomBlocked(registry, home.spaceId, tile))) return { spaceId: home.spaceId, ...tile }; }
  return home;
}
