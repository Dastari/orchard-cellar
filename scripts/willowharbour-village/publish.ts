/**
 * Puts the new Willowharbour on a live world, or takes it off again, in one command.
 *
 *   npx tsx scripts/willowharbour-village/publish.ts <directory> --host URL --database NAME --token-file FILE [--token-label LABEL]
 *     [--change village | main-island | oases | cinderwake | willow-green | willow-harbour | willow-basin | willow-cart | willow-works | willow-bridges | willow-jetty | north-jetty | mill-bridge | willow-shores | willow-ramps | ramps | quarry-wall | moor-wall | red-wall | woods | tower | marlow | bob-farm | fin-dock | place-woods | farmers-union | country-house | sunken-court | wood-lodge | old-drains | castle | drains-hatches | plants | hides | wild-trees-right | regions | cinder-gate | cinder-ways | cinder-dock | cinder-path | cinder-woods | cinder-shores | cinder-stacks | cinder-ashguard | release-map] [--dry-run | --undo] [--revision N] [--content HASH] [--tries N]
 *
 * `--change main-island` does the same with the mended terrain of the main island (scripts/main-island/apply.ts),
 * `--change oases` with the shores of its two oases (scripts/main-island/oases.ts),
 * `--change cinderwake` with the mended cliffs, coasts and rivers of Cinderwake (scripts/cinderwake/apply.ts),
 * `--change willow-green` and `--change willow-harbour` with one hero place of the village each (scripts/willowharbour-village/hero.ts), in any order,
 * `--change willow-basin` opens the basins of the harbour, after `willow-harbour`, so that every boat gets out,
 * `--change willow-cart` clears the road of the freight cart (BUG-190) and the head of the freight quay, in any order with the others,
 * `--change willow-works` with the works, the smithy and the charcoal burner (scripts/willowharbour-village/hero.ts), in any order with the others,
 * `--change willow-bridges` lays the stone and the oak bridges (scripts/willowharbour-village/bridges.ts), in any order with the others,
 * `--change willow-jetty` turns the quay arm of bridge pieces in the north into a timber jetty (scripts/willowharbour-village/jetty.ts), in any order with the others,
 * `--change north-jetty` puts a small jetty on the north coast of the main island (scripts/main-island/north-jetty.ts), in any order with the others,
 * `--change mill-bridge` lays the first bridge of the main island, stone, over its river (scripts/main-island/mill-bridge.ts), once the world knows decks,
 * `--change willow-shores` gives the low shores that lie shut in below a hill a way out (scripts/willowharbour-village/ways-out.ts), in any order with the others,
 * `--change ramps` and `--change willow-ramps` turn built stairs on open hills into natural ramps (scripts/main-island/ramps.ts), in any order with the others,
 * `--change quarry-wall` raises the cut wall of the quarry, four steps high (scripts/main-island/quarry-wall.ts), after `ramps`,
 * `--change moor-wall` raises the head of the moor, five steps high with one winding way up (scripts/main-island/moor-wall.ts), in any order with the others,
 * `--change red-wall` raises the red wall in the desert, six steps high and shut for everybody (scripts/main-island/red-wall.ts), in any order with the others,
 * `--change woods` with the dense woods of the main island (scripts/main-island/woods.ts), before `hides`. Its pictures have to follow at once, as with `cinder-woods`,
 * `--change tower` builds the hill of the mage tower with the tower, its pines and its terraces (scripts/main-island/tower-hill.ts). The content of the same release
 *   has to be live, its pictures have to follow at once, and it comes after `woods`, which leave its ground free,
 * `--change marlow`, `--change bob-farm` and `--change fin-dock` with Marlow's camp, Bob's farm and Fin's dock on the main island (scripts/main-island/place.ts),
 * `--change place-woods` with the closed woods around the farm and the lake (scripts/main-island/place-woods.ts), after `bob-farm` and `fin-dock`. Its pictures have to follow at once, as with `woods`,
 * `--change plants` without the wild grass and flowers that stand in water since the coasts and rivers were mended (scripts/main-island/plants.ts),
 * `--change hides` with bushes and tall grass people can stand in (scripts/main-island/hides.ts),
 * `--change wild-trees-right` puts the wild trees right that the map of 0.108 does not know (scripts/main-island/wild-trees.ts),
 * `--change regions` with the names of the land (scripts/map-regions/apply.ts); it moves no tile and no thing, and a world before the named regions does not know it,
 * `--change cinder-gate` with the Founders' gate and the ash shore of Cinderwake (scripts/cinderwake/place.ts), once the content of the same release is live and while the Warden is at home,
 * `--change cinder-ways` with the charred timber dock of Cinderwake in the place of its masonry dock and the ways of basalt and ash in the place of the bright paving, before the forest grows.
 *   Either can go alone: `--change cinder-dock` leaves the old road, `--change cinder-path` the old dock,
 * `--change cinder-woods` with the burnt forest of Cinderwake. Its pictures have to follow at once (scripts/ground-pictures/paint.ts): until then its trees are walls that nobody sees.
 * `--change cinder-ashguard` with the hall of the Ashguard in Quench, its yard and its ring, and the safe ground up to the upper gate (scripts/cinderwake/ashguard.ts), once the content of the same release is live,
 * `--change sunken-court` with the sunken court in the desert west of the southern hills (scripts/main-island/sunken-court.ts), once the content of the same release is live,
 * `--change wood-lodge` with the wood lodge in its glade by the eastern beach (scripts/main-island/wood-lodge.ts), once the content of the same release is live,
 * `--change old-drains` with the two hatches of the old drains of Willowharbour and the great barrel on its quay (scripts/willowharbour-village/old-drains.ts), once the content of the same release is live,
 * `--change drains-hatches` with two more hatches of the old drains, by the brook and behind the smithy (scripts/willowharbour-village/drains-hatches.ts), once the content of the same release is live,
 * `--change willow-brick-deck` makes the brick bridge of Willowharbour a deck, so that boats pass below it (scripts/willowharbour-village/bridge-decks.ts), once the world knows decks,
 * `--change willow-setts-deck` and `--change willow-greenhouse-deck` do the same with the bridge of the cobbled road and the oak bridge to the greenhouse,
 * `--change village-tide-house` with the Tide House at the end of the quay of Willowharbour (scripts/willowharbour-village/tide-house.ts), once the content of the same release is live,
 * `--change willow-field-deck` with the oak bridge to the field, once the world has a freight cart that knows decks,
 * `--change village-mill-water` lets the wheel of the village sawmill hang in the river (scripts/willowharbour-village/mill-water.ts), in any order with the others,
 * `--change release-map` with all map changes of a release as one publication and one undo (scripts/release-map/steps.ts), over all their islands.
 * Run it from the checkout of the release that is live, after its world, content and chunks are published. An Admin token is enough.
 *   1. Reads the map (`readLiveMapPublicationBase`, the private read for owner and Admins), the content and the chunk publication,
 *      and reads the rows of players (selects only). `live-state.json` and `rows.json` in <directory>.
 *   2. `apply.ts --make-room`, then `native-island-publication.ts`: the new map and its verified chunks, offline.
 *   3. Stages the chunks that changed and calls `publishLiveMapInSteps` with the revision it read, as Studio does: the clock of the world does not wait for it.
 *      Where a player, a person or a horse stands on a place that becomes solid, or a boat would lose its water or its shore, it makes the map again
 *      around them, three times at most: a player may be away for weeks, and a horse walks only while somebody is near. Then, and for wild animals,
 *      it waits and looks again, `--tries` times.
 *   4. Reads the map back and writes `published.json`, `changed-chunks.json` and `undo/`.
 * It moves and deletes nothing of a player. It refuses when the content of the world is not the content of this checkout, when the
 * chunks do not belong to the map or to the art of this checkout, and when a dry run in <directory> saw another revision or content.
 * `--dry-run` does everything but the staging and the publication. `--undo` publishes the map from before, from the same <directory>,
 * and refuses once anybody published a newer map. Two changes are undone in turn, the later one first: its undo brings back the map of the earlier one. The undo of the main island keeps the mended stairs (`way-back-map.json`): the world
 * takes no stair beside the end of a cliff, not even one it had before. Exit code: 0 done, 1 refused or failed, 2 things of players need a decision.
 */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { tables as bindings } from '@orchard/world-bindings';
import { bootstrapContentRegistry, buildContentRegistry, createMapDocumentDelta, HEARTH_ISLANDS, activeSurvivalLandmarks, mapDocumentSemanticHash, normalizeMapDocumentV3, parseMapDocumentV3, readMapChangeRefusal, walksOn, TILE_SIZE_FIXED, TOPSIDE_SPACE_ID, type ContentRegistry, type MapDocumentV3 } from '../../packages/sim/src/index.js';
import { worldChunkHash } from '../../packages/sim/src/world-chunk.js';
import { connectWorld, readLiveRows, refreshLiveMapBase, subscribeChunkInputs, withTimeout, type LiveMapRowJson, type LiveRows } from '../chunk-authority-live-rows.js';
import { manifestRoom } from '../release-map/manifest-room.js';
import { ASHGUARD_PIECES } from '../cinderwake/ashguard.js';
import { HARBOUR_SET } from '../cinderwake/harbour.js';
import { ashShore, foundersGate } from '../cinderwake/places.js';
import { SHORE_PIECES } from '../cinderwake/shores.js';
import { STACK_PIECES } from '../cinderwake/stacks.js';
import { savePublishedChunks } from '../ground-pictures/published.js';
import { boatLine, boatsIn, isBoat, isFreeMount, isWildAnimal, NEEDS_NO_GROUND, solidTiles, takenTiles, type HarmedBoat, type RoomReport } from '../map-change-room.js';
import { createDayRows } from '../map-change-day-rows.js';
import { onlySomebodyInTheWay, refusalWords, type WorldRefusal } from '../map-change-refusals.js';
import { readRows, type MapChangeReport, type RowReport, type RowTables } from '../map-change-rows.js';
import { FARMERS_UNION_PIECES } from '../main-island/farmers-union.js';
import { SUNKEN_COURT_PIECES } from '../main-island/sunken-court.js';
import { WOOD_LODGE_PIECES } from '../main-island/wood-lodge.js';
import { MAIN_PLACE } from '../main-island/ground.js';
import { COUNTRY_HOUSE_ASSETS } from '../main-island/country-house.js';
import { HILL_PIECES } from '../main-island/tower-hill.js';
import { LANES, RELEASE_STEPS, type ReleaseStep } from '../release-map/steps.js';
import { heroNews, type HeroFacts } from './heroes.js';
import { HOMES_PIECES } from './homes-two.js';
import { HOUSES_PIECES } from './homes-three.js';
import { CASTLE_PIECES } from './castle.js';
import { TIDE_PIECES } from './tide-house.js';
import { OLD_DRAINS_PIECES } from './old-drains.js';
import { DRAINS_HATCHES_PIECES } from './drains-hatches.js';
import { PRODUCTION_DATABASE, PRODUCTION_HOST, PRODUCTION_ORIGIN, readTokenFile, redact } from '../world-chunks-publish.js';

const root = fileURLToPath(new URL('../../', import.meta.url)), WAIT_MS = 15_000, LOOKS_BEFORE_MAKING = 8, KEY_WAIT_MS = 15_000;
const sleep = (ms: number) => new Promise(done => setTimeout(done, ms));

type Change = 'village' | 'main-island' | 'oases' | 'cinderwake' | 'willow-green' | 'willow-harbour' | 'willow-basin' | 'willow-cart' | 'willow-works' | 'castle' | 'willow-bridges' | 'willow-jetty' | 'north-jetty' | 'mill-bridge' | 'willow-shores' | 'willow-ramps' | 'ramps' | 'quarry-wall' | 'moor-wall' | 'red-wall' | 'woods' | 'tower' | 'marlow' | 'bob-farm' | 'fin-dock' | 'place-woods' | 'farmers-union' | 'country-house' | 'sunken-court' | 'wood-lodge' | 'old-drains' | 'village-homes' | 'village-houses' | 'drains-hatches' | 'plants' | 'hides' | 'wild-trees-right' | 'regions' | 'cinder-gate' | 'cinder-ways' | 'cinder-dock' | 'cinder-path' | 'cinder-woods' | 'release-map' | 'cinder-shores' | 'cinder-stacks' | 'cinder-ashguard' | 'willow-brick-deck' | 'willow-setts-deck' | 'willow-greenhouse-deck' | 'village-tide-house' | 'willow-field-deck' | 'village-mill-water' | 'cinder-anvil';
/** A place of the main island as a change of its own, with the pieces it stands on. */
const storyPlace = (id: string, mutation = id) => ({ make: ['scripts/main-island/place.ts', '--place', id], mutation, pieces: async () => new Set((JSON.parse(await readFile(new URL(`../main-island/places/${id}.json`, import.meta.url), 'utf8')) as { things: { art: string }[] }).things.map(({ art }) => art).filter(art => art.startsWith('prop_isle_'))) });
interface Place { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number; readonly arrival: { readonly tileX: number; readonly tileY: number } }
/** `also`: the other islands of a change that reaches over several. */
interface ChangeFacts { readonly place: Place; readonly also?: readonly Place[]; readonly make: readonly string[]; readonly mutation: string; readonly pieces: () => Promise<ReadonlySet<string>> }
/** What differs between the maps this publishes: where it looks, what makes the map, and which pieces the content must know. */
const piecesOf = (place: string) => async () => new Set(heroNews(JSON.parse(await readFile(new URL(`./heroes/${place}.json`, import.meta.url), 'utf8')) as HeroFacts));
export const CHANGES: Readonly<Record<Change | ReleaseStep, ChangeFacts>> = {
  village: { place: HEARTH_ISLANDS.willowharbour, make: ['scripts/willowharbour-village/apply.ts', '--make-room'], mutation: 'willowharbour', pieces: async () => {
    const island = JSON.parse(gunzipSync(await readFile(new URL('./island.json.gz', import.meta.url))).toString()) as { prefabs: { placements: { assetName: string }[] }[] };
    return new Set(island.prefabs.flatMap(prefab => prefab.placements.map(({ assetName }) => assetName)));
  } },
  'main-island': { place: MAIN_PLACE, make: ['scripts/main-island/apply.ts'], mutation: 'main-island', pieces: async () => new Set() },
  oases: { place: MAIN_PLACE, make: ['scripts/main-island/apply.ts', '--oases'], mutation: 'oases', pieces: async () => new Set() },
  cinderwake: { place: HEARTH_ISLANDS.cinderwake, make: ['scripts/cinderwake/apply.ts'], mutation: 'cinderwake', pieces: async () => new Set() },
  'willow-green': { place: HEARTH_ISLANDS.willowharbour, make: ['scripts/willowharbour-village/hero.ts', '--place', 'green'], mutation: 'willow-green', pieces: piecesOf('green') },
  'willow-harbour': { place: HEARTH_ISLANDS.willowharbour, make: ['scripts/willowharbour-village/hero.ts', '--place', 'harbour'], mutation: 'willow-harbour', pieces: piecesOf('harbour') },
  'willow-basin': { place: HEARTH_ISLANDS.willowharbour, make: ['scripts/willowharbour-village/hero.ts', '--place', 'basin'], mutation: 'willow-basin', pieces: piecesOf('basin') },
  'willow-cart': { place: HEARTH_ISLANDS.willowharbour, make: ['scripts/willowharbour-village/hero.ts', '--place', 'cart'], mutation: 'willow-cart', pieces: piecesOf('cart') },
  'willow-works': { place: HEARTH_ISLANDS.willowharbour, make: ['scripts/willowharbour-village/hero.ts', '--place', 'works'], mutation: 'willow-works', pieces: piecesOf('works') },
  'willow-bridges': { place: HEARTH_ISLANDS.willowharbour, make: ['scripts/willowharbour-village/bridges.ts'], mutation: 'willow-bridges', pieces: async () => new Set(['far', 'near', 'side'].map(side => `prop_bridge_lantern_${side}`)) },
  'willow-jetty': { place: HEARTH_ISLANDS.willowharbour, make: ['scripts/willowharbour-village/jetty.ts'], mutation: 'willow-jetty', pieces: async () => new Set() },
  'drains-hatches': { place: HEARTH_ISLANDS.willowharbour, make: ['scripts/willowharbour-village/drains-hatches.ts'], mutation: 'drains-hatches', pieces: async () => new Set(DRAINS_HATCHES_PIECES) },
  'willow-brick-deck': { place: HEARTH_ISLANDS.willowharbour, make: ['scripts/willowharbour-village/bridge-decks.ts', '--bridge', 'brick'], mutation: 'willow-brick-deck', pieces: async () => new Set() },
  'willow-setts-deck': { place: HEARTH_ISLANDS.willowharbour, make: ['scripts/willowharbour-village/bridge-decks.ts', '--bridge', 'setts'], mutation: 'willow-setts-deck', pieces: async () => new Set() },
  'willow-greenhouse-deck': { place: HEARTH_ISLANDS.willowharbour, make: ['scripts/willowharbour-village/bridge-decks.ts', '--bridge', 'greenhouse'], mutation: 'willow-greenhouse-deck', pieces: async () => new Set() },
  'village-tide-house': { place: HEARTH_ISLANDS.willowharbour, make: ['scripts/willowharbour-village/tide-house.ts'], mutation: 'village-tide-house', pieces: async () => new Set(TIDE_PIECES) },
  'willow-field-deck': { place: HEARTH_ISLANDS.willowharbour, make: ['scripts/willowharbour-village/bridge-decks.ts', '--bridge', 'field'], mutation: 'willow-field-deck', pieces: async () => new Set() },
  'hidden-forest-paths': { place: MAIN_PLACE, make: ['scripts/release-map/forest-path.ts'], mutation: 'hidden-forest-paths', pieces: async () => new Set() },
  'yarrow-fold': { place: MAIN_PLACE, make: ['scripts/release-map/yarrow.ts'], mutation: 'yarrow-fold', pieces: async () => new Set() },
  'main-mushrooms': { place: MAIN_PLACE, make: ['scripts/release-map/mushrooms.ts', '--island', 'main'], mutation: 'main-mushrooms', pieces: async () => new Set() },
  'willow-mushrooms': { place: HEARTH_ISLANDS.willowharbour, make: ['scripts/release-map/mushrooms.ts', '--island', 'willow'], mutation: 'willow-mushrooms', pieces: async () => new Set() },
  'cinder-anvil': { place: HEARTH_ISLANDS.cinderwake, make: ['scripts/release-map/cinder-anvil.ts'], mutation: 'cinder-anvil', pieces: async () => new Set() },
  'village-mill-water': { place: HEARTH_ISLANDS.willowharbour, make: ['scripts/willowharbour-village/mill-water.ts'], mutation: 'village-mill-water', pieces: async () => new Set() },
  'old-drains': { place: HEARTH_ISLANDS.willowharbour, make: ['scripts/willowharbour-village/old-drains.ts'], mutation: 'old-drains', pieces: async () => new Set(OLD_DRAINS_PIECES) },
  'village-homes': { place: HEARTH_ISLANDS.willowharbour, make: ['scripts/willowharbour-village/homes-two.ts'], mutation: 'village-homes', pieces: async () => new Set(HOMES_PIECES) },
  'village-houses': { place: HEARTH_ISLANDS.willowharbour, make: ['scripts/willowharbour-village/homes-three.ts'], mutation: 'village-houses', pieces: async () => new Set(HOUSES_PIECES) },
  castle: { place: HEARTH_ISLANDS.willowharbour, make: ['scripts/willowharbour-village/castle.ts'], mutation: 'castle', pieces: async () => new Set(CASTLE_PIECES) },
  'north-jetty': { place: MAIN_PLACE, make: ['scripts/main-island/north-jetty.ts'], mutation: 'north-jetty', pieces: async () => new Set() },
  'mill-bridge': { place: MAIN_PLACE, make: ['scripts/main-island/mill-bridge.ts'], mutation: 'mill-bridge', pieces: async () => new Set(['far', 'near'].map(side => `prop_bridge_lantern_${side}`)) },
  'willow-shores': { place: HEARTH_ISLANDS.willowharbour, make: ['scripts/willowharbour-village/ways-out.ts'], mutation: 'willow-shores', pieces: async () => new Set() },
  'willow-ramps': { place: HEARTH_ISLANDS.willowharbour, make: ['scripts/main-island/ramps.ts', '--island', 'willow'], mutation: 'willow-ramps', pieces: async () => new Set() },
  ramps: { place: MAIN_PLACE, make: ['scripts/main-island/ramps.ts', '--island', 'main'], mutation: 'ramps', pieces: async () => new Set() },
  'quarry-wall': { place: MAIN_PLACE, make: ['scripts/main-island/quarry-wall.ts'], mutation: 'quarry-wall', pieces: async () => new Set() },
  'moor-wall': { place: MAIN_PLACE, make: ['scripts/main-island/moor-wall.ts'], mutation: 'moor-wall', pieces: async () => new Set() },
  'red-wall': { place: MAIN_PLACE, make: ['scripts/main-island/red-wall.ts'], mutation: 'red-wall', pieces: async () => new Set() },
  'farmers-union': { place: MAIN_PLACE, make: ['scripts/main-island/farmers-union.ts'], mutation: 'farmers-union', pieces: async () => new Set(FARMERS_UNION_PIECES) },
  woods: { place: MAIN_PLACE, make: ['scripts/main-island/woods.ts'], mutation: 'woods', pieces: async () => new Set() },
  tower: { place: MAIN_PLACE, make: ['scripts/main-island/tower-hill.ts'], mutation: 'tower', pieces: async () => new Set(HILL_PIECES) },
  marlow: { place: MAIN_PLACE, ...storyPlace('marlow') },
  'bob-farm': { place: MAIN_PLACE, ...storyPlace('bob', 'bob-farm') },
  'fin-dock': { place: MAIN_PLACE, ...storyPlace('fin', 'fin-dock') },
  'place-woods': { place: MAIN_PLACE, make: ['scripts/main-island/place-woods.ts'], mutation: 'place-woods', pieces: async () => new Set() },
  'country-house': { place: MAIN_PLACE, make: ['scripts/main-island/country-house.ts'], mutation: 'country-house', pieces: async () => new Set(COUNTRY_HOUSE_ASSETS) },
  'sunken-court': { place: MAIN_PLACE, make: ['scripts/main-island/sunken-court.ts'], mutation: 'sunken-court', pieces: async () => new Set(SUNKEN_COURT_PIECES) },
  'wood-lodge': { place: MAIN_PLACE, make: ['scripts/main-island/wood-lodge.ts'], mutation: 'wood-lodge', pieces: async () => new Set(WOOD_LODGE_PIECES) },
  plants: { place: MAIN_PLACE, make: ['scripts/main-island/plants.ts'], mutation: 'plants', pieces: async () => new Set() },
  'wild-trees-right': { place: MAIN_PLACE, make: ['scripts/main-island/wild-trees.ts'], mutation: 'wild-trees-right', pieces: async () => new Set() },
  hides: { place: MAIN_PLACE, make: ['scripts/main-island/hides.ts'], mutation: 'hides', pieces: async () => new Set() },
  regions: { place: MAIN_PLACE, make: ['scripts/map-regions/apply.ts'], mutation: 'regions', pieces: async () => new Set() },
  'cinder-gate': { place: HEARTH_ISLANDS.cinderwake, make: ['scripts/cinderwake/place.ts', '--place', 'gate,shore'], mutation: 'cinder-gate', pieces: async () => new Set([foundersGate(), ashShore()].flatMap(({ things }) => things.map(({ art }) => `prop_cinder_${art}`))) },
  'cinder-ways': { place: HEARTH_ISLANDS.cinderwake, make: ['scripts/cinderwake/place.ts', '--place', 'harbour,path'], mutation: 'cinder-ways', pieces: async () => new Set(Object.keys(HARBOUR_SET).map(art => `prop_cinder_harbour_${art}`)) },
  'cinder-dock': { place: HEARTH_ISLANDS.cinderwake, make: ['scripts/cinderwake/place.ts', '--place', 'harbour'], mutation: 'cinder-dock', pieces: async () => new Set(Object.keys(HARBOUR_SET).map(art => `prop_cinder_harbour_${art}`)) },
  'cinder-path': { place: HEARTH_ISLANDS.cinderwake, make: ['scripts/cinderwake/place.ts', '--place', 'path'], mutation: 'cinder-path', pieces: async () => new Set() },
  'cinder-woods': { place: HEARTH_ISLANDS.cinderwake, make: ['scripts/cinderwake/place.ts', '--place', 'forest'], mutation: 'cinder-woods', pieces: async () => new Set() },
  'cinder-shores': { place: HEARTH_ISLANDS.cinderwake, make: ['scripts/cinderwake/place.ts', '--place', 'shores'], mutation: 'cinder-shores', pieces: async () => new Set(SHORE_PIECES) },
  'cinder-stacks': { place: HEARTH_ISLANDS.cinderwake, make: ['scripts/cinderwake/place.ts', '--place', 'stacks'], mutation: 'cinder-stacks', pieces: async () => new Set(STACK_PIECES) },
  'cinder-ashguard': { place: HEARTH_ISLANDS.cinderwake, make: ['scripts/cinderwake/place.ts', '--place', 'ashguard'], mutation: 'cinder-ashguard', pieces: async () => new Set(ASHGUARD_PIECES) },
  'release-map': { place: LANES[0].place, also: LANES.slice(1).map(({ place }) => place), make: ['scripts/release-map/make.ts'], mutation: 'release-map',
    pieces: async () => new Set((await Promise.all(RELEASE_STEPS.map(step => CHANGES[step].pieces()))).flatMap(pieces => [...pieces])) },
};

const isChange = (word: string): word is keyof typeof CHANGES => Object.hasOwn(CHANGES, word);
export interface Options { readonly change: keyof typeof CHANGES; readonly directory: string; readonly host: string; readonly database: string; readonly tokenFile: string; readonly tokenLabel: string | undefined;
  readonly mode: 'publish' | 'dry-run' | 'undo'; readonly revision: number | undefined; readonly content: string | undefined; readonly tries: number }
export function parseOptions(argv: readonly string[]): Options {
  const values = new Map<string, string>(), plain: string[] = [], known = ['--host', '--database', '--token-file', '--token-label', '--revision', '--content', '--tries', '--change'];
  let mode: Options['mode'] = 'publish';
  for (let at = 0; at < argv.length; at++) {
    const word = argv[at]!, next = argv[at + 1];
    if (word === '--dry-run' || word === '--undo') { if (mode !== 'publish') throw new Error('--dry-run and --undo do not go together'); mode = word === '--undo' ? 'undo' : 'dry-run'; }
    else if (known.includes(word)) { if (next === undefined || next.startsWith('--') || values.has(word)) throw new Error(`${word} needs one value`); values.set(word, next); at++; }
    else if (word.startsWith('--')) throw new Error(`unknown option ${word}`);
    else plain.push(word);
  }
  const need = (name: string) => { const value = values.get(name); if (value === undefined) throw new Error(`${name} is missing`); return value; };
  if (plain.length !== 1) throw new Error('give one directory');
  const number = (name: string) => { const value = values.get(name); if (value === undefined) return undefined; if (!/^[1-9]\d{0,8}$/u.test(value)) throw new Error(`${name} needs a number`); return Number(value); };
  const change = values.get('--change') ?? 'village'; if (!isChange(change)) throw new Error(`unknown change ${change}`);
  const url = new URL(need('--host')), database = need('--database');
  if (!/^https?:$/u.test(url.protocol) || url.pathname !== '/' || url.search !== '' || url.username !== '') throw new Error('--host needs a plain address');
  if (database === PRODUCTION_DATABASE && url.origin !== PRODUCTION_HOST) throw new Error(`${PRODUCTION_DATABASE} is only published at ${PRODUCTION_HOST}`);
  return { change, directory: resolve(plain[0]!), host: url.origin, database, tokenFile: resolve(need('--token-file')), tokenLabel: values.get('--token-label'), mode,
    revision: number('--revision'), content: values.get('--content'), tries: number('--tries') ?? 8 };
}

/** What a run, or the dry run before it, saw. */
export interface Seen { readonly host: string; readonly database: string; readonly revision: number; readonly contentHash: string; readonly registryHash: string }
type Live = Pick<LiveRows, 'mapRow' | 'contentRows' | 'contentHead' | 'published'>;

/** Everything that must be true before anything is made. Returns what it saw, or throws the reason. */
export function expectWorld(live: Live, target: { readonly host: string; readonly database: string }, wants: { readonly ours: ContentRegistry; readonly theirs: ContentRegistry; readonly pieces: ReadonlySet<string>;
  readonly assetRevision: string; readonly revision: number | undefined; readonly content: string | undefined; readonly before: Seen | null }): Seen {
  const { mapRow, published: { shadow } } = live;
  if (mapRow === null) throw new Error('the world has no map');
  if (shadow === null) throw new Error('the world has no chunks; publish them first (npm run world:chunks:publish)');
  const seen: Seen = { ...target, revision: mapRow.revision, contentHash: mapRow.contentHash, registryHash: wants.theirs.contentHash };
  if (wants.revision !== undefined && wants.revision !== seen.revision) throw new Error(`the map is at revision ${seen.revision}, not ${wants.revision}`);
  if (wants.content !== undefined && wants.content !== seen.registryHash) throw new Error(`the content is ${seen.registryHash}, not ${wants.content}`);
  if (wants.before !== null) for (const key of ['host', 'database', 'revision', 'contentHash', 'registryHash'] as const) if (wants.before[key] !== seen[key])
    throw new Error(`the dry run in this directory saw ${key} ${wants.before[key]}, now it is ${seen[key]}; make a new dry run in a new directory`);
  if (wants.content === undefined) {
    const drawn = (registry: ContentRegistry) => new Map([...registry.objects.values()].map(object => [object.components.sprite?.asset ?? '', JSON.stringify(object)]));
    const ours = drawn(wants.ours), theirs = drawn(wants.theirs), other = [...wants.pieces].filter(name => ours.get(name) !== theirs.get(name));
    if (other.length > 0) throw new Error(`the live content ${seen.registryHash} is not the content of this checkout: ${other.length} pieces of the village differ, such as ${other.slice(0, 3).join(', ')}. If that is meant, pass --content ${seen.registryHash}`);
  }
  const manifest = JSON.parse(shadow.manifestJson) as { sourceRevision?: number; sourceHash?: string; assetRevision?: string };
  if (manifest.sourceRevision !== mapRow.revision || manifest.sourceHash !== mapRow.contentHash) throw new Error(`the chunks belong to map revision ${manifest.sourceRevision}, the map is at ${mapRow.revision}; publish the chunks first`);
  if (shadow.contentHash !== seen.registryHash) throw new Error(`the chunks belong to content ${shadow.contentHash}, the world has ${seen.registryHash}; publish the chunks first`);
  if (manifest.assetRevision !== wants.assetRevision) throw new Error('the chunks belong to other art than packages/assets/generated of this checkout; run it from the released checkout, or `npm run assets:build` there first');
  return seen;
}

/** The same map in everything but its revision number. */
export function sameMap(one: string, other: string, registry: ContentRegistry): boolean {
  const landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID); return mapDocumentSemanticHash(parseMapDocumentV3(one, landmarks)) === mapDocumentSemanticHash(parseMapDocumentV3(other, landmarks));
}
/** The map of an undo, but for trees that cannot go back. The world moves no row that it lacks, so the map keeps naming the last place of trees that are gone.
 * And it plants none where a player stands, where something was put down since, or on ground that is shut (a wild tree may have grown there before a map shut it): that tree stays where it is now, if the old ground has room for it there. */
export function withoutGoneTrees(live: MapDocumentV3, back: MapDocumentV3, tables: RowTables): MapDocumentV3 {
  const there = new Set((tables.world_resource ?? []).map(row => String(row.id))), placed = live.resourcePlacements ?? [], later = new Map((back.resourcePlacements ?? []).map(placement => [placement.id, placement]));
  const goal = (tree: (typeof placed)[number]) => { const to = later.get(tree.id); return to === undefined ? `${tree.originTileX},${tree.originTileY}` : `${to.tileX},${to.tileY}`; };
  const goals = new Set(placed.map(goal)), taken = takenTiles(tables, new Set(placed.map(({ id }) => id))), solid = placed.length > 0 ? solidTiles(back) : () => true;
  const stuck = placed.filter(tree => { const to = goal(tree), [x, y] = to.split(',').map(Number) as [number, number]; return taken.has(to) || solid(x, y); });
  const stay = new Set(stuck.filter(({ tileX, tileY }) => !goals.has(`${tileX},${tileY}`) && !taken.has(`${tileX},${tileY}`) && !solid(tileX, tileY)).map(({ id }) => id)), gone = placed.filter(({ id }) => !there.has(id) || stay.has(id));
  if (gone.length === 0) return back;
  const ids = new Set(gone.map(({ id }) => id));
  return normalizeMapDocumentV3({ ...back, resourcePlacements: [...(back.resourcePlacements ?? []).filter(({ id }) => !ids.has(id)), ...gone] });
}
/** What an undo may do: a pool or a rock that nobody could walk up to before the change is out of reach again. */
export const outOfReachAgain = (row: Pick<RowReport, 'table' | 'fate'>): boolean => row.table === 'world_resource' && row.fate === 'cut-off';
/** A wild thing that the new map leaves out on purpose, a branch or a loose stone: its row stays, needs no ground, and an undo shows it again. */
export const leftOut = (row: Pick<RowReport, 'table' | 'key'>, hidden: ReadonlySet<string>): boolean => row.table === 'world_resource' && hidden.has(`resource-${row.key}`);
/** Players, people, animals and boats walk away; anything else needs somebody to decide. */
export const walksAway = (row: Pick<RowReport, 'table'>): boolean => row.table === 'player_position' || row.table === 'world_npc';
/** The place of every row on the island, without the walkers: the same before and after means nothing was put down or taken away. */
export function thingsKey(tables: RowTables, { minX, minY, maxX, maxY }: Place = HEARTH_ISLANDS.willowharbour): string {
  const list: string[] = [];
  for (const [table, rows] of Object.entries(tables)) for (const row of rows) {
    if (walksAway({ table: table as RowReport['table'] }) || Number(row.spaceId ?? 0) !== 0) continue;
    const x = Number(row.tileX ?? row.overworldTileX ?? Number(row.x) / TILE_SIZE_FIXED), y = Number(row.tileY ?? row.overworldTileY ?? Number(row.y) / TILE_SIZE_FIXED);
    if (x >= minX && x < maxX + 1 && y >= minY && y < maxY + 1) list.push(`${table} ${String(row.id ?? '')} ${x},${y}`);
  }
  return list.sort().join('\n');
}
/** The walkers that stand on one of `solid` right now. `deep`: the tiles of it with no free tile beside them. An animal at the edge walks out by
 * itself, the world allows every step out of a wall; on a whole island of animals one of them always stands at some edge. Water birds are at home on
 * water, the only solid ground that ever comes where they sit. Boats are too: `boatsUnderMapChange` asks what they need. `land`: the tiles of it that are
 * solid only for somebody in a boat, because water becomes land there. Whoever stands on a pier over that water gets firm ground below the feet. */
export function walkersOn(tables: RowTables, solid: ReadonlySet<string>, deep: ReadonlySet<string> = solid, land: ReadonlySet<string> = new Set()): string[] {
  return Object.entries(tables).filter(([table]) => walksAway({ table: table as RowReport['table'] })).flatMap(([table, rows]) => rows.filter(row => Number(row.spaceId ?? 0) === 0 && !NEEDS_NO_GROUND.has(String(row.kind)) && !isBoat(row))
    .map(row => ({ animal: isWildAnimal(row), tile: `${Math.floor(Number(row.x) / TILE_SIZE_FIXED)},${Math.floor(Number(row.y) / TILE_SIZE_FIXED)}` })).filter(({ animal, tile }) => (animal ? deep : solid).has(tile) && !(table === 'world_npc' && land.has(tile))).map(({ tile }) => `${table === 'player_position' ? 'a player' : 'a person or animal'} at ${tile}`));
}
/** Trees, rocks and what players put down: an animal is not led onto them. */
const LIES_THERE = ['world_resource', 'world_placeable', 'world_chest', 'world_crop'];
/** The world may refuse a tile: somebody came there meanwhile. So many tiles are tried for one animal before the release waits for it as for everybody else. */
const LEAD_TRIES = 12;
/** How far an animal is led at most, in tiles: out of a wood that closes round it. */
const LED = 24;
export interface Led { readonly id: string; readonly kind: string; readonly from: readonly [x: number, y: number]; readonly to: readonly [x: number, y: number] }
/** While nobody is near, animals stand still for days, and no lane makes room for one. So the release leads aside a horse or camel that something solid
 * comes for, and any other animal that could not walk out by itself: to the nearest tile that is `open` today, with nothing that closes on it or beside it, and nobody else on it.
 * A mount somebody rides goes with its rider. `barred` holds the tiles the world has refused already: somebody may have come there since the rows were read. */
export function leadAside(tables: RowTables, { shut, deep }: { readonly shut: ReadonlySet<string>; readonly deep: ReadonlySet<string> }, open: (x: number, y: number) => boolean, barred: ReadonlySet<string> = new Set()): readonly Led[] {
  const feet = [...tables.world_npc ?? [], ...tables.player_position ?? []].filter(row => Number(row.spaceId ?? 0) === 0), at = (row: RowTables[string][number]) => [Math.floor(Number(row.x) / TILE_SIZE_FIXED), Math.floor(Number(row.y) / TILE_SIZE_FIXED)] as const;
  const taken = new Set([...feet.map(row => at(row).join()), ...barred,
    ...LIES_THERE.flatMap(table => tables[table] ?? []).filter(row => Number(row.spaceId ?? 0) === 0).map(row => `${Number(row.tileX)},${Number(row.tileY)}`)]);
  const steps = Array.from({ length: (2 * LED + 1) ** 2 }, (_, i) => [i % (2 * LED + 1) - LED, Math.floor(i / (2 * LED + 1)) - LED] as const).sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
  return feet.filter(row => (isFreeMount(row) ? shut : isWildAnimal(row) && !NEEDS_NO_GROUND.has(String(row.kind)) ? deep : new Set()).has(at(row).join())).flatMap(row => {
    const from = at(row), step = steps.find(([a, b]) => { const x = from[0] + a, y = from[1] + b; return !taken.has(`${x},${y}`) && open(x, y) && [-1, 0, 1].every(d => [-1, 0, 1].every(c => !shut.has(`${x + c},${y + d}`))); });
    if (step === undefined) return []; const to = [from[0] + step[0], from[1] + step[1]] as const; taken.add(to.join()); return [{ id: String(row.id), kind: String(row.kind), from, to }]; });
}
/** Whether an animal that `leadAside` could lead away stands where something solid comes; those of `led` had their turn. */
export const restingInTheWay = (tables: RowTables, { shut, deep, land }: { readonly shut: ReadonlySet<string>; readonly deep: ReadonlySet<string>; readonly land: ReadonlySet<string> }, led: ReadonlySet<string>): boolean =>
  walkersOn({ world_npc: (tables.world_npc ?? []).filter(row => (isFreeMount(row) || isWildAnimal(row)) && !led.has(String(row.id))) }, shut, deep, land).length > 0;
/** Leads every animal of `whom` that had no turn yet. A tile the world refuses is barred, and the next nearest one tried. Returns how many had their turn. */
export async function leadAll(whom: (barred: ReadonlySet<string>) => readonly Led[], led: Set<string>, lead: (animal: Led) => Promise<boolean>): Promise<number> {
  const barred = new Set<string>(); let turns = 0;
  for (let next; (next = whom(barred).find(({ id }) => !led.has(id))) !== undefined; turns++) {
    const { id } = next; led.add(id);
    for (let tries = 1; next !== undefined && !await lead(next) && tries < LEAD_TRIES; tries++) { barred.add(next.to.join()); next = whom(barred).find(one => one.id === id); }
    if (next !== undefined) barred.add(next.to.join());
  }
  return turns;
}
class NeedsDecision extends Error {}

export async function main(argv: readonly string[]): Promise<void> {
  const options = parseOptions(argv), { directory, mode } = options, target = { host: options.host, database: options.database }, undo = mode === 'undo', { place, also = [], make: maker, mutation, pieces } = CHANGES[options.change], places = [place, ...also];
  const at = (...name: string[]) => join(directory, ...name), work = undo ? at('undo') : directory;
  const readJson = async <T>(path: string) => JSON.parse(await readFile(path, 'utf8')) as T;
  const save = (path: string, value: unknown) => writeFile(path, typeof value === 'string' ? value : JSON.stringify(value, (_, v: unknown) => typeof v === 'bigint' ? v.toString() : v), { mode: 0o600 });
  await mkdir(directory, { recursive: true, mode: 0o700 });
  // `publishing.json` alone: an earlier run ended between the publication and its own notes. The hashes below tell whether it went through.
  const note = [at('published.json'), ...(undo ? [at('publishing.json')] : [])].find(path => existsSync(path));
  const done = note === undefined ? null : await readJson<Seen & { from: number }>(note);
  if (undo && done === null) throw new Error('nothing was published from this directory');
  if (!undo && done !== null) throw new Error('this directory already holds a publication, and how to undo it; take a new one');
  if (undo && existsSync(at('undone.json'))) throw new Error('this publication is already undone');

  let token = await readTokenFile(options.tokenFile, options.tokenLabel); const world = await connectWorld(target, token), started = Date.now();
  const say = (text: string) => console.log(`[${options.change} ${((Date.now() - started) / 1000).toFixed(0).padStart(3)} s] ${redact(text, token)}`);
  /** Heavy steps run beside this process, so the connection to the world stays alive. Resolves with the exit code. */
  const run = async (script: string, ...args: string[]): Promise<{ code: number; out: string }> => {
    try { const { stdout } = await promisify(execFile)(process.execPath, [join(root, 'node_modules/tsx/dist/cli.mjs'), join(root, script), ...args], { cwd: root, maxBuffer: 1 << 26 }); return { code: 0, out: stdout }; }
    catch (error) { const { code, stdout = '', stderr = '' } = error as { code?: unknown; stdout?: string; stderr?: string }; return { code: typeof code === 'number' ? code : 1, out: `${stdout}\n${stderr}` }; }
  };
  const must = async (script: string, ...args: string[]) => { const { code, out } = await run(script, ...args); if (code === 0) return out;
    const why = /^(?:\w*Error: )(.*)/mu.exec(out)?.[1] ?? out.trim().slice(-600); throw why.includes('need a decision') ? new NeedsDecision(`nothing was published: ${why}`) : new Error(`${script}: ${why}`); };
  // Wake-up places, memory stones and the like are private. The world names their places to an Admin, without a word about whose they are.
  const today = createDayRows({ say, pause: () => sleep(KEY_WAIT_MS), read: async () => { token = await readTokenFile(options.tokenFile, options.tokenLabel); return readRows(options.host, options.database, token); },
    things: async () => { try { return JSON.parse(await withTimeout('things_on_the_island', world.connection.procedures.thingsOnTheIsland({}), 60_000)) as RowTables; }
      catch (error) { if (/timeout/u.test(String(error))) throw error; return null; /* An older world has no such answer; what is not checked is said below. */ } } });
  const rows = async () => { const day = await today(); await save(at('rows.json'), { capturedAt: new Date().toISOString(), tables: day.tables }); return day; };
  /** What the new map does to rows of a file. */
  const fates = async (file: string): Promise<RowReport[]> => {
    const report = (nth: number) => file.replace(/\.json$/u, nth === 0 ? '-report.json' : `-report-${nth}.json`);
    const found = await Promise.all(places.map(async ({ minX, minY, maxX, maxY, arrival }, nth) => {
      const { code, out } = await run('scripts/map-change-rows.ts', '--before', join(work, 'live-state.json'), '--after', join(work, 'candidate-map.json'), '--rows', file, '--start', `${arrival.tileX},${arrival.tileY}`, '--box', [minX, minY, maxX, maxY].join(), '--out', report(nth));
      if (code !== 0 && code !== 2) throw new Error(`the check of the players' things could not run: ${out.trim().slice(-400)}`);
      return readJson<MapChangeReport>(report(nth));
    }));
    if (found.length > 1) await save(report(0), { ...found[0], rows: found.flatMap(({ rows }) => rows) });
    const hidden = new Set((await readJson<{ generatedSuppressions: string[] }>(join(work, 'candidate-map.json'))).generatedSuppressions);
    return found.flatMap(({ rows }) => rows).filter(row => row.fate !== 'stays' && !leftOut(row, hidden));
  };
  /** What it does to boats, and with a report of closed tiles, which of them lie deep. */
  const room = async (file: string, ...shut: string[]): Promise<RoomReport> => { await must('scripts/map-change-room.ts', '--before', join(work, 'live-state.json'), '--after', join(work, 'candidate-map.json'), '--rows', file, '--out', join(work, 'room.json'), ...shut); return readJson<RoomReport>(join(work, 'room.json')); };
  const name = (row: RowReport) => `${row.label} ${row.what} at ${row.tileX},${row.tileY} (${row.because})`;

  try {
    await subscribeChunkInputs(world, 120_000);
    const now = (): Live & { mapRow: LiveMapRowJson } => { const live = readLiveRows(world); if (live.mapRow === null) throw new Error('the world has no map'); return { ...live, mapRow: live.mapRow }; };
    const live = now(), theirs = live.contentRows === null ? bootstrapContentRegistry() : buildContentRegistry([...live.contentRows]).registry;
    const seen = expectWorld(live, target, { ours: bootstrapContentRegistry(), theirs, pieces: await pieces(),
      assetRevision: worldChunkHash(new Uint8Array(await readFile(join(root, 'packages/assets/generated/atlas.packs.json')))), revision: options.revision, content: undo ? theirs.contentHash : options.content,
      before: undo ? null : existsSync(at('dry-run.json')) ? await readJson<Seen>(at('dry-run.json')) : null });
    // Two places are taken back one after the other: the undo of the later one leaves the map of the earlier one, with a higher number.
    const ours = undo && seen.host === done!.host && seen.database === done!.database && (seen.revision === done!.revision && seen.contentHash === done!.contentHash
      || seen.revision > done!.revision && existsSync(at('candidate-map.json')) && sameMap(live.mapRow.documentJson, await readFile(at('candidate-map.json'), 'utf8'), theirs));
    if (undo && !ours)
      throw new Error(`the map is no longer the one this directory published (revision ${done!.revision}); undoing would throw away revision ${seen.revision}`);
    say(`${options.database} at ${options.host}: map revision ${seen.revision} (${seen.contentHash}), content ${seen.registryHash}, chunks ${live.published.shadow!.revision}`);
    // The two offline steps read these files. `contentHead` carries the hash of the parsed registry: that is what the world compares.
    const state = { mapRow: live.mapRow, contentHead: { ...live.contentHead, contentHash: seen.registryHash, rowsHash: live.contentHead?.contentHash }, contentRows: live.contentRows };
    await mkdir(work, { recursive: true, mode: 0o700 });
    const wayBack = async (): Promise<string> => existsSync(at('way-back-map.json')) ? readFile(at('way-back-map.json'), 'utf8') : (await readJson<{ mapRow: LiveMapRowJson }>(at('live-state.json'))).mapRow.documentJson;
    await save(join(work, 'live-state.json'), state);
    // Without these the new chunks would lose the painted ground (scripts/native-island-publication.ts).
    await savePublishedChunks(world, live.published.shadow!.manifestJson, work);

    const known = new Set(live.published.heads.map(head => head.contentHash)); let changed: string[] = [];
    const wait = async (attempt: number, why: string) => { if (attempt >= options.tries) throw new Error(`gave up after ${attempt} tries: ${why}`); say(`${why}; looking again in ${WAIT_MS / 1000} s`); await sleep(WAIT_MS); };
    /** What the world would say no to, as far as anybody but the world can know (scripts/map-change-refusals.ts). */
    const refusedByWorld = async () => { await must('scripts/map-change-refusals.ts', '--before', join(work, 'live-state.json'), '--delta', join(work, 'candidate-delta.json'), '--rows', at('rows.json'), '--out', join(work, 'refusals.json')); return readJson<WorldRefusal[]>(join(work, 'refusals.json')); };
    /** Makes the map around what players own right now, then its chunks, and stages the ones the world lacks. */
    const make = async () => {
      if (undo) {
        const landmarks = activeSurvivalLandmarks(theirs, TOPSIDE_SPACE_ID), base = parseMapDocumentV3(live.mapRow.documentJson, landmarks); await sleep(50); // The world wants an answer now and then.
        const back = withoutGoneTrees(base, parseMapDocumentV3(await wayBack(), landmarks), (await readJson<{ tables: RowTables }>(at('rows.json'))).tables);
        await save(join(work, 'candidate-map.json'), back); await save(join(work, 'candidate-delta.json'), createMapDocumentDelta(base, back));
      } else {
        say((await must(maker[0]!, directory, '--rows', at('rows.json'), ...maker.slice(1), '--walkers-later')).trim());
        say((await must('scripts/resident-ways.ts', '--before', join(work, 'live-state.json'), join(work, 'candidate-map.json'))).trim()); // Bed, work, meals: a wall in the way of a resident stops the step (BUG-205).
      }
      const no = (await refusedByWorld()).filter(({ person }) => person !== true);
      if (no.length > 0) throw new Error(`the world would refuse this map: ${no.slice(0, 8).map(({ code, why }) => `${code} (${why})`).join('; ')}`);
      await must('scripts/native-island-publication.ts', work);
      const manifestJson = await readFile(join(work, 'candidate-manifest.json'), 'utf8'), manifest = JSON.parse(manifestJson) as { chunks: { contentHash: string }[] };
      say(manifestRoom(manifestJson));
      changed = [...new Set(manifest.chunks.map(head => head.contentHash))].filter(hash => !known.has(hash)); say(`${changed.length} of ${manifest.chunks.length} chunks change`);
      await save(at(undo ? 'undo-changed-chunks.json' : 'changed-chunks.json'), changed);
      if (mode === 'dry-run') return;
      for (const hash of changed) await withTimeout('stage_chunk', world.connection.reducers.stageWorldChunkBlob({ bytes: new Uint8Array(await readFile(join(work, 'verified-chunks', `${hash}.json`))) }), 120_000);
      say('the changed chunks are in the world, not in use yet');
    };
    /** Every tile a walker could stand on that becomes solid or cut off: asked once, so the last look takes a second. */
    const closing = async () => {
      const half = TILE_SIZE_FIXED / 2, tiles: object[] = [];
      for (const { minX, minY, maxX, maxY } of places) for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) tiles.push({ x: x * TILE_SIZE_FIXED + half, y: y * TILE_SIZE_FIXED + half, spaceId: 0 });
      await save(join(work, 'tiles.json'), { tables: { player_position: tiles } }); const closed = await fates(join(work, 'tiles.json')), tile = (row: RowReport) => `${row.tileX},${row.tileY}`, shut = new Set(closed.map(tile)), land = new Set(closed.filter(({ because }) => because === 'there is land now').map(tile));
      const key = (tables: RowTables) => JSON.stringify(boatsIn(tables).map(row => [row.id, row.x, row.y, row.facing].map(String)).sort());
      const { boats: harmed, deep } = await room(at('rows.json'), '--shut', join(work, 'tiles-report.json')); let known = { key: key((await readJson<{ tables: RowTables }>(at('rows.json'))).tables), boats: harmed };
      /** Asked again only when a boat has moved. */
      const boats = async (tables: RowTables): Promise<readonly HarmedBoat[]> => { if (known.key !== key(tables)) known = { key: key(tables), boats: (await room(at('rows.json'))).boats }; return known.boats; };
      return { boats, shut, land, deep: options.change === 'village' ? shut : new Set(deep) };
    };
    const { refused } = await rows(); if (refused.length > 0) say(`only the owner of the database can read these, so they are not checked: ${refused.join(', ')}`);
    await make();
    let predicted = await readJson<LiveMapRowJson>(join(work, 'predicted-map-head.json')), solid = await closing(), made = 1, looks = 0, checked = '', checks = 0;
    const again = async () => { await make(); made++; predicted = await readJson<LiveMapRowJson>(join(work, 'predicted-map-head.json')); solid = await closing(); checked = ''; };
    let listening = false; const led = new Set<string>(), lead = async ({ id, kind, from, to }: Led): Promise<boolean> => {
      const line = `the ${kind} at ${from.join()} ${mode === 'dry-run' ? 'would be' : 'is'} led to ${to.join()}`; say(line); if (mode === 'dry-run') return true;
      const clientMutationId = `lead-aside-${id}-${Date.now()}`, common = { reason: 'A new map closes the ground it stands on', clientMutationId, npcId: id, spaceId: TOPSIDE_SPACE_ID, tileX: to[0], tileY: to[1] }, previews = world.connection.db.ownAdminMutationPreviews;
      if (!listening) await withTimeout('previews', new Promise<void>((done, fail) => { world.connection.subscriptionBuilder().onApplied(() => done()).onError(context => fail(new Error(String(context.event)))).subscribe([bindings.ownAdminMutationPreviews]); }), 60_000); listening = true;
      try {
        await withTimeout('lead_aside', world.connection.reducers.adminRelocateNpc({ ...common, dryRun: true, expectedBaseVersion: '', previewFingerprint: undefined }), 30_000);
        let preview; for (let look = 0; preview === undefined && look < 40; look++) { preview = [...previews.iter()].find(row => row.clientMutationId === clientMutationId); if (preview === undefined) await sleep(250); }
        if (preview === undefined) throw new Error('no preview'); await withTimeout('lead_aside', world.connection.reducers.adminRelocateNpc({ ...common, dryRun: false, expectedBaseVersion: preview.baseVersion, previewFingerprint: preview.fingerprint }), 30_000);
        return true;
      } catch (error) { say(`it did not go: ${error instanceof Error ? error.message : String(error)}`); return false; }
    };
    for (let attempt = 1; ; attempt++) {
      let { tables } = await rows(); const key = places.map(one => thingsKey(tables, one)).join('\n\n');
      if (checked !== key) {
        if (++checks > 10) throw new Error('things on the island keep changing; try again when it is quieter'); // One check for the start, one for each time somebody put something down or took it away.
        const lost = (await fates(at('rows.json'))).filter(row => !walksAway(row) && !(undo && outOfReachAgain(row))); checked = key;
        if (lost.length > 0) { // Making the map again leaves wild trees and rocks out there. The undo has nothing to leave out.
          if (undo || made > 2) throw new NeedsDecision(`nothing was published, ${lost.length} rows of players need a decision: ${lost.slice(0, 8).map(name).join('; ')}`);
          await again();
        }
        attempt--; continue;
      }
      if (mode === 'dry-run') tables = { ...tables, world_npc: (tables.world_npc ?? []).filter(row => !led.has(String(row.id))) };
      const boats = (await solid.boats(tables)).map(boatLine), still = walkersOn({ player_position: tables.player_position ?? [], world_npc: (tables.world_npc ?? []).filter(row => !isWildAnimal(row)) }, solid.shut, solid.shut, solid.land);
      // The map from before gives a boat no more than it had; it stays where it is, and nothing of it is lost.
      if (undo && boats.length > 0) say(`with the old ground these boats are worse off: ${boats.join(', ')}`);
      // Before anything waits or is made again. A dry run only says it, and sees the rest of the map as if they had gone. The way back needs it as much:
      // an animal may graze for days where the old water or wall returns.
      if (restingInTheWay(tables, solid, led)) {
        await sleep(50); const closed = solidTiles(parseMapDocumentV3(live.mapRow.documentJson, activeSurvivalLandmarks(theirs, TOPSIDE_SPACE_ID)));
        const animals = await leadAll(barred => leadAside(tables, solid, (x, y) => !closed(x, y), barred), led, lead);
        if (animals > 0) { attempt--; continue; }
      }
      // A person on the way or a horse that grazes is gone long before a new map is made, which takes minutes and leaves a gap where they stood. Only who stays there gets one.
      if (!undo && made <= 3 && boats.length === 0 && still.length > 0 && looks < LOOKS_BEFORE_MAKING) { looks++; say(`where something solid comes stands ${still.slice(0, 5).join(', ')}; looking again in ${WAIT_MS / 1000} s`); await sleep(WAIT_MS); attempt--; continue; }
      if (!undo && made <= 3 && boats.length + still.length > 0) { looks = 0; say(`making the map again around ${[...still, ...boats].slice(0, 5).join(', ')}`); await again(); attempt--; continue; }
      const standing = [...walkersOn(tables, solid.shut, solid.deep, solid.land), ...(undo ? [] : boats)];
      if (standing.length > 0) { const why = `where something solid comes stands ${standing.slice(0, 5).join(', ')}`; if (mode === 'dry-run') { say(`would wait: ${why}`); break; } await wait(attempt, why); continue; }
      if (mode === 'dry-run') break;
      let refusal = ''; if (!undo) await save(at('publishing.json'), { ...seen, contentHash: predicted.contentHash, revision: predicted.revision, from: seen.revision });
      try {
        await withTimeout('publish', world.connection.procedures.publishLiveMapInSteps({ mapId: predicted.mapId, expectedRevision: seen.revision, documentJson: await readFile(join(work, 'candidate-delta.json'), 'utf8'),
          clientMutationId: `${mutation}-r${seen.revision}`, manifestJson: await readFile(join(work, 'candidate-manifest.json'), 'utf8'), contentHash: seen.registryHash, expectedChunkRevision: live.published.shadow!.revision }), 180_000);
      } catch (error) { refusal = refusalWords(error); }
      // A live world does not say why it refused, so look at what is there.
      await refreshLiveMapBase(world); const { mapRow } = now();
      if (mapRow.revision === predicted.revision && mapRow.contentHash === predicted.contentHash) break;
      if (mapRow.revision !== seen.revision) throw new Error(`somebody else published map revision ${mapRow.revision} in between; nothing of this one is in it`);
      // The world looks for itself (packages/world/src/map-change-check.ts). Whoever only stands in the way walks on; anything else needs a decision.
      const harmed = readMapChangeRefusal(refusal), onlyWalkers = harmed !== null && harmed.rows.length === harmed.total && harmed.rows.every(walksOn);
      // Making the map again helps only against somebody on their way; whatever else it is would still be there afterwards.
      let passing = onlyWalkers; if (refusal.includes('map_resource_')) { await rows(); const found = await refusedByWorld(); passing = onlySomebodyInTheWay(refusal, found); if (!passing) say(found.map(({ code, why }) => `${code} (${why})`).join('; ') || 'nothing here explains the refusal'); }
      if (/^[a-z][a-z0-9_]+(?::.*)?$/u.test(refusal) && !passing) throw new Error(harmed !== null ? `the world refused, ${harmed.total} things are in the way: ${harmed.rows.slice(0, 8).map(row => `${row.label} ${row.what} at ${row.tileX},${row.tileY} (${row.because})`).join('; ')}` : `the world refused: ${refusal}`);
      if (refusal.includes('destination_blocked') && made <= 3) { say(`somebody stands where a tree should go (${refusal}); making the map again`); await again(); attempt--; continue; }
      await wait(attempt, `the world refused (${refusal || 'no reason'})`);
    }
    if (mode === 'dry-run') { await save(at('dry-run.json'), seen); say(`dry run: revision ${predicted.revision} (${predicted.contentHash}) would be published. Nothing was written to the world.`); return; }
    const result: Seen & { from: number } = { ...seen, revision: predicted.revision, contentHash: predicted.contentHash, from: seen.revision };
    await save(at(undo ? 'undone.json' : 'published.json'), result);
    if (!undo) { // The way back as a file too; `--undo` makes it again from the map that is live then.
      await mkdir(at('undo'), { recursive: true, mode: 0o700 }); const landmarks = activeSurvivalLandmarks(theirs, TOPSIDE_SPACE_ID);
      await save(at('undo', 'candidate-delta.json'), createMapDocumentDelta(parseMapDocumentV3(now().mapRow.documentJson, landmarks), parseMapDocumentV3(await wayBack(), landmarks)));
    }
    say(`${undo ? 'undone' : 'published'}: map revision ${seen.revision} -> ${result.revision} (${result.contentHash}), read back`);
    const origin = options.database === PRODUCTION_DATABASE ? PRODUCTION_ORIGIN : '<client address>', tail = `--host ${options.host} --database ${options.database} --origin ${origin}`;
    const secret = `WORLD_CHUNKS_TOKEN_FILE=${options.tokenFile}${options.tokenLabel === undefined ? '' : ` WORLD_CHUNKS_TOKEN_LABEL=${options.tokenLabel}`}`;
    console.log([`These ${changed.length} files are new for the client. \`install\` takes them from the database and writes each with .br and .gz:`, ...changed.map(hash => `  world/0/${hash}.bin`),
      'Now:', `  ${secret} npm run world:chunks:publish -- install ${tail} --chunk-dir <chunk directory>`, `  ${secret} npm run world:chunks:publish -- check ${tail}`,
      ...(undo ? [] : ['The way back:', `  npx tsx scripts/willowharbour-village/publish.ts ${directory}${options.change === 'village' ? '' : ` --change ${options.change}`} --undo --host ${options.host} --database ${options.database} --token-file ${options.tokenFile}${options.tokenLabel === undefined ? '' : ` --token-label ${options.tokenLabel}`}`])].join('\n'));
  } catch (error) { throw Object.assign(error instanceof NeedsDecision ? new NeedsDecision(redact(error.message, token)) : new Error(redact(error instanceof Error ? error.message : String(error), token))); }
  finally { world.connection.disconnect(); }
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main(process.argv.slice(2)).then(() => process.exit(0), (error: unknown) => { console.error(error instanceof Error ? error.message : String(error)); process.exit(error instanceof NeedsDecision ? 2 : 1); });
