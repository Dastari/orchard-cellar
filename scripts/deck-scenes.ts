import { tables } from '@orchard/world-bindings';
import { Identity } from 'spacetimedb';
import { authorityDayProgress, bootstrapContentDefinitions, clockMinutesAtDayProgress, FIXED_UNITS_PER_PIXEL } from '../packages/sim/src/index.js';
import { freightFrame, type Freight } from '../packages/sim/src/living/freight.js';
import { cartPace } from '../packages/sim/src/carts/horse-cart.js';
import { USUAL_TRAVEL_PACE } from '../packages/sim/src/travel-pace.js';
import { MILL_BRIDGE } from './main-island/mill-bridge.js';
import { RIVER_BRIDGES, type RiverBridgeName } from './willowharbour-village/bridge-decks.js';
import { TRIAL } from './deck-trial-map.js';
import type { Screen, Stage, Traveller } from './travel-connected.js';

/**
 * Real clients on and under decks (wiki: Architecture/Decks), in the world of scripts/travel-world.sh with the map of scripts/deck-trial-map.ts.
 *
 *     deckwalk     two players at the same spot, one over and one under the bridge; a resident goes over; in and out at the ends
 *     decknight    the same places in the dark
 *     deckcart     a horse with its cart over the bridge, and through below it
 *     deckboat     a rowing boat goes through below the high and the low bridge
 *     deckarrow    an arrow from below reaches nobody above, one from the bridge does
 *     deckrope     down from the edge by the climbing rope and up again
 *     deckfoe      foes run after a player over the low bridge, and through below the high one, where they leave whoever stands above alone
 *                  (play it last: its camp stays)
 *     millbridge   the bridge of the main island: on foot and with a cart over it, a boat through below, by day and by night (TRAVEL_MAP: a map with its step)
 *     guardwall    the Night Guard of Willowharbour on their round over the gate of the castle and down again (TRAVEL_MAP: a map with its step; takes some minutes)
 *     guardrounds  both guards for one whole cycle: every house of the castle, the wall over the sea, and never both inside at once (the same map; GUARD_MINUTES, 24; more on a busy computer)
 *     freightbridge   the freight cart of Willowharbour over the bridge to the field: a boat passes below it, and it waits for somebody who stands on the bridge
 *     brickbridge, settsbridge, greenhousebridge, fieldbridge   the bridges of Willowharbour: a boat through below both ways, a resident and a cart over it at the pace of the road, by day and by night (DECK_HOURS=night: only that)
 *     castlewall   the walls of the castle in Willowharbour: up the stair, over the gate while somebody goes through below, down and up by rope where that is possible and not elsewhere, and the wall over the sea, by day and by night (TRAVEL_MAP: a map with its step)
 */
const tag = Date.now().toString(36).slice(-4), { valley, high, low, road, river } = TRIAL, way = high[0] + 1, under = road[0] + 1;
const RESIDENT = 3_999_000_001;
const say = (text: string, more: unknown = ''): void => console.log(text, more === '' ? '' : JSON.stringify(more));
const check = (good: boolean, text: string, more: unknown = ''): void => { say(`${good ? 'PASS' : 'FAIL'} ${text}`, more); if (!good) process.exitCode = 1; };
const lever = (who: Traveller, what: string, kind = '', count = 0, slot = 0): Promise<void> => who.lever(what as never, kind, count, slot);
const row = (stage: Stage, who: Traveller) => stage.owner.db.playerPosition.identity.find(Identity.fromString(who.identity))!;
const place = (stage: Stage, who: Traveller) => { const { x, y, deck } = row(stage, who); return { x: Math.round(x / 25.6) / 10, y: Math.round(y / 25.6) / 10, up: deck }; };
let watched = false;
async function watch(stage: Stage): Promise<void> {
  if (watched) return; watched = true;
  await new Promise<void>((done, fail) => stage.owner.world.connection.subscriptionBuilder().onApplied(() => done()).onError(() => fail(Error('nobody to watch'))).subscribe([tables.worldNpc.where(one => one.id.eq(BigInt(RESIDENT))), tables.worldNpc.where(one => one.kind.eq('pig')), tables.horseCart, tables.horseTeam, tables.worldClock]));
}
/** Holds a key until the player is where they should be. Whoever stands still for three seconds presses it anew, and says so: a browser window can lose its keys. */
async function goes(stage: Stage, who: Traveller, code: string, there: () => boolean, ms = 20_000): Promise<void> {
  await who.page.keyboard.down(code); let still = Date.now(), last = place(stage, who);
  try { for (const end = Date.now() + ms; !there(); await stage.sleep(20)) { const now = place(stage, who); if (now.x !== last.x || now.y !== last.y) { still = Date.now(); last = now; } else if (Date.now() - still > 3_000) { say(`${who.name} stands still and presses ${code} again`, now); still = Date.now(); await who.page.keyboard.up(code); await stage.sleep(80); await who.page.keyboard.down(code); } if (Date.now() > end) { await who.shot(`stuck-${who.name}`); throw Error(`${who.name} does not get there: ${JSON.stringify(place(stage, who))}`); } } }
  finally { await who.page.keyboard.up(code); } await stage.sleep(300);
}
/** Onto a line with short steps: whoever held the key a moment too long stands at a parapet or a pier. */
async function lines(stage: Stage, who: Traveller, [back, on]: readonly [string, string], at: () => number, line: number): Promise<void> {
  for (let step = 0; step < 40 && Math.abs(at() - line) > .3; step += 1) { await who.key(at() > line ? back : on, Math.min(300, 40 + Math.abs(at() - line) * 120)); await stage.sleep(250); }
}
const ACROSS = ['KeyA', 'KeyD'] as const, ALONG = ['KeyW', 'KeyS'] as const;
/** To a tile, or to the next free one beside it: somebody of another scene may still be asleep there. */
async function comes(who: Traveller, tileX: number, tileY: number, beside: readonly (readonly [number, number])[] = [[0, 0], [-1, 0], [0, 1], [1, 0], [0, -1], [-1, 1], [-2, 0], [-2, 1]]): Promise<void> {
  for (const [index, [dx, dy]] of beside.entries()) try { await who.to(tileX + dx, tileY + dy); break; } catch (error) { if (index === beside.length - 1 || !String(error).includes('blocked')) throw error; }
  await who.settled();
}
/** Sets the clock of the world, which the lamps follow. */
async function hour(stage: Stage, wanted: number): Promise<void> {
  const now = stage.owner.db.worldClock.id.find(0)!.authorityTick; let calendarTick = now;
  while (Math.abs(clockMinutesAtDayProgress(authorityDayProgress(calendarTick)) - wanted * 60) > 6) calendarTick += 20n;
  await stage.owner.world.connection.reducers.setWorldTime({ calendarTick }); await stage.sleep(800);
}
/** Out of the way of the scenes after this one. */
async function leaves(stage: Stage, ...all: readonly Traveller[]): Promise<void> { for (const [index, who] of all.entries()) await comes(who, TRIAL.left + 3 + stage.travellers.length + index, TRIAL.bottom - 3); }
const x = (stage: Stage, who: Traveller): number => place(stage, who).x, y = (stage: Stage, who: Traveller): number => place(stage, who).y;
/** From the hill in the west onto the bridge, on one's own feet, as far as the road below. */
async function ontoBridge(stage: Stage, who: Traveller, to = under + .5): Promise<void> { await comes(who, valley[0] - 3, way); await goes(stage, who, 'KeyD', () => x(stage, who) >= to); }
async function pair(stage: Stage, first = 'Ada', second = 'Bob', screen: Screen = 'desktop'): Promise<readonly [Traveller, Traveller]> { await watch(stage); const one = await stage.join(`${first}${tag}`, screen), other = await stage.join(`${second}${tag}`, screen); for (const who of [one, other]) await who.light(12); return [one, other]; }

/** How far moves with an empty horse cart are from whole steps at its pace on the road, and off it: near 0 for the right one. One move of the world is some
 * steps of a client, more of them on a busy computer, so the clock says nothing about the pace. */
function strides(moves: readonly { from: number; to: number }[]): { count: number; road: number; off: number } {
  const from = (onRoad: boolean): number => { const step = cartPace('horse', [{ level: 0, worn: false }], onRoad, USUAL_TRAVEL_PACE) * FIXED_UNITS_PER_PIXEL / 1000, parts = moves.map(move => (move.to - move.from) / step).map(part => Math.abs(part - Math.round(part))).sort((a, b) => a - b); return Math.round((parts[parts.length >> 1] ?? 1) * 1000) / 1000; };
  return { count: moves.length, road: from(true), off: from(false) };
}
/** A bridge of Willowharbour with the river below it. */
async function riverBridge(stage: Stage, which: RiverBridgeName): Promise<void> {
  const { at: [middle, north], banks: [[west], [east]], river: [[boatX, above], [, below]] } = RIVER_BRIDGES[which], way = north + 1.3, /** Somewhere off the road; whoever finds no room stays. */ aside = (who: Traveller) => comes(who, west - 8, north - 5).catch(() => undefined), walker = () => stage.owner.db.worldNpc.id.find(BigInt(RESIDENT))!;
  for (const [when, at] of ([['day', 12], ['night', 23]] as const).filter(([name]) => (process.env['DECK_HOURS'] ?? name) === name)) {
    await watch(stage); await hour(stage, at); const [zoe, max] = await pair(stage, `Zoe${when[0]}`, `Max${when[0]}`), ron = await stage.join(`Ron${when[0]}${tag}`); for (const who of [zoe, max, ron]) await who.light(at);
    await comes(zoe, west - 2, north + 1); await comes(max, boatX - 3, above); await lever(max, 'afloat', '', boatX, above); await stage.sleep(900); await max.shot(`${which}-${when}-boat-before`);
    await lines(stage, zoe, ALONG, () => y(stage, zoe), way); await goes(stage, zoe, 'KeyD', () => x(stage, zoe) >= middle - .5); check(place(stage, zoe).up, `${when}: on the bridge one is up`, place(stage, zoe));
    await goes(stage, max, 'KeyS', () => y(stage, max) >= way - .4); await stage.sleep(500); await Promise.all([max.shot(`${which}-${when}-boat-under`), zoe.shot(`${which}-${when}-over`)]); check(!place(stage, max).up && place(stage, zoe).up, `${when}: a boat below and somebody above`, { boat: place(stage, max), over: place(stage, zoe) });
    await goes(stage, max, 'KeyS', () => y(stage, max) >= below - 1); await stage.sleep(400); await max.shot(`${which}-${when}-boat-through`); check(y(stage, max) >= below - 1, `${when}: the boat is through`, place(stage, max));
    await goes(stage, max, 'KeyW', () => y(stage, max) <= above + 1); check(y(stage, max) <= above + 1, `${when}: and back again`, place(stage, max));
    // Somebody of the village over it, while the one in the boat looks on.
    await lever(zoe, 'body', 'willow_resident_farmer', RESIDENT); await goes(stage, zoe, 'KeyA', () => x(stage, zoe) <= west - 1); const seen: { x: number; up: boolean }[] = [];
    for (let step = 0; step < 60; step += 1) { await lever(zoe, 'walk', `${east + 2},${north + 1},0`, RESIDENT, 2); const one = walker(); seen.push({ x: Math.round(one.x / 256), up: one.deck }); }
    check(seen.some(({ up }) => up) && seen.at(-1)!.x > east && !seen.at(-1)!.up, `${when}: a resident goes over it and off it`, seen.at(-1));
    // The road goes on over the bridge: a cart is as fast there as on a road. The cart of the day stays in the east, so the one of the night stops before it.
    await aside(zoe); await comes(ron, west - 2, north + 1); await lines(stage, ron, ALONG, () => y(stage, ron), way); await ron.key('KeyD', 120); await lever(ron, 'ride', 'horse', 1); await stage.sleep(1200); const moves: { from: number; to: number }[] = [];
    const moved = (_: unknown, was: { identity: Identity; x: number }, now: { x: number }): void => { if (was.identity.toHexString() === ron.identity && now.x > was.x) moves.push({ from: was.x, to: now.x }); }; stage.owner.db.playerPosition.onUpdate(moved);
    try { await goes(stage, ron, 'KeyD', () => x(stage, ron) >= middle + .5); await ron.shot(`${which}-${when}-cart`); await goes(stage, ron, 'KeyD', () => x(stage, ron) >= east + (when === 'day' ? 6 : 1.2)); } finally { stage.owner.db.playerPosition.removeOnUpdate(moved); }
    check(!place(stage, ron).up, `${when}: horse and cart go over it`, place(stage, ron)); const deck = strides(moves.filter(one => one.from > (middle - 2.5) * 256 && one.to < (middle + 2.5) * 256)); check(deck.count > 3 && deck.road < deck.off / 2, `${when}: at the pace of the road`, deck);
    for (const who of [max, ron]) await aside(who);
  }
}

export const DECK_SCENES: Readonly<Record<string, (stage: Stage) => Promise<void>>> = {
  async deckwalk(stage) {
    const [ada, bob] = await pair(stage); await comes(bob, under, high[1] + 5); await ontoBridge(stage, ada);
    check(place(stage, ada).up, 'who walks onto the bridge is up on it', place(stage, ada)); await stage.sleep(600); await bob.shot('day-over'); await ada.shot('day-over-close');
    await goes(stage, bob, 'KeyW', () => y(stage, bob) <= way + .6); const [a, b] = [place(stage, ada), place(stage, bob)];
    check(a.up && !b.up && Math.hypot(a.x - b.x, a.y - b.y) < 1.2, 'two people at the same spot, one over and one under', { a, b }); await stage.sleep(900); await Promise.all([ada.shot('day-both-from-above'), bob.shot('day-both-from-below')]);
    await goes(stage, bob, 'KeyW', () => y(stage, bob) <= high[0] - 3); await stage.sleep(500); await bob.shot('day-north-of-it');
    // Nobody steps over the parapet.
    await ada.key('KeyW', 1500); await stage.sleep(300); check(place(stage, ada).up && y(stage, ada) >= high[0], 'nobody steps over the parapet', place(stage, ada));
    await lever(ada, 'body', 'willow_resident_farmer', RESIDENT); await goes(stage, ada, 'KeyA', () => x(stage, ada) <= valley[0] + 1); await lever(ada, 'walk', `${valley[1] + 3},${way},0`, RESIDENT, 2);
    const seen: { x: number; up: boolean }[] = []; const walker = () => stage.owner.db.worldNpc.id.find(BigInt(RESIDENT))!;
    for (let step = 0; step < 60; step += 1) { await lever(ada, 'walk', `${valley[1] + 3},${way},0`, RESIDENT, 2); const at = walker(); seen.push({ x: Math.round(at.x / 256), up: at.deck }); if (step === 14) await bob.shot('day-resident'); }
    say('the resident', seen.filter((_, index) => index % 10 === 0)); check(seen[0]!.up && seen.at(-1)!.x > valley[1] && !seen.at(-1)!.up, 'a resident goes over the bridge and off it', seen.at(-1));
    await goes(stage, ada, 'KeyA', () => x(stage, ada) <= valley[0] - 2); check(!place(stage, ada).up, 'the mark is gone on the hill', place(stage, ada)); await leaves(stage, ada, bob);
  },
  async decknight(stage) {
    const [ada, bob] = await pair(stage, 'Cleo', 'Dan'); await hour(stage, 22.5); await comes(bob, under, high[1] + 6); await ontoBridge(stage, ada); for (const who of [ada, bob]) await who.light(22.5);
    await stage.sleep(1200); await bob.shot('night-over'); await goes(stage, bob, 'KeyW', () => y(stage, bob) <= way + .6); await stage.sleep(900); await Promise.all([ada.shot('night-both-from-above'), bob.shot('night-both-from-below')]);
    await goes(stage, ada, 'KeyD', () => x(stage, ada) >= river[1] - 1.5); await comes(bob, river[0] - 1, high[1] + 6); await lever(bob, 'afloat', '', river[1] - 1, high[1] + 6); await stage.sleep(1000); await goes(stage, bob, 'KeyW', () => y(stage, bob) <= high[1] + 2.5); await stage.sleep(600); await bob.shot('night-boat-before');
    await goes(stage, bob, 'KeyW', () => y(stage, bob) <= way + .6); await stage.sleep(600); await bob.shot('night-boat-under');
    for (const who of [ada, bob]) await who.light(18.6); await stage.sleep(900); await bob.shot('dusk-boat-under'); await hour(stage, 12); await leaves(stage, ada, bob);
  },
  async deckcart(stage) {
    const [eva, sam] = await pair(stage, 'Eva', 'Sam'); await comes(sam, under, high[1] + 6); await comes(eva, valley[0] - 5, way); await eva.key('KeyD', 120); await lever(eva, 'ride', 'horse', 1); await stage.sleep(1200); await eva.shot('cart-before');
    const cart = () => [...stage.owner.db.horseCart.iter()].filter(one => [...stage.owner.db.horseTeam.iter()].some(team => team.lead === one.lead)).sort((a, b) => Math.abs(a.x - row(stage, eva).x) - Math.abs(b.x - row(stage, eva).x))[0]!;
    await goes(stage, eva, 'KeyD', () => x(stage, eva) >= river[0] + 1); check(place(stage, eva).up && cart().deck, 'horse and cart are up on the bridge', { ...place(stage, eva), cart: cart().deck }); await stage.sleep(400); await Promise.all([sam.shot('day-cart-over'), eva.shot('day-cart-over-close')]);
    await goes(stage, eva, 'KeyD', () => x(stage, eva) >= valley[1] + 5); check(!place(stage, eva).up && !cart().deck, 'both are off it on the other hill', { ...place(stage, eva), cart: cart().deck });
    const [kim, tom] = await pair(stage, 'Kim', 'Tom'); await comes(tom, under, high[1] + 6); await comes(kim, under, high[1] + 9); await kim.key('KeyD', 60); await lines(stage, kim, ACROSS, () => x(stage, kim), under + .5); await lever(kim, 'ride', 'horse', 1); await stage.sleep(900);
    await goes(stage, kim, 'KeyW', () => y(stage, kim) <= way + .5); check(!place(stage, kim).up, 'horse and cart go through below', place(stage, kim)); await stage.sleep(400); await Promise.all([tom.shot('day-cart-under'), kim.shot('day-cart-under-close')]);
    await goes(stage, kim, 'KeyW', () => y(stage, kim) <= high[0] - 6); await stage.sleep(400); await kim.shot('day-cart-through'); await leaves(stage, sam, tom);
  },
  async deckboat(stage) {
    const [ida, leo] = await pair(stage, 'Ida', 'Leo'); await ontoBridge(stage, leo, river[1] - 1); await comes(ida, river[0] - 1, high[1] + 6); await lever(ida, 'afloat', '', river[1] - 1, high[1] + 6); await stage.sleep(1200); await ida.shot('boat-before');
    await goes(stage, ida, 'KeyW', () => y(stage, ida) <= way + .6); check(!place(stage, ida).up && place(stage, leo).up, 'the boat is below, the other one above', { boat: place(stage, ida), over: place(stage, leo) }); await stage.sleep(600); await Promise.all([ida.shot('day-boat-under'), leo.shot('day-boat-from-above')]);
    await goes(stage, ida, 'KeyS', () => y(stage, ida) >= low[0] - 2); await comes(leo, river[0] - 2, low[0] + 1); await goes(stage, leo, 'KeyD', () => x(stage, leo) >= river[1] - .5); await stage.sleep(400); await ida.shot('day-boat-low-before');
    await goes(stage, ida, 'KeyS', () => y(stage, ida) >= low[0] + 1.4); await stage.sleep(500); await Promise.all([ida.shot('day-boat-low-under'), leo.shot('day-boat-low-from-above')]); check(!place(stage, ida).up, 'and through below the low bridge', { boat: place(stage, ida), over: place(stage, leo) });
    await goes(stage, ida, 'KeyS', () => y(stage, ida) >= low[1] + 3); await stage.sleep(500); await ida.shot('day-boat-low-through'); await leaves(stage, leo);
  },
  async deckarrow(stage) {
    const [mia, ned] = await pair(stage, 'Mia', 'Ned'); await comes(ned, under, high[1] + 5); await ontoBridge(stage, mia, under - 2);
    for (const who of [mia, ned]) { await lever(who, 'hotbar', 'bow', 1, 0); await lever(who, 'bag', 'arrow', 60, 3); await who.key('Digit1'); }
    // The pig is set down anew before every shot, on the bridge right over the road: an animal does not wait for arrows.
    const pigs = () => [...stage.owner.db.worldNpc.iter()].filter(one => one.kind === 'pig' && Math.abs(one.x / 256 - under - .5) < 2 && Math.abs(one.y / 256 - way) < 2), health = () => pigs().reduce((sum, one) => sum + one.health, 0);
    // An arrow comes down where the pointer is, so it is aimed at the body, as if both stood on the same level.
    const shoot = async (who: Traveller): Promise<{ before: number; after: number; there: number }> => {
      let before = 0, after = 0, there = 0;
      for (let shot = 0; shot < 4; shot += 1) {
        const dx = under + .5 - x(stage, who), dy = y(stage, mia) - y(stage, who) - .9, { width, height } = who.page.viewportSize(), zoom: number = await who.page.evaluate('window.__orchardOverworld.diagnostics().worldZoom ?? 2');
        await who.page.mouse.move(width / 2 + dx * 16 * zoom, height / 2 + dy * 16 * zoom, { steps: 3 }); await who.page.mouse.down(); await stage.sleep(700); await lever(mia, 'lure', 'pig', Math.round(under + .5 - x(stage, mia))); await stage.sleep(200);
        if (pigs().some(one => one.deck)) there += 1; before += health(); await who.page.mouse.up(); await stage.sleep(350); if (shot === 0) await who.shot(`arrow-${who.name.slice(0, 3)}`); await stage.sleep(350); after += health();
      }
      return { before, after, there };
    };
    const below = await shoot(ned); check(below.there === 4 && below.after === below.before, 'arrows from below reach nobody on the bridge', below);
    const along = await shoot(mia); check(along.there > 0 && along.after < along.before, 'an arrow along the bridge does', along); await leaves(stage, mia, ned);
  },
  async deckrope(stage) {
    const [ora] = await pair(stage, 'Ora', 'Pia'); await ontoBridge(stage, ora); await lever(ora, 'hotbar', 'climbing_rope', 1, 0); await ora.key('Digit1'); await ora.key('KeyS', 500); await stage.sleep(500); await ora.shot('rope-at-the-edge');
    await ora.key('KeyS', 900); await stage.sleep(400); check(place(stage, ora).up, 'nobody goes over the edge without a rope', place(stage, ora));
    await ora.key('KeyF'); await stage.sleep(900); await ora.shot('rope-hangs'); await goes(stage, ora, 'KeyS', () => !place(stage, ora).up); await stage.sleep(2000); await ora.shot('rope-below'); check(!place(stage, ora).up && y(stage, ora) > high[1] + 1.5, 'down by the rope', place(stage, ora));
    // On a busy computer the climb down may still be going on.
    for (let press = 0; press < 6 && !place(stage, ora).up; press += 1) { await ora.key('KeyE'); await stage.sleep(500); await ora.shot('rope-climbing'); await stage.sleep(1500); }
    await stage.sleep(1000); await ora.shot('rope-up-again'); check(place(stage, ora).up, 'and up again on the same rope', place(stage, ora));
    // Over the river there is no ground to land on, and the prompt says so.
    await lever(ora, 'hotbar', 'climbing_rope', 1, 0); await ora.key('Digit1'); await goes(stage, ora, 'KeyD', () => x(stage, ora) >= river[0] + 2.5); await ora.key('KeyS', 500); await stage.sleep(500); await ora.shot('rope-over-water');
    await ora.key('KeyF'); await stage.sleep(700); await ora.key('KeyS', 900); await stage.sleep(1500); check(place(stage, ora).up, 'no rope over the water', place(stage, ora)); await leaves(stage, ora);
  },
  async deckfoe(stage) {
    const [una, vic] = await pair(stage, 'Una', 'Vic'), { connection } = stage.owner.world, wait = (queries: readonly string[]) => new Promise<void>((done, fail) => { connection.subscriptionBuilder().onApplied(() => done()).onError(() => fail(Error('nobody to watch'))).subscribe([...queries]); });
    await wait(['SELECT * FROM content_head', 'SELECT * FROM world_npc', 'SELECT * FROM outdoor_enemy_profile', 'SELECT * FROM enemy_attack']);
    // A camp of its own west of the river, which has both bridges in its square. It comes while nobody is near.
    const ID = 'encounter:deck_trial', middle = [under - 2, high[1] + 9] as const, camp = bootstrapContentDefinitions().find(one => one.id === 'encounter:road_camp') as unknown as Record<string, unknown>, bare = Object.fromEntries(Object.entries(camp).filter(([key]) => !['ground', 'things'].includes(key)));
    const foes = () => [...stage.owner.db.outdoorEnemyProfile.iter()].filter(one => one.encounterId === 'deck-trial').flatMap(one => { const npc = stage.owner.db.worldNpc.id.find(one.npcId); return npc === null || npc === undefined || npc.health <= 0 ? [] : [npc]; });
    if (foes().length < 2) {
      const head = [...stage.owner.db.contentHead.iter()].find(one => one.packId === 'live')!, members = [['road_swordhand', -1, 2], ['ember_cowling', 1, 3]] as const;
      const row = { ...bare, id: ID, runtimeId: 'deck-trial', runtimeIndex: 70, tileX: middle[0], tileY: middle[1], radiusTiles: 14, elevation: 0, roles: [], levels: [5, 5], members: members.map(([foe, dx, dy]) => ({ enemy: `enemy:${foe}`, tileX: middle[0] + dx, tileY: middle[1] + dy })) };
      await connection.reducers.publishContentChangeSet({ packId: 'live', expectedRevision: head.revision, clientMutationId: `deck-${tag}`, upserts: JSON.stringify([{ id: ID, kind: 'encounter', json: JSON.stringify(row) }]), deletes: '[]', note: 'Foes at the trial decks' });
      for (const end = Date.now() + 30_000; foes().length < 2; await stage.sleep(500)) if (Date.now() > end) throw Error(`no foes: ${foes().length}`);
    }
    const heal = setInterval(() => { for (const who of [una, vic]) void lever(who, 'heal').catch(() => undefined); }, 1500);
    /** Where the foes were while something went on, and whom they struck at. */
    const watching = async (work: () => Promise<void>): Promise<{ seen: { x: number; y: number; up: boolean }[]; aims: Set<string> }> => {
      const seen: { x: number; y: number; up: boolean }[] = [], aims = new Set<string>(); let on = true;
      const looks = (async () => { while (on) { for (const one of foes()) seen.push({ x: one.x / 256, y: one.y / 256, up: one.deck }); for (const one of stage.owner.db.enemyAttack.iter()) aims.add(one.targetIdentity.toHexString()); await stage.sleep(40); } })();
      try { await work(); } finally { on = false; await looks; } return { seen, aims };
    };
    try {
      await comes(una, middle[0], middle[1] + 7); await una.key('KeyW', 700); for (const end = Date.now() + 20_000; stage.owner.db.enemyAttack.count() === 0n; await stage.sleep(100)) if (Date.now() > end) { await una.shot('stuck-foes'); throw Error(`the foes see nobody: ${JSON.stringify([place(stage, una), ...foes().map(one => [one.x / 256, one.y / 256, one.wanderDirection, one.facing, one.health])])}`); }
      await stage.sleep(300); await una.shot('foe-awake');
      // Foes see seven tiles ahead of them and walk slower than people, so whoever wants to be followed waits for them.
      const near = async (tiles = 2.6): Promise<void> => { for (const end = Date.now() + 12_000; Date.now() < end && !foes().some(one => Math.hypot(one.x / 256 - row(stage, una).x / 256, one.y / 256 - row(stage, una).y / 256) < tiles);) await stage.sleep(60); };
      const leads = async (code: string, stops: readonly number[], at: () => number): Promise<void> => { for (const stop of stops) { const down = code === 'KeyS' || code === 'KeyD'; await goes(stage, una, code, () => down ? at() >= stop : at() <= stop); await near(); } };
      const along = low[0] + 1, over = await watching(async () => {
        await leads('KeyS', [middle[1] + 5, along - 1, along + .3], () => y(stage, una)); await lines(stage, una, ALONG, () => y(stage, una), along + .5); await leads('KeyD', [river[0], river[0] + 2.5, river[0] + 5], () => x(stage, una)); await una.shot('foe-over-low'); await leads('KeyD', [river[1] + 2.5, river[1] + 4.5], () => x(stage, una)); await stage.sleep(1500); await una.shot('foe-over-low-there');
      });
      const wet = over.seen.filter(one => one.x > river[0] + .3 && one.x < river[1] + .7), dry = over.seen.filter(one => one.x < river[0] - 1.5 || one.x > river[1] + 2.5);
      check(wet.length > 0 && wet.every(one => one.up && one.y >= low[0] && one.y <= low[1] + 1.2) && over.seen.some(one => one.x > river[1] + 1.2), 'foes come over the low bridge, and only there', { steps: wet.length, last: over.seen.at(-1) }); check(dry.every(one => !one.up), 'on the ground they are not up', dry.length);
      // Back over it and north, through below the high bridge, on which Vic stands.
      await ontoBridge(stage, vic); const below = await watching(async () => {
        await leads('KeyA', [river[1], river[0] + 3, river[0] - 1, under + .5], () => x(stage, una)); await lines(stage, una, ACROSS, () => x(stage, una), under + .5); await leads('KeyW', [along - 4, along - 8, along - 12, high[1] + 2, way + .6], () => y(stage, una)); await stage.sleep(300); await Promise.all([una.shot('foe-under-high'), vic.shot('foe-under-high-from-above')]);
        await leads('KeyW', [high[0] - 1.5, high[0] - 3], () => y(stage, una)); await stage.sleep(1500); await vic.shot('foe-north-of-high');
      });
      const right = below.seen.filter(one => one.y >= high[0] && one.y < high[1] + 1 && one.x > valley[0] + 1 && one.x < valley[1]);
      check(right.length > 0 && right.every(one => !one.up), 'foes run through below the high bridge', { steps: right.length }); check(below.aims.has(una.identity), 'they strike at the one below'); check(!below.aims.has(vic.identity) && place(stage, vic).up, 'nobody strikes at the one above', place(stage, vic));
    } finally { clearInterval(heal); }
    await leaves(stage, vic, una);
  },
  async freightbridge(stage) {
    const { at: [middle, north], river: [[boatX, above], [, below]] } = RIVER_BRIDGES.field; await watch(stage); await hour(stage, 12); const [amy, tom] = await pair(stage, 'Amy', 'Tom');
    await new Promise<void>((done, fail) => stage.owner.world.connection.subscriptionBuilder().onApplied(() => done()).onError(() => fail(Error('nobody to watch'))).subscribe([tables.willowCart]));
    const cart = () => { const vehicle = JSON.parse(stage.owner.db.willowCart.id.find(0)!.motion) as Freight, { cart: [left], horse: [x] } = freightFrame(vehicle); return { stage: vehicle.stage, waits: vehicle.state.obstruction, cart: Math.round(left / 1.6) / 10, horse: Math.round(x / 1.6) / 10 }; };
    const until = async (there: () => boolean, ms: number): Promise<boolean> => { for (const end = Date.now() + ms; Date.now() < end; await stage.sleep(50)) if (there()) return true; return false; };
    if (cart().stage === 'idle') { await comes(amy, 111, 445); await lever(amy, 'bag', 'apple', 2, 8); await stage.sleep(400); await amy.key('KeyE'); }
    check(await until(() => cart().stage !== 'idle', 8_000), 'the cart sets out', cart());
    // One stands on the bridge before it comes, the other waits in a boat above it.
    await comes(amy, middle + 1, north + 1); await comes(tom, boatX - 4, above); await lever(tom, 'afloat', '', boatX, above); await stage.sleep(600);
    check(await until(() => cart().waits === 'traffic' && cart().horse > 122, 90_000), 'it waits before whoever stands on the bridge', { ...cart(), amy: place(stage, amy) }); await amy.shot('freight-waits');
    await comes(amy, middle + 8, north + 3); check(await until(() => cart().waits === null && cart().horse > middle, 20_000), 'and goes on when they are gone', cart());
    let stopped = 0; const count = setInterval(() => { if (cart().waits !== null) stopped += 1; }, 40);
    try { await goes(stage, tom, 'KeyS', () => y(stage, tom) >= north + .6); const both = { ...cart(), boat: place(stage, tom) }; await tom.shot('freight-over-boat'); check(both.cart < middle + 5 && !both.boat.up, 'a boat is below it', both); await goes(stage, tom, 'KeyS', () => y(stage, tom) >= below - 1); } finally { clearInterval(count); }
    check(y(stage, tom) >= below - 1, 'the boat is through', place(stage, tom)); check(stopped === 0, 'the cart did not wait for the boat', stopped); await tom.shot('freight-boat-through');
    check(await until(() => cart().cart > middle + 6, 40_000), 'the cart is over the bridge', cart());
  },
  async millbridge(stage) {
    const { from, to } = MILL_BRIDGE, line = from.tileY + 1, out = (who: Traveller) => goes(stage, who, 'KeyD', () => x(stage, who) >= to.tileX + 2), mid = (from.tileX + to.tileX + 1) / 2;
    for (const [when, at] of [['day', 12], ['night', 23]] as const) {
      await watch(stage); await hour(stage, at); const [ivy, joe] = await pair(stage, `Ivy${when[0]}`, `Joe${when[0]}`), pia = await stage.join(`Pia${when[0]}${tag}`); for (const who of [ivy, joe, pia]) await who.light(at);
      await comes(ivy, from.tileX - 4, line); await comes(joe, from.tileX + 1, line + 7); await lever(joe, 'afloat', '', from.tileX + 2, line + 7); await stage.sleep(900);
      await lines(stage, ivy, ALONG, () => y(stage, ivy), line + .3); await goes(stage, ivy, 'KeyD', () => x(stage, ivy) >= mid); await stage.sleep(400); await ivy.shot(`mill-${when}-over`); check(place(stage, ivy).up, `${when}: on the bridge one is up`, place(stage, ivy));
      await goes(stage, joe, 'KeyW', () => y(stage, joe) <= line + 3.4); await stage.sleep(400); await joe.shot(`mill-${when}-boat-before`);
      await goes(stage, joe, 'KeyW', () => y(stage, joe) <= line + .4); await stage.sleep(500); await joe.shot(`mill-${when}-boat-under`); check(!place(stage, joe).up && place(stage, ivy).up, `${when}: a boat below and somebody above`, { boat: place(stage, joe), over: place(stage, ivy) });
      await goes(stage, joe, 'KeyW', () => y(stage, joe) <= line - 4); await stage.sleep(400); await joe.shot(`mill-${when}-boat-through`);
      await out(ivy); check(!place(stage, ivy).up, `${when}: in the east one is on the ground again`, place(stage, ivy)); await ivy.shot(`mill-${when}-east`);
      await comes(pia, from.tileX - 5, line); await pia.key('KeyD', 120); await lever(pia, 'ride', 'horse', 1); await stage.sleep(1200); await goes(stage, pia, 'KeyD', () => x(stage, pia) >= mid + 1.5); await stage.sleep(400); await pia.shot(`mill-${when}-cart`);
      // The cart of the day stands farther on.
      await goes(stage, pia, 'KeyD', () => x(stage, pia) >= to.tileX + (when === 'day' ? 5 : 2.3)); check(!place(stage, pia).up, `${when}: horse and cart go over it`, place(stage, pia));
      for (const [index, who] of [ivy, joe, pia].entries()) await comes(who, from.tileX - 10 + index, line + 4);
    }
  },
  async castlewall(stage) {
    for (const [when, at] of ([['day', 12], ['night', 23]] as const).filter(([name]) => (process.env['DECK_HOURS'] ?? name) === name)) {
      await watch(stage); await hour(stage, at); const [una, vic] = await pair(stage, `Una${when[0]}`, `Vic${when[0]}`); for (const who of [una, vic]) await who.light(at);
      await comes(una, 158, 360); await una.shot(`castle-${when}-stair-foot`); await goes(stage, una, 'KeyW', () => y(stage, una) <= 356.4); await una.shot(`castle-${when}-on-the-stair`);
      await goes(stage, una, 'KeyW', () => y(stage, una) <= 354.6); check(place(stage, una).up, `${when}: the stair leads onto the wall`, place(stage, una));
      await goes(stage, una, 'KeyA', () => x(stage, una) <= 157.2); await goes(stage, una, 'KeyS', () => y(stage, una) >= 358.3); await goes(stage, una, 'KeyA', () => x(stage, una) <= 148.2);
      await comes(vic, 147, 363); await lines(stage, vic, ACROSS, () => x(stage, vic), 148); await goes(stage, vic, 'KeyW', () => y(stage, vic) <= 359.6); await stage.sleep(500); await Promise.all([una.shot(`castle-${when}-over-the-gate`), vic.shot(`castle-${when}-under-the-gate`)]);
      check(place(stage, una).up && !place(stage, vic).up, `${when}: one over the gate, one below it`, { over: place(stage, una), below: place(stage, vic) }); await goes(stage, vic, 'KeyW', () => y(stage, vic) <= 356.5); check(!place(stage, vic).up, `${when}: and out into the court`, place(stage, vic));
      // Two tiles of battlement hold no rope; the stretch beside the gate is one tile deep.
      await lever(una, 'hotbar', 'climbing_rope', 1, 0); await una.key('Digit1'); await una.key('KeyS', 500); await una.key('KeyF'); await stage.sleep(700); await una.key('KeyS', 900); await stage.sleep(1500); check(place(stage, una).up, `${when}: no rope over the gate`, place(stage, una));
      await goes(stage, una, 'KeyD', () => x(stage, una) >= 155.3); await una.key('KeyS', 500); await una.key('KeyF'); await stage.sleep(900); await una.shot(`castle-${when}-rope`); await goes(stage, una, 'KeyS', () => !place(stage, una).up); await stage.sleep(2000); await una.shot(`castle-${when}-rope-below`);
      check(!place(stage, una).up && y(stage, una) > 360, `${when}: down by the rope beside the gate`, place(stage, una));
      await comes(vic, 154, 342); await goes(stage, vic, 'KeyW', () => y(stage, vic) <= 337.2); await goes(stage, vic, 'KeyA', () => x(stage, vic) <= 145.5); await stage.sleep(400); await vic.shot(`castle-${when}-sea-wall`); check(place(stage, vic).up, `${when}: along the wall over the sea`, place(stage, vic));
      for (const [index, who] of [una, vic].entries()) await comes(who, 138 + index, 350);
    }
  },
  async guardwall(stage) {
    // After dark, so that their lantern is seen as well.
    await watch(stage); await hour(stage, 19); const seen: string[] = [], [una] = await pair(stage, 'Ugo', 'Vera'); await una.light(19); await comes(una, 147, 363);
    await new Promise<void>((done, fail) => stage.owner.world.connection.subscriptionBuilder().onApplied(() => done()).onError(() => fail(Error('nobody to watch'))).subscribe([tables.worldNpc.where(one => one.kind.eq('town_guard_west'))]));
    const now = () => { const one = [...stage.owner.db.worldNpc.iter()].find(({ kind }) => kind === 'town_guard_west')!; return { x: Math.floor(one.x / 256), y: Math.floor(one.y / 256), up: one.deck }; }; let last = '', wall = '', shown = false;
    // Their whole round takes a little over five minutes.
    for (const end = Date.now() + 480_000; Date.now() < end; await stage.sleep(200)) {
      const { x, y, up } = now(), at = `${x},${y}${up ? ' up' : ''}`; if (at === last) continue; last = at; if (seen.length === 0 || seen.length % 40 === 0) say('the Night Guard', at); seen.push(at);
      const above = up && y < 360 && y > 350; if (above) wall ||= at; if (above && y === 358 && x <= 149 && !shown) { shown = true; await una.shot('castle-guard-over-the-gate'); }
      if (wall !== '' && !up && y > 361) break;
    }
    check(wall !== '', 'the guard goes up onto the wall', wall); check(seen.includes('142,358 up'), 'and to its end'); check(seen.some((at, index) => index > seen.indexOf('142,358 up') && at.startsWith('158,359') && !at.endsWith('up')), 'and down again by the stair', seen.at(-1));
  },
  async guardrounds(stage) {
    // One cycle of both guards takes twenty minutes. They are on duty together from 18 to 24, so the clock goes back before midnight.
    // GUARD_HOUR=8 watches the Night Guard alone by day instead: then nobody leaves a visit out.
    const from = Number(process.env['GUARD_HOUR'] ?? 18.5), held = from >= 18; await watch(stage); await hour(stage, from); const [una] = await pair(stage, 'Uma', 'Vito'); await una.light(19); await comes(una, 150, 342);
    await new Promise<void>((done, fail) => stage.owner.world.connection.subscriptionBuilder().onApplied(() => done()).onError(() => fail(Error('nobody to watch'))).subscribe(['town_guard_west', 'town_guard_east'].map(kind => tables.worldNpc.where(one => one.kind.eq(kind)))));
    const CASTLE: Readonly<Record<number, string>> = { 65473: 'guard beds', 65474: 'guest rooms', 65475: 'upper floor', 65476: 'right wing', 65477: 'gatehouse', 65478: 'left wing', 65479: 'back rooms', 65480: 'hall' };
    const start = Date.now(), rooms = new Map<string, string[]>(), last = new Map<string, string>(), wall = new Set<number>(); let both = 0, one = 0, before = start, turned = start, shown = false;
    for (const minutes = Number(process.env['GUARD_MINUTES'] ?? 24); Date.now() < start + minutes * 60_000; await stage.sleep(200)) {
      if (held && Date.now() - turned > 8 * 60_000) { turned = Date.now(); await hour(stage, from); }
      const now = Date.now(), at = `${Math.floor((now - start) / 60_000)}:${String(Math.floor((now - start) / 1000) % 60).padStart(2, '0')}`, guards = [...stage.owner.db.worldNpc.iter()].filter(({ kind }) => kind.startsWith('town_guard_')), inside = guards.filter(({ spaceId }) => CASTLE[spaceId] !== undefined);
      if (inside.length === 2) both += now - before; else if (inside.length === 1) one += now - before; before = now;
      for (const guard of guards) {
        const x = Math.floor(guard.x / 256), y = Math.floor(guard.y / 256), room = CASTLE[guard.spaceId] ?? (guard.deck && y < 340 ? 'sea wall' : guard.deck && y < 360 && y > 350 ? 'gate wall' : 'town'), who = guard.kind.slice(11);
        if (room === 'sea wall') { wall.add(x); if (!shown && Math.abs(x - 148) < 2) { shown = true; await una.shot('castle-guard-on-the-sea-wall'); } }
        if (last.get(who) === room) continue; last.set(who, room); if (room !== 'town') rooms.set(room, [...rooms.get(room) ?? [], `${who} ${at}`]); say(`${at} ${who}`, room);
      }
    }
    say('seconds inside', { both: Math.round(both / 1000), one: Math.round(one / 1000) }); say('came by', Object.fromEntries(rooms));
    check(both < 1000, 'never both guards are inside at once', both); if (held) check(wall.has(97) && wall.has(154), 'the wall over the sea is walked from end to end', [Math.min(...wall), Math.max(...wall)]);
    const missed = Object.values(CASTLE).filter(room => !rooms.has(room)); if (held) say('left out while both were on duty', missed); else check(missed.length === 0, 'every house of the castle has had a guard in it', missed);
  },
  brickbridge: stage => riverBridge(stage, 'brick'), settsbridge: stage => riverBridge(stage, 'setts'), greenhousebridge: stage => riverBridge(stage, 'greenhouse'), fieldbridge: stage => riverBridge(stage, 'field'),
};
