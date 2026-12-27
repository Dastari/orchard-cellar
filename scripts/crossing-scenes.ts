import { knockoutPlaces } from '../packages/sim/src/land-camps.js';
import { BASE_BACKPACK_CAPACITY } from '../packages/sim/src/item-containers.js';
import { join } from 'node:path';
import { AUTHORITY_HZ } from '../packages/sim/src/net-timing.js';
import { bootstrapContentRegistry, pacedShip, travelPace } from '../packages/sim/src/index.js';
import { HEADING_TURN, sailingShip } from '../packages/sim/src/sailing.js';
import { passageEnd, passageNow, seaPassages } from '../packages/sim/src/sea-passage.js';
import { TILE_SIZE_FIXED } from '../packages/sim/src/state.js';
import { Camera, Captain, OUT, SHIP_KINDS, captain, line, near, say, sea, wind } from './sailing-scenes.js';
import { tileCenterFixed } from './freight-voyage-helpers.js';
import type { Screen, Stage, Traveller } from './travel-connected.js';

/**
 * The crossing and life at sea (wiki Roadmap/The Crossing North), with real clients in the world of scripts/travel-world.sh.
 *
 *     packet       two players wait on the quay, pay, ride together and step ashore on the other side; one of them with 150 ms delay
 *     packetnight  the same way in the dark, looked at from a ship beside it
 *     friends      two players on one ship: aboard at the quay, out to sea and round, ashore again; one with 150 ms delay
 *     lookout      buoys, the turning light, dolphins, whales, jellyfish: one picture each
 *     adrift       goods are hauled aboard in passing, a wreck is dived empty
 *     workships    the ships of the trades at sea, one picture each (TRAVEL_PHONE=phone or tall for small screens)
 *     serpent      a helmsman and an archer against the sea serpent: it rises, circles, warns, rams, lies dazed and is beaten; one with 150 ms delay
 *     seachart     a voyage, and the chart of it
 */
const registry = bootstrapContentRegistry(), packet = seaPassages(registry)[0]!, tag = Date.now().toString(36).slice(-4);
const clock = (stage: Stage): number => Number(stage.owner.db.worldClock.id.find(0)!.authorityTick), now = (stage: Stage) => passageNow(packet, clock(stage));
const bronze = (who: Traveller): Promise<number> => who.page.evaluate('Number(window.__orchardOverworld.snapshot().wallet?.balanceBronze ?? -1)');
const waitFor = async (stage: Stage, label: string, check: () => boolean, ms: number): Promise<void> => { for (const end = Date.now() + ms; !check(); await stage.sleep(50)) if (Date.now() > end) throw Error(`${label} took too long`); };
const rider = (stage: Stage, who: Traveller) => [...stage.owner.db.passageRider.iter()].find(row => row.identity.toHexString() === who.identity);
/** Where the game of a player draws them and where the ferry is, sampled while they ride: they may not slide about on deck. */
const watchRide = async (who: Traveller, seconds: number): Promise<{ readonly frames: number; readonly most: number }> => who.page.evaluate(`new Promise(done => { const o = window.__orchardOverworld, places = []; const start = performance.now(); const step = () => { const p = o.predictedPosition(); places.push([performance.now(), p.x, p.y]); if (performance.now() - start < ${seconds * 1000}) requestAnimationFrame(step); else { let most = 0; for (let at = 1; at < places.length; at += 1) most = Math.max(most, Math.hypot(places[at][1] - places[at - 1][1], places[at][2] - places[at - 1][2]) / ${TILE_SIZE_FIXED}); done({ frames: places.length, most }); } }; step(); })`);

export const CROSSING_SCENES: Readonly<Record<string, (stage: Stage) => Promise<void>>> = {
  /** Only in the disposable copy made with LAND_CROSSING=1, after land-publish. */
  async northpacket(stage) {
    await sea(stage);
    const route = seaPassages(registry).find(p => p.id === 'northern_packet');
    if (!route) throw Error('missing crossing');
    const traveller = await stage.join(`Eda${tag}`), from = passageEnd(route, 0), to = passageEnd(route, 1);
    await traveller.lever('coins', '', route.price);
    for (let i = 0; i < BASE_BACKPACK_CAPACITY; i++) await traveller.lever('bag', 'wood', 1, i);
    await traveller.to(from.tileX - 2, from.tileY);
    const aboard = () => rider(stage, traveller)?.passage === route.id;
    for (const end of [0, 1] as const) {
      const dest = end === 0 ? to : from;
      await waitFor(stage, 'packet at quay', () => {
        const here = passageNow(route, clock(stage));
        return here.waiting && here.end === end && here.left > AUTHORITY_HZ * 5;
      }, 360_000);
      await stage.sleep(500);
      await traveller.shot(`north-boarding-${end}`);
      await traveller.key('KeyE');
      await waitFor(stage, 'boarded', aboard, 8_000);
      await waitFor(stage, 'under way', () => !passageNow(route, clock(stage)).waiting, 80_000);
      if (!end) {
        await stage.sleep(20_000);
        await traveller.shot('north-packet');
        await traveller.page.reload({ waitUntil: 'domcontentloaded' });
        await traveller.settled();
        if (!aboard() || await traveller.page.evaluate('window.__orchardOverworld.snapshot().identityHex') !== traveller.identity) throw Error('lost passage on reconnect');
      }
      await waitFor(stage, 'ashore', () => !aboard() && traveller.at()?.spaceId === dest.spaceId, 180_000);
      await traveller.settled();
      const at = traveller.at()!;
      if (Math.hypot(at.tileX - dest.tileX, at.tileY - dest.tileY) > 3 || await bronze(traveller) !== 0) throw Error('wrong end or fare');
      await traveller.shot(`north-landed-${end}`);
      if (!end) {
        for (const [key, direction] of [['KeyW', -1], ['KeyS', 1]] as const) {
          const target = direction < 0 ? 975 : to.tileY;
          await traveller.page.keyboard.down(key);
          try { await waitFor(stage, 'walk on the quay', () => (traveller.at()!.tileY - target) * direction >= 0, 12_000); }
          finally { await traveller.page.keyboard.up(key); }
          await stage.sleep(400);
          if (direction < 0) await traveller.shot('north-quay-walk');
        }
      }
    }
    say('PASS northern crossing, reconnect, quay walk and return with a full bag and no coins');
  },
  /** Launch with the normal controls, then start just short of the seam for each crossing.
   * The two wrecks and recoveries use the same server functions as combat. */
  async northship(stage) {
    await sea(stage);
    await wind(stage, 'e');
    const route = seaPassages(registry).find(p => p.id === 'northern_packet')!;
    for (const shore of [0, 1] as const) {
      const who = await stage.join(`Eda${shore}${tag}`), ship = new Captain(stage, who);
      const port = passageEnd(route, shore);
      await ship.launch([219, 401], [222, 402]);
      await ship.place({ ...tileCenterFixed(398, 35), heading: 0 });
      await who.settled();
      await ship.sail(2);
      await ship.until('sailed north', () => ship.row?.spaceId === 1 && who.at()?.spaceId === 1);
      await who.settled();
      await who.shot('north-sloop');
      if (!shore) {
        await ship.place({ ...tileCenterFixed(670, 1084), heading: HEADING_TURN / 2 });
        await who.settled();
        await ship.sail(2);
        await ship.until('sailed south', () => ship.row?.spaceId === 0 && who.at()?.spaceId === 0);
        await who.settled();
      }
      await who.lever('wreck');
      await stage.sleep(500);
      await waitFor(stage, 'saved after wreck', () => {
        const at = who.at()!;
        return ship.row === null && at.spaceId === shore && Math.hypot(at.tileX - port.tileX, at.tileY - port.tileY) < 5;
      }, 15_000);
      await who.settled();
      await who.lever('shore-knockout');
      const wake = knockoutPlaces(registry, shore)[0]!;
      await waitFor(stage, 'awake on same shore', () => {
        const at = who.at()!;
        return at.spaceId === shore && Math.hypot(at.tileX - wake.tileX, at.tileY - wake.tileY) <= 5;
      }, 15_000);
      await who.settled();
      await who.shot(`north-awake-${shore}`);
    }
    say('PASS ship in both directions, lost at sea and knocked out on either shore');
  },
  async packet(stage) {
    await sea(stage); const slow = await line(stage, 150), ada = await stage.join(`Eda${tag}`), ben = await stage.join(`Una${tag}`, 'desktop', slow.url), from = passageEnd(packet, 0), to = passageEnd(packet, 1);
    for (const [who, dy] of [[ada, 0], [ben, 1]] as const) { await who.lever('coins', '', 40); await who.to(from.tileX, from.tileY + dy); await who.light(10); }
    await waitFor(stage, 'the ferry under way', () => !now(stage).waiting, 60_000); await ada.settled(); await stage.sleep(500); await ada.shot('ferry-1-waiting'); await ada.key('KeyE'); await stage.sleep(400); if (rider(stage, ada) !== undefined) throw Error('aboard a ferry that is not here');
    await waitFor(stage, 'the ferry here', () => now(stage).waiting && now(stage).end === 0, 120_000); const camera = await Camera.on(ada, 'ferry'); await stage.sleep(1500); await ada.shot('ferry-2-at-the-quay');
    for (const who of [ada, ben]) { await who.key('KeyE'); await waitFor(stage, `${who.name} aboard`, () => rider(stage, who) !== undefined, 8_000); await stage.sleep(300); }
    say('PASS both aboard', { coins: [await bronze(ada), await bronze(ben)], places: [rider(stage, ada)!.place, rider(stage, ben)!.place] }); await ada.shot('ferry-3-aboard');
    await waitFor(stage, 'sailing', () => !now(stage).waiting, 40_000); await stage.sleep(5000); const rides = await Promise.all([watchRide(ada, 6), watchRide(ben, 6)]); say(`${rides.every(({ most }) => most < 1) ? 'PASS' : 'FAIL'} riders move without leaps; most tiles in one frame`, rides);
    await Promise.all([ada.shot('ferry-4-under-way'), ben.shot('ferry-4-under-way-150ms')]);
    for (const key of ['KeyW', 'KeyD', 'Space']) await ada.key(key, 400); if (rider(stage, ada) === undefined) throw Error('a rider walked off the deck');
    await waitFor(stage, 'the other side', () => rider(stage, ada) === undefined && rider(stage, ben) === undefined, 60_000); await stage.sleep(1200); await Promise.all([ada.shot('ferry-5-ashore'), ben.shot('ferry-5-ashore-150ms')]);
    const places = [ada.at()!, ben.at()!]; say(`${places.every(at => Math.hypot(at.tileX - to.tileX, at.tileY - to.tileY) < 6) ? 'PASS' : 'FAIL'} ashore on the other side`, { places, coins: [await bronze(ada), await bronze(ben)] });
    await ada.key('KeyS', 500); await stage.sleep(500); say('they walk again', ada.at()); await camera.cut(stage.out);
    // Off again before it leaves: the fare comes back.
    if (now(stage).waiting && now(stage).left > AUTHORITY_HZ * 8) { await ada.to(to.tileX, to.tileY); const had = await bronze(ada); await ada.key('KeyE'); await waitFor(stage, 'aboard again', () => rider(stage, ada) !== undefined, 5_000); await stage.sleep(300); await ada.key('KeyE'); await waitFor(stage, 'ashore again', () => rider(stage, ada) === undefined, 5_000); await stage.sleep(500); say(`${await bronze(ada) === had ? 'PASS' : 'FAIL'} the fare came back`, had); }
  },
  async packetnight(stage) {
    await sea(stage); await wind(stage, 'e'); const cat = await captain(stage, 'Pia', 'desktop', OUT.ada), dan = await stage.join(`Leo${tag}`), from = passageEnd(packet, 0); await dan.lever('coins', '', 40); await dan.to(from.tileX, from.tileY); await dan.light(22); await cat.who.light(22);
    await waitFor(stage, 'the ferry here', () => now(stage).waiting && now(stage).end === 0, 150_000); await stage.sleep(800); await dan.key('KeyE'); await waitFor(stage, 'aboard', () => rider(stage, dan) !== undefined, 8_000); const camera = await Camera.on(cat.who, 'ferry-night'); await dan.shot('ferry-night-aboard');
    await waitFor(stage, 'sailing', () => !now(stage).waiting, 40_000); for (let at = 0; at < 6; at += 1) { await stage.sleep(1300); await cat.who.shot(`ferry-night-from-a-ship-${at}`); } await dan.shot('ferry-night-under-way'); await camera.cut(stage.out);
  },
  async friends(stage) {
    await sea(stage); await wind(stage, 'e'); const slow = await line(stage, 150), kind = process.env['TRAVEL_SHIP'] ?? 'trading_ketch', max = await captain(stage, 'Max', 'desktop', OUT.ada, true, undefined, kind), kim = await stage.join(`Kim${tag}`, 'desktop', slow.url); await kim.light(12);
    // Beside the quay, close enough for a step.
    await max.place(near(await sea(stage), [222, 402], HEADING_TURN / 4)); await kim.to(219, 401); await max.who.settled(); await kim.settled(); await stage.sleep(600); await kim.shot('friends-1-at-the-quay'); await kim.key('KeyE'); await waitFor(stage, 'aboard', () => rider(stage, kim)?.passage === `ship:${max.boatId}`, 8_000); await stage.sleep(700);
    await Promise.all([kim.shot('friends-2-aboard-150ms'), max.who.shot('friends-2-aboard')]); say('PASS aboard with a friend', rider(stage, kim)!.place);
    await max.place(OUT.ada); await max.who.settled(); await kim.settled(); const camera = await Camera.on(kim, 'friends'); await max.sail(2); await stage.sleep(3500); const smooth = await Promise.all([watchRide(kim, 5), watchRide(max.who, 5)]); say(`${smooth.every(({ most }) => most < 1) ? 'PASS' : 'FAIL'} both move without leaps`, smooth);
    await Promise.all([kim.shot('friends-3-sailing-150ms'), max.who.shot('friends-3-sailing')]); await max.turn(180); await max.turn(270); await Promise.all([kim.shot('friends-4-turned-150ms'), max.who.shot('friends-4-turned')]); await kim.key('KeyE'); await stage.sleep(700); if (rider(stage, kim) === undefined) throw Error('stepped off a ship under sail');
    await max.sail(0); await max.until('rest', () => max.row!.speed === 0, 15_000); await camera.cut(stage.out); await max.place(near(await sea(stage), [222, 402], HEADING_TURN / 4)); await stage.sleep(900); await kim.settled(); await kim.key('KeyE'); await waitFor(stage, 'ashore', () => rider(stage, kim) === undefined, 8_000); await stage.sleep(900); await kim.shot('friends-5-ashore-150ms'); say('PASS ashore again', kim.at());
  },
  async lookout(stage) {
    await sea(stage); await wind(stage, 'e'); const eve = await captain(stage, 'Ina', 'desktop', { ...tileCenterFixed(232, 396), heading: 0 });
    for (const [name, tile, hour] of [['bay-day', [232, 396], 11], ['bay-night', [232, 396], 22], ['light-night', [224, 384], 23], ['open-sea', [330, 250], 11], ['jellyfish', [330, 240], 23], ['bank', [550, 112], 10], ['far-north', [420, 90], 12]] as const) {
      await eve.place({ ...tileCenterFixed(...(tile as unknown as readonly [number, number])), heading: HEADING_TURN / 4 }); await eve.who.settled(); await eve.who.light(hour); await stage.sleep(1500); await eve.sail(1); for (let at = 0; at < 3; at += 1) { await stage.sleep(1600); await eve.who.shot(`look-${name}-${at}`); } await eve.sail(0);
    }
  },
  async adrift(stage) {
    const map = await sea(stage); await wind(stage, 'e'); const ivy = await captain(stage, 'Ivy', 'desktop'), row = () => ivy.row!; await ivy.place({ ...tileCenterFixed(330, 262), heading: HEADING_TURN / 4 }); await ivy.who.settled(); void map;
    await ivy.who.lever('adrift', 'crate', 342, 262); await ivy.who.lever('adrift', 'barrel', 348, 262); await stage.sleep(700); await ivy.who.shot('adrift-1-ahead'); const goods = () => [...stage.owner.db.seaDrift.iter()].filter(({ kind, x }) => kind !== 'wreck' && x < 349 * TILE_SIZE_FIXED && x > 341 * TILE_SIZE_FIXED).length;
    await ivy.sail(2); await waitFor(stage, 'the goods aboard', () => goods() === 0, 20_000); await stage.sleep(300); await ivy.who.shot('adrift-2-hauled'); await ivy.sail(0); say('PASS goods hauled aboard in passing', ivy.tells); await ivy.until('rest', () => row().speed === 0, 12_000);
    const at = [Math.floor(row().x / TILE_SIZE_FIXED) + 3, Math.floor(row().y / TILE_SIZE_FIXED) + 1] as const; await ivy.who.lever('adrift', 'wreck', at[0], at[1]); const wreck = () => [...stage.owner.db.seaDrift.iter()].find(({ kind }) => kind === 'wreck'); await waitFor(stage, 'the wreck', () => wreck() !== undefined, 5_000);
    await stage.sleep(2500); await ivy.who.shot('adrift-3-diving'); await waitFor(stage, 'the wreck empty', () => wreck() === undefined, 45_000); await stage.sleep(400); await ivy.who.shot('adrift-4-empty'); say('PASS the wreck is empty after its dives');
  },
  async workships(stage) {
    const screen = (process.env['TRAVEL_PHONE'] ?? 'desktop') as Screen; await sea(stage); await wind(stage, 'e');
    for (const kind of SHIP_KINDS.slice(1)) {
      const one = await captain(stage, kind.slice(0, 3), screen, { ...tileCenterFixed(330, 246), heading: HEADING_TURN / 4 }, true, undefined, kind); await one.who.light(11); const end = Date.now() + 9_000, top = pacedShip(sailingShip(kind)!, travelPace(bootstrapContentRegistry())).topSpeed; let most = 0;
      await one.who.shot(`ship-${kind}-${screen}-still`); await one.who.key('KeyW'); await stage.sleep(2500); await one.who.shot(`ship-${kind}-${screen}-half`); await one.who.key('KeyW'); while (Date.now() < end + 4_000) { most = Math.max(most, one.row!.speed); await stage.sleep(100); }
      await one.who.shot(`ship-${kind}-${screen}-full`); say(`${kind}: ${Math.round(most / top * 100)} per cent of its speed`, one.tells); await one.who.light(22); await stage.sleep(900); await one.who.shot(`ship-${kind}-${screen}-night`); await one.who.page.context().close();
    }
  },
  async serpent(stage) {
    await sea(stage); await wind(stage, 'e'); const slow = await line(stage, 150), max = await captain(stage, 'Ole', 'desktop', OUT.ada), kim = await stage.join(`Ase${tag}`, 'desktop', slow.url), hunt = () => stage.owner.db.seaHunt.boatId.find(max.boatId), beast = () => stage.owner.db.worldNpc.id.find(hunt()?.npcId ?? 0n);
    await kim.lever('hotbar', 'bow', 1, 0); await kim.lever('bag', 'arrow', 60, 3); await max.place(near(await sea(stage), [222, 402], HEADING_TURN / 4)); await kim.to(219, 401); await max.who.settled(); await kim.settled(); await stage.sleep(600);
    await kim.key('KeyE'); await waitFor(stage, 'aboard', () => rider(stage, kim) !== undefined, 8_000); await max.place({ ...tileCenterFixed(490, 72), heading: HEADING_TURN / 4 }); await max.who.settled(); await kim.settled(); for (const who of [max.who, kim]) await who.light(21); await kim.key('Digit1');
    const cameras = [await Camera.on(max.who, 'serpent-helm'), await Camera.on(kim, 'serpent-bow')]; await max.sail(1); await max.who.lever('serpent' as never); await waitFor(stage, 'the serpent', () => hunt() !== undefined, 5_000); say('it rises', hunt()!.lair);
    const seen = new Map<string, number>(), hull = () => max.boat?.health ?? 0, whole = hull(), end = Date.now() + 240_000; let last = '', least = Infinity, shots = 0;
    while (Date.now() < end && hunt() !== undefined && hunt()!.phase !== 'gone') {
      const { phase, toX, toY, fromX, fromY } = hunt()!, npc = beast(), row = max.row!;
      if (phase !== last) { seen.set(phase, (seen.get(phase) ?? 0) + 1); last = phase; say(`  ${phase}`, { serpent: npc?.health, hull: hull() }); if (seen.get(phase)! <= 2) void Promise.all([max.who.shot(`serpent-${phase}-${seen.get(phase)}`), kim.shot(`serpent-${phase}-${seen.get(phase)}-150ms`)]).catch(() => undefined); }
      // The first ram is taken; after that the helmsman turns out of the line and the archer uses the time it lies dazed.
      const across = (row.x - fromX) * (toY - fromY) - (row.y - fromY) * (toX - fromX); await max.hold((phase === 'warn' || phase === 'ram') && (seen.get('warn') ?? 0) > 1 ? across > 0 ? 'KeyA' : 'KeyD' : null);
      if (npc !== undefined && npc !== null && (phase === 'dazed' || phase === 'circle')) {
        least = Math.min(least, npc.health); const at = kim.at()!, { width, height } = kim.page.viewportSize(), zoom: number = await kim.page.evaluate('window.__orchardOverworld.diagnostics().worldZoom ?? 2'); const limit = (value: number, most: number) => Math.max(40, Math.min(most - 120, value));
        await kim.page.mouse.move(limit(width / 2 + (npc.x / TILE_SIZE_FIXED - at.tileX) * 16 * zoom, width), limit(height / 2 + (npc.y / TILE_SIZE_FIXED - at.tileY) * 16 * zoom, height)); await kim.page.mouse.down(); await stage.sleep(900); await kim.page.mouse.up(); shots += 1; await stage.sleep(350);
      } else await stage.sleep(50);
    }
    await max.hold(null); await stage.sleep(1500); await Promise.all([max.who.shot('serpent-after'), kim.shot('serpent-after-150ms')]);
    say(`${hunt()?.phase === 'gone' || hunt() === undefined ? 'PASS' : 'FAIL'} the hunt ended`, { phases: Object.fromEntries(seen), least, shots, hull: [whole, hull()] }); say(`${least < 260 ? 'PASS' : 'FAIL'} arrows from the deck reach it`, least);
    for (const camera of cameras) await camera.cut(stage.out);
  },
  async seachart(stage) {
    await sea(stage); await wind(stage, 'e'); const gus = await captain(stage, 'Gus', 'desktop', OUT.ada), { who } = gus; await who.lever('hotbar', 'sea_chart', 1, 2); await who.lever('bag', 'ink', 5, 5); await who.lever('bag', 'parchment', 5, 6);
    await who.key('Digit3'); await stage.sleep(300); await who.key('KeyF'); await stage.sleep(900); await who.shot('chart-1-at-the-start'); await who.key('Escape'); await stage.sleep(500);
    for (const [x, y] of [[256, 316], [252, 300], [262, 285], [290, 272], [320, 265], [350, 263], [380, 261], [405, 261], [426, 261]] as const) { await gus.place({ ...tileCenterFixed(x, y), heading: HEADING_TURN / 4 }); await stage.sleep(900); await gus.sail(1); await stage.sleep(2200); await gus.sail(0); }
    await who.settled(); await who.key('Digit3'); await stage.sleep(300); await who.key('KeyF'); await stage.sleep(900); await who.shot('chart-2-after-the-voyage'); say('chart pictures in', join(stage.out, 'chart-2-after-the-voyage.png'));
  },
};
