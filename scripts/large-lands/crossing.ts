import { bedrooms, rooms } from './shore-rooms.js';
/** Optional content for the disposable world. Keep the public bootstrap pack independent of the map. */
import shore from '../../packages/assets/content/south-shore.json' with { type: 'json' };
import waters from '../../packages/assets/content/seas.json' with { type: 'json' };
import law from '../../packages/assets/content/town-law.json' with { type: 'json' };
import { shorePeople } from './shore-rounds.js';
import { settlements, type Settlement } from './shore-places.js';

const north = 'space:northern_lands';
const sea = waters.find(row => row.id === 'sea:home_waters')!;
const routes = new Set(['outbound_road', 'inbound_road']);
export const joinSeas = [0, 'south', 1092, -272, -1064] as const;
export const packet = {
  id: 'northern_packet', name: 'Northern Packet', open: true, craft: 'ship', look: 'trading_ketch', price: 30, takes: 52, waits: 25, places: 8,
  ends: [{ name: 'the North Quay', at: [449, 296] }, { name: 'the South Shore', at: [658, 986] }],
  legs: [
    { space: 'space:island', line: [[454, 296], [454, 283], [446, 274], [440, 200], [430, 150], [410, 80], [398, 28]] },
    { space: north, line: [[670, 1092], [670, 1064], [657, 1010], [658, 991]] },
  ],
};
const road = sea.streams.map(stream => routes.has(stream.id) ? { ...stream, open: true } : stream);
export const seas = [
  { ...sea, streams: road, passages: [...sea.passages, packet] },
  { id: 'sea:south_shore', kind: 'sea', schemaVersion: 1, name: 'The South Shore', space: north,
    streams: road.filter(stream => routes.has(stream.id)).map(stream => ({ ...stream,
      line: stream.line.map(([x, y]) => [x! - joinSeas[3], y! - joinSeas[4]]) })),
    swells: sea.swells.map(swell => ({ ...swell, line: swell.line.map(([x, y]) => [x! - joinSeas[3], y! - joinSeas[4]]) })),
    buoys: [{ at: [653, 997], side: 'port' }, { at: [662, 997], side: 'starboard' }], passages: [] },
];

// All other routes depend on encounters, their prerequisites or a different land.
const errands = new Set([
  'left_boots', 'the_sixth_bed', 'nine_hundred_turnips', 'a_rope_for_a_fish',
  'a_swarm_on_a_hat', 'flowers_for_the_gun_ports', 'the_bench_with_two_names',
  'the_iron_basket', 'the_last_post', 'the_price_of_a_song', 'too_many_turnips', 'two_sisters_one_wheel',
]);
const quests = shore.filter(row => row.kind === 'quest' && errands.has(row.id.slice(6)));
const landing = shore.find(row => row.id === 'place:shore_quay')!.name!;
const sites = shore.filter(row => row.id.startsWith('place:shore_') && row.id !== 'place:shore_quay').map(row => {
  const point = settlements[row.id.slice('place:shore_'.length) as Settlement];
  return point ? { ...row, at: { tileX: point[0], tileY: point[1] }, radius: point[2] } : row;
});
const people = shorePeople.map(person => ({ ...person, questGiver: quests.filter(quest => quest.giver === person.id).map(q => q.id) }));
// Retain the ordinary menu. Shop, remote directions and unplaced story branches stay closed.
const dialogues = shore.filter(row => people.some(person => person.dialogue === row.id)).map(row => ({
  id: row.id, kind: row.kind, schemaVersion: row.schemaVersion, initialNodeId: row.initialNodeId, nodes: row.nodes!.filter(node => node.id === row.initialNodeId).map(node => ({
    ...node, choices: node.choices.filter(choice => choice.id === 'leave'),
  })),
}));
const keepers = ['harbour_master', 'innkeeper', 'stable_keeper'];
const stores = [
  { id: 'private_area:shore_fodder', name: 'the fodder', land: [[887,655,657]], out: 651, y: 891, watch: ['head_drover','camp_cook','young_drover'] },
  { id: 'private_area:shore_flour', name: 'the sacks', land: [[870,740,742]], out: 744, y: 870, watch: ['mill_elder','mill_younger'] },
  { id: 'private_area:shore_provisions', name: 'the provisions', land: [[987,875,877]], out: 882, y: 986, watch: ['wreck_captain','bosun'] },
  { id: 'private_area:shore_gear', name: 'the ferry gear', land: [[874,442,444]], out: 436, y: 878, watch: ['ferryman'] },
  { id: 'private_area:shore_customs', name: 'the customs shed', land: [[973, 667, 668]], out: 669 },
  { id: 'private_area:shore_inn', name: 'the inn stores', land: [[976, 646, 647], [977, 647, 647]], out: 648 },
  { id: 'private_area:shore_stable', name: 'the stable', land: [[976, 673, 674]], out: 671 },
];
export const areas = stores.map(({ id, name, land, out, y = 975, watch = keepers }) => ({
  id, name, kind: 'private_area', schemaVersion: 1, places: [{ land, landSpace: north }], open: [],
  belongs: watch.map(job => 'npc:shore_' + job), minds: 'own', answer: 'throw_out', out: { space: north, tileX: out, tileY: y },
  allow: [{ localStanding: { holder: 'shore_quay', atLeast: 'Friend' } }], block: [],
}));
const town = law[0]!;
const standing = { holder: 'shore_quay', name: landing, known: 3, friend: 6, ours: 12, daily: 6,
  recovery: 1, floorDepth: 10, quest: 3, order: 0, work: 0, help: 0, giftBronze: 500,
  friendDiscount: 0, oursDiscount: 0, people: people.map(p => p.id), quests: quests.map(q => q.id),
  orders: [], concerns: [...areas, ...bedrooms].map(a => a.id), shops: [], icon: 'item:rope',
  friendBenefit: 'The keepers let you into their stores.', greeting: `Welcome back to ${landing}.`,
  hint: `Help the keepers at ${landing} and leave their stores when asked.`, losses: { would_not_leave: 2 } };
export const crossingRows = {
  seas, spaces: rooms, 'private-areas': [...areas, ...bedrooms], 'town-law': [{ ...town, standing: [...town.standing, standing] }],
  places: sites, npcs: people, quests, dialogues,
};
