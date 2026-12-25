import { tables } from '@orchard/world-bindings';
import { Identity } from 'spacetimedb';
import { authorityDayProgress, clockMinutesAtDayProgress } from '../packages/sim/src/index.js';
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
/** Holds a key until the player is where they should be. */
async function goes(stage: Stage, who: Traveller, code: string, there: () => boolean, ms = 20_000): Promise<void> {
  await who.page.keyboard.down(code);
  try { for (const end = Date.now() + ms; !there(); await stage.sleep(20)) if (Date.now() > end) { await who.shot(`stuck-${who.name}`); throw Error(`${who.name} does not get there: ${JSON.stringify(place(stage, who))}`); } }
  finally { await who.page.keyboard.up(code); } await stage.sleep(300);
}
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
    const cart = () => [...stage.owner.db.horseCart.iter()].find(one => [...stage.owner.db.horseTeam.iter()].some(team => team.lead === one.lead && Math.abs(one.x - row(stage, eva).x) < 2560))!;
    await goes(stage, eva, 'KeyD', () => x(stage, eva) >= river[0] + 1); check(place(stage, eva).up && cart().deck, 'horse and cart are up on the bridge', { ...place(stage, eva), cart: cart().deck }); await stage.sleep(400); await Promise.all([sam.shot('day-cart-over'), eva.shot('day-cart-over-close')]);
    await goes(stage, eva, 'KeyD', () => x(stage, eva) >= valley[1] + 5); check(!place(stage, eva).up && !cart().deck, 'both are off it on the other hill', { ...place(stage, eva), cart: cart().deck });
    const [kim, tom] = await pair(stage, 'Kim', 'Tom'); await comes(tom, under, high[1] + 6); await comes(kim, under, high[1] + 9); await kim.key('KeyD', 60); await lever(kim, 'ride', 'horse', 1); await stage.sleep(900);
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
};
