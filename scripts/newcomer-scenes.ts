import { authorityDayProgress, clockMinutesAtDayProgress, TICKS_PER_DAY } from '../packages/sim/src/index.js';
import type { Stage, Traveller } from './travel-connected.js';

/** The first hours of somebody new, played by keys and mouse in the disposable world of scripts/travel-world.sh. `TRAVEL_MAP` has to name a map of the live island. */
/** `NEWCOMER_HOUR`: the hour of the day everybody plays at. Marlow naps at eleven, but not while somebody new is waiting. */
const HOUR = Number(process.env['NEWCOMER_HOUR'] ?? 11);
const TILE = 256, tag = Date.now().toString(36).slice(-4);
interface Seen {
  readonly x: number; readonly y: number; readonly doing: string; readonly slot: number; readonly hunger: number; readonly vigour: number; readonly health: number;
  readonly cells: Readonly<Record<string, number>>; readonly wild: readonly { id: string; x: number; y: number; depleted: boolean }[]; readonly arrows: number;
  readonly placed: readonly string[]; readonly speech: readonly { id: string; who: string; text: string }[]; readonly fires: readonly { x: number; y: number; lit: boolean }[]; readonly talk: boolean;
}
const LOOK = `(() => { const s = window.__orchardOverworld.snapshot(), p = s.players.find(row => row.identity.toHexString() === s.identityHex), all = rows => [...(rows ?? [])].map(row => Array.isArray(row) ? row[1] : row), cells = {};
  for (const cell of all(s.playerCells)) if (cell.itemKind) cells[cell.itemKind] = (cells[cell.itemKind] ?? 0) + cell.quantity;
  return { x: p.x / ${TILE}, y: p.y / ${TILE}, doing: p.actionKind, slot: s.survival?.selectedSlot ?? -1, hunger: s.survival?.hungerCenti ?? -1, vigour: s.stats?.vigourCenti ?? -1, health: s.stats?.healthCenti ?? -1, cells,
    wild: all(s.resources).filter(row => /^wild_|_mushroom/.test(row.kind)).map(row => ({ id: String(row.id), x: row.tileX, y: row.tileY, depleted: row.depleted })), arrows: all(s.projectiles).length,
    placed: all(s.placeables).map(row => row.definitionId + ' ' + row.tileX + ',' + row.tileY), fires: all(s.campfires).map(row => ({ x: row.tileX, y: row.tileY, lit: row.lit })), talk: Boolean(s.activeDialogue),
    speech: all(s.worldSpeech).map(row => ({ id: String(row.id), who: String(row.speakerNpcId ?? ''), text: row.body ?? row.text ?? '' })) }; })()`;
const look = async (who: Traveller): Promise<Seen> => await who.page.evaluate(LOOK) as Seen;
const say = (words: unknown): void => { console.log(JSON.stringify(words)); };
async function until(who: Traveller, ms: number, good: (seen: Seen) => boolean): Promise<Seen | null> { for (const end = Date.now() + ms; Date.now() < end;) { const seen = await look(who); if (good(seen)) return seen; await who.settle(80); } return null; }
async function hour(stage: Stage, wanted: number): Promise<void> {
  const tick = Array.from({ length: 96 }, (_, part) => BigInt(TICKS_PER_DAY) * 10n + BigInt(Math.floor(TICKS_PER_DAY * part / 96))).find(at => Math.floor(clockMinutesAtDayProgress(authorityDayProgress(at)) / 60) === wanted)!;
  await stage.owner.world.connection.reducers.setWorldTime({ calendarTick: tick }); await stage.sleep(1500);
}
async function walk(who: Traveller, key: string, ms: number): Promise<void> { await who.page.keyboard.down(key); await who.settle(ms); await who.page.keyboard.up(key); await who.settle(250); }
/** On the tile, or on the nearest free one. */
async function stand(who: Traveller, x: number, y: number): Promise<void> {
  const around = Array.from({ length: 49 }, (_, at) => [at % 7 - 3, Math.floor(at / 7) - 3] as const).sort((a, b) => Math.hypot(...a) - Math.hypot(...b)); let refused: unknown;
  for (const [dx, dy] of around) try { await who.to(x + dx, y + dy); await who.settled(); return; } catch (error) { if (!String(error).includes('blocked')) throw error; refused = error; }
  throw refused;
}
/** Where somebody of the island stands now, in tiles. */
const person = (who: Traveller, id: number): Promise<[number, number] | null> => who.page.evaluate(`(() => { const n = [...window.__orchardOverworld.snapshot().npcs].map(row => row[1] ?? row).find(row => row.id === ${id}n && row.spaceId === 0); return n ? [n.x / 256, n.y / 256] : null; })()`) as Promise<[number, number] | null>;
/** A clip of the middle of the screen says more than the whole of it. */
async function near(who: Traveller, name: string, stage: Stage): Promise<void> { const { width, height } = who.page.viewportSize(); await who.page.screenshot({ path: `${stage.out}/${name}.png`, clip: { x: width / 2 - 260, y: height / 2 - 190, width: 520, height: 380 } }); }

export const NEWCOMER_SCENES: Readonly<Record<string, (stage: Stage) => Promise<void>>> = {
  /** What is in the bag, picking a mushroom and berries, and both growing again. */
  async forage(stage) {
    const who = await stage.join(`Nia${tag}`); await who.look(4); await hour(stage, HOUR); const first = await look(who); say({ bag: first.cells, slot: first.slot }); await who.shot('newcomer-0-start');
    for (const [name, x, y, item] of [['mushroom', 359, 351, 'wild_mushroom'], ['berries', 331, 367, 'wild_berries']] as const) {
      await stand(who, x, y + 1); await who.key('KeyW', 40); await who.settle(700); const before = await look(who), plant = before.wild.find(row => row.x === x && row.y === y); await near(who, `${name}-0-ripe`, stage);
      await who.key('KeyE'); const got = await until(who, 4000, seen => (seen.cells[item] ?? 0) > (before.cells[item] ?? 0)); await who.settle(900); await near(who, `${name}-1-picked`, stage);
      say({ name, plant, got: got?.cells[item] ?? 0, now: (await look(who)).wild.find(row => row.id === plant?.id) }); if (got === null || plant === undefined) throw new Error(`no ${name}`);
      await who.key('KeyE'); await who.settle(1200); say({ again: (await look(who)).cells[item] });
      await who.lever('ripen', plant.id); const back = await until(who, 20_000, seen => seen.wild.find(row => row.id === plant.id)?.depleted === false); await who.settle(400); await near(who, `${name}-2-back`, stage); say({ grewAgain: back !== null });
    }
  },
  /** One mushroom of every colour, a raw red one, one that grows again, and a camp on top of two. */
  async mushrooms(stage) {
    const who = await stage.join(`Mia${tag}`); await who.look(4); await hour(stage, 14);
    for (const [name, x, y, item] of [['red', 355, 350, 'red_mushroom'], ['blue', 355, 333, 'blue_mushroom'], ['purple', 361, 391, 'purple_mushroom'], ['brown', 401, 350, 'wild_mushroom'], ['wood', 335, 365, 'wild_mushroom']] as const) {
      await stand(who, x, y + 1); await who.key('KeyW', 40); await who.settle(1200); const before = await look(who), plant = before.wild.find(row => row.x === x && row.y === y); await near(who, `mush-${name}-0`, stage);
      await who.key('KeyE'); const got = await until(who, 4000, seen => (seen.cells[item] ?? 0) > (before.cells[item] ?? 0)); await who.settle(900); await near(who, `mush-${name}-1-picked`, stage);
      say({ name, plant, got: (got?.cells[item] ?? 0) - (before.cells[item] ?? 0), now: (await look(who)).wild.find(row => row.id === plant?.id) });
      if (name === 'red' && plant) { await who.lever('ripen', plant.id); const back = await until(who, 20_000, seen => seen.wild.find(row => row.id === plant.id)?.depleted === false); await who.settle(400); await near(who, 'mush-red-2-back', stage); say({ grewAgain: back !== null }); }
    }
    await who.lever('hotbar', 'red_mushroom', 2, 0); await who.key('Digit1'); await who.settle(500); await who.shot('mush-eat-0'); await who.key('KeyF'); await who.settle(1500); await who.shot('mush-eat-1'); say({ left: (await look(who)).cells['red_mushroom'] });
    await who.key('KeyI'); await who.settle(900); await who.shot('mush-bag'); await who.key('Escape');
  },
  /** What is over heads: bars and the name under the pointer, bars and names, nothing. At a robber camp, in the town and at Marlow's fire. */
  async heads(stage) {
    const who = await stage.join(`Hed${tag}`); await who.look(4); await hour(stage, Number(process.env['NEWCOMER_HOUR'] ?? 14));
    const beings = (): Promise<{ id: string; name: string; x: number; y: number; health: number; foe: { level: number; elite: string; whole: number } | null; at: [number, number] }[]> => who.page.evaluate(`(() => { const o = window.__orchardOverworld, s = o.snapshot(), all = rows => [...(rows ?? [])].map(row => Array.isArray(row) ? row[1] : row), p = s.players.find(row => row.identity.toHexString() === s.identityHex), foes = new Map(all(s.outdoorEnemyProfiles).map(row => [row.npcId, row]));
      return all(s.npcs).filter(n => n.spaceId === p.spaceId && Math.hypot(n.x - p.x, n.y - p.y) < 9 * 256).map(n => { const foe = foes.get(n.id); return { id: String(n.id), name: n.displayName, x: n.x / 256, y: n.y / 256, health: n.health, foe: foe ? { level: foe.level, elite: foe.elite, whole: foe.maximumHealth, kind: foe.enemyKind } : null, at: [(n.x - p.x) / 16, (n.y - p.y) / 16] }; }); })()`) as never;
    await who.to(338, 366); await who.settle(2500); const marlow = await person(who, 2) ?? [338, 359];
    for (const [name, x, y] of [['camp', 505, 470], ['marlow', Math.floor(marlow[0]) + 1, Math.floor(marlow[1]) + 2], ['meadow', 360, 372]] as const) {
      await stand(who, x, y); await who.settle(2500); await who.lever('heal'); const seen = await beings(); say({ name, seen });
      const foes = seen.filter(({ foe }) => foe !== null), folk = seen.filter(({ foe }) => foe === null);
      for (const [nth, { id }] of foes.entries()) await who.lever('hurt', id, [1000, 550, 200, 800][nth % 4]!, nth % 4 === 2 ? 60 : 0);
      const plain = foes.find(({ name: title }) => !title.startsWith('The ')); if (plain) await who.lever('elite', `${plain.id} ${process.env['ELITE'] ?? 'elite_swift'}`);
      for (const { id } of folk.slice(0, 3)) await who.lever('hurt', id, 600);
      await who.settle(900); await who.page.mouse.move(1100, 520); await who.settle(300); await who.shot(`heads-${name}-0-bars`);
      const now = (await beings()).sort((a, b) => Math.hypot(...a.at) - Math.hypot(...b.at)), { width, height } = who.page.viewportSize();
      const zoom = await who.page.evaluate('window.__orchardOverworld.zoom ?? 3') as number; const first = now.find(({ at }) => Math.hypot(...at) > 14);
      if (first) { await who.page.mouse.move(width / 2 + first.at[0] * zoom, height / 2 - 50 + (first.at[1] - 14) * zoom); await who.settle(400); await who.shot(`heads-${name}-1-pointed`); }
      // Foes walk about and talk: some moments of the camp, one of which shows the captain with the star.
      if (name === 'camp') for (let nth = 0; nth < 6; nth += 1) {
        await who.lever('heal'); const captain = (await beings()).find(({ name: title }) => title.startsWith('The ')); if (captain) { const at = captain.at; await who.page.mouse.move(width / 2 + at[0] * zoom, height / 2 - 50 + (at[1] - 14) * zoom); }
        await who.settle(250); await who.shot(`heads-camp-m${nth}`); await who.settle(900);
      }
      await who.key('KeyN'); await who.settle(500); await who.shot(`heads-${name}-2-names`); await who.key('KeyN'); await who.settle(400); await who.shot(`heads-${name}-3-nothing`); await who.key('KeyN'); await who.settle(200);
    }
    await who.key('Escape'); await who.settle(600); await who.page.mouse.click(640, 255); await who.settle(700); await who.shot('heads-settings-0'); await who.key('KeyN'); await who.settle(400); await who.shot('heads-settings-1');
  },
  /** Two players who see how the other is doing: whole, hurt, and hidden. */
  async pair(stage) {
    const [one, two] = [await stage.join(`Ann${tag}`), await stage.join(`Ben${tag}`)]; await hour(stage, 14); await stand(one, 360, 372); await stand(two, 362, 373); await one.settle(1500); await one.page.evaluate('window.__orchardOverworld.setWorldZoom(4)'); await one.settle(1000);
    const step = (): Promise<unknown> => one.page.evaluate(`(() => { const s = window.__orchardOverworld.snapshot(); return [...s.players].map(row => row[1] ?? row).filter(row => row.identity.toHexString() !== s.identityHex).map(row => [row.healthStep, row.manaStep]); })()`);
    await one.page.mouse.move(1100, 520); say({ whole: await step() }); await one.shot('pair-0-whole');
    await two.lever('vitals', '', 4000, 300); await one.settle(900); say({ hurt: await step() }); await one.shot('pair-1-hurt');
    const { width, height } = one.page.viewportSize();
    // Whoever is moved lands beside the place at times, so the pointer tries both.
    for (const [index, [right, lower]] of ([[190, 0], [126, -64]] as const).entries()) {
      await one.page.mouse.move(width / 2 + right, height / 2 + lower); await one.settle(400); await one.shot(`pair-2-pointed-${index}`);
      await one.page.mouse.click(width / 2 + right, height / 2 + lower); await one.settle(600); await one.shot(`pair-3-selected-${index}`);
    }
    await one.settle(6000); say({ later: await step() });
  },
  /** A camp in the open with mushrooms under it. */
  async mushcamp(stage) {
    const who = await stage.join(`Moc${tag}`); await who.look(4); await hour(stage, 14); await stand(who, 345, 370); await who.settle(2000);
    const seen = (await look(who)).wild; const rows = (await who.lever('pitches', '', 345, 370).then(() => '', error => String(error))).replaceAll('\\n', '\n').split('\n').filter(row => /^[#\-tcpo~.]{51}/u.test(row));
    const plants = seen.filter(({ x, y, depleted }) => !depleted && x > 300 && x < 390 && y > 335 && y < 405), free = rows.flatMap((row, j) => [...row.slice(0, 51)].flatMap((word, i) => word === '#' ? [[295 + i * 2, 330 + j * 2] as const] : []));
    const best = free.map(([x, y]) => ({ x, y, under: plants.filter(row => Math.abs(row.x - x) <= 1 && Math.abs(row.y - y) <= 1) })).sort((a, b) => b.under.length - a.under.length)[0]; say({ rows: rows.length, free: free.length, best }); if (!best?.under.length) throw new Error('no open mushroom');
    await who.settle(6000); await who.lever('hotbar', 'camp_pack', 1, 1); await stand(who, best.x, best.y + 3); await who.key('KeyW', 40); await who.key('Digit2'); await who.settle(1200); await who.shot('mush-camp-0'); await who.key('KeyF'); await who.settle(2500); await who.shot('mush-camp-1');
    const now = await look(who); say({ under: now.wild.filter(({ id }) => best.under.some(row => row.id === id)), placed: now.placed.filter(row => /camp|bed/.test(row)).slice(0, 6) });
  },
  /** Every wild plant from two tiles off: is it to be seen at all? */
  async sites(stage) {
    const who = await stage.join(`Sid${tag}`); await who.look(3); await hour(stage, HOUR); await who.page.evaluate('window.__orchardOverworld.setInterfaceHidden(true)');
    const part = Number(process.env['SITES_PART'] ?? 0); await who.to(343, 368); const all = [[331, 367], [347, 362], [329, 371], [349, 366], [343, 375], [338, 379], [345, 349], [320, 384], [347, 354], [353, 367], [359, 351], [342, 379], [346, 379], [351, 373], [317, 350], [363, 349], [322, 388], [344, 388], [325, 339], [309, 341], [359, 372], [343, 336]] as const;
    for (const [x, y] of all.filter((_, at) => at % 2 === part)) { for (const [dx, dy] of [[2, 0], [1, 0], [3, 0], [2, 1], [-2, 0], [0, 2], [0, 0]] as const) try { await who.to(x + dx, y + dy); break; } catch { /* the next side */ } await who.page.screenshot({ path: `${stage.out}/site-${x}-${y}.png`, clip: { x: 640 - 200, y: 360 - 150, width: 400, height: 300 } }); }
  },
  /** A map of the places where a camp can be pitched. */
  async pitches(stage) { const who = await stage.join(`Pit${tag}`); await hour(stage, HOUR); await who.lever('pitches', '', 345, 370).catch(error => console.log(String(error).replaceAll('\\n', '\n'))); },
  /** Marlow's fire by day, put out by hand, and the hint for the hungry. */
  async supper(stage) {
    const who = await stage.join(`Sue${tag}`); await who.look(3); await hour(stage, HOUR); await stand(who, 338, 361); const seen = await look(who); say({ fires: seen.fires }); await who.shot('fire-0-morning');
    await who.lever('fire-out', '', 338, 358); const out = await until(who, 3000, now => now.fires.some(fire => !fire.lit)); await who.settle(300); await who.shot('fire-1-out');
    const lit = await until(who, 60_000, now => now.fires.length > 0 && now.fires.every(fire => fire.lit)); await who.settle(500); await who.shot('fire-2-again'); say({ out: out !== null, lit: lit !== null });
    await who.lever('hunger', '', 1500); await until(who, 4000, now => now.hunger < 2000); await who.settle(900); await who.shot('hint-0-at-the-fire'); say({ hunger: (await look(who)).hunger });
    const far = await stage.join(`Far${tag}`); await far.look(3); await stand(far, 360, 372); await far.lever('hunger', '', 1500); await far.settle(1800); await far.shot('hint-1-farther');
  },
  /** Comes to somebody, leaves and comes back, some times. */
  async greetings(stage) {
    const who = await stage.join(`Gus${tag}`); await who.look(4); await hour(stage, HOUR);
    for (const [name, id] of [['bob', 3], ['marlow', 2]] as const) for (let nth = 0; nth < 4; nth += 1) {
      const at = await person(who, id), [x, y] = at ?? (id === 3 ? [382, 378] : [338, 359]);
      if (nth > 0 || at === undefined) { await stand(who, Math.floor(x) + 9, Math.floor(y) + 1); await who.settle(400); } await stand(who, Math.floor(x) + 1, Math.floor(y) + 1); await who.settle(1300); await near(who, `greet-${name}-${nth}`, stage); }
  },
  /** The Camp Pack a little way off, the item bar with Shift and the wheel, and the words of the lantern. */
  async hands(stage) {
    const who = await stage.join(`Hal${tag}`); await who.look(3); await hour(stage, HOUR); await stand(who, 360, 372);
    const slots: number[] = []; await who.page.mouse.move(640, 300); await who.page.keyboard.down('ShiftLeft');
    for (let nth = 0; nth < 4; nth += 1) { await who.page.mouse.wheel(0, 100); await who.settle(350); slots.push((await look(who)).slot); } await who.page.mouse.wheel(0, -100); await who.settle(350); slots.push((await look(who)).slot); await who.page.keyboard.up('ShiftLeft'); say({ slots });
    await who.lever('hotbar', 'lantern', 1, 1); await who.key('Digit2'); await who.settle(1200); await who.shot('lantern-0-new'); await who.settle(7000); await who.shot('lantern-1-later'); await who.key('KeyF'); await who.settle(900); await who.shot('lantern-2-on'); await who.settle(7000); await who.shot('lantern-3-on-later');
await who.key('Digit7'); let done = false, tries = 0;
    const own = (): Promise<string | null> => who.page.evaluate(`(() => { const s = window.__orchardOverworld.snapshot(), row = [...s.placeables].map(row => row[1] ?? row).find(row => row.kind === 'camp_bedroll' && row.placedBy.toHexString() === s.identityHex); return row ? row.tileX + ',' + row.tileY : null; })()`) as Promise<string | null>;
    // Where a newcomer would try: round the start, everywhere the arm reaches.
    for (const [tileX, tileY] of [[347, 372], [349, 380], [327, 380]] as const) { await stand(who, tileX, tileY); const { width, height } = who.page.viewportSize();
      for (const [x, y] of [[4, 0], [-4, 0], [0, 4], [0, -4], [4, 4], [-4, 4], [4, -4], [-4, -4], [6, 0], [-6, 0], [6, 3], [-6, 3], [6, -3], [-6, -3]] as const) {
        tries += 1; await who.page.mouse.move(width / 2 + x * 48, height / 2 + y * 48, { steps: 2 }); await who.settle(150); await who.key('KeyF'); await who.settle(350); if (await own() !== null) { done = true; break; } } if (done) break; }
    say({ camp: await own(), tries, from: await look(who).then(({ x, y }) => [x, y]) });
    await who.settle(900); await who.shot('camp-placed'); if (!done) throw new Error('no place for the camp');
  },
  /** A bow without the breath for it: nobody may be left standing with it drawn. */
  async tiredbow(stage) {
    const who = await stage.join(`Ann${tag}`); await who.look(3); await hour(stage, HOUR); await stand(who, 360, 372); await who.key('Digit5'); await who.settle(400); await who.page.mouse.move(900, 360);
    for (const breath of [10_000, 600, 100, 0]) {
      await who.lever('vigour', '', breath); await who.settle(150); const before = await look(who); await who.page.mouse.down(); await who.settle(1100); const drawn = await look(who); await who.shot(`bow-${breath}-drawn`); await who.page.mouse.up();
      await who.settle(900); const after = await look(who); await who.settle(2500); const rested = await look(who); await who.shot(`bow-${breath}-after`);
      say({ breath, before: before.vigour, drawn: drawn.doing, after: after.doing, spent: (before.cells['arrow'] ?? 0) - (after.cells['arrow'] ?? 0), rested: rested.vigour, still: rested.doing });
    }
  },
  /** The talks of the first people: which answers lead to a quest. */
  async talks(stage) {
    const who = await stage.join(`Tam${tag}`); await who.look(3); await hour(stage, HOUR);
    for (const [id, x, y] of [[2, 338, 359], [3, 382, 378], [7, 409, 317]] as const) { await stand(who, x + 2, y + 2); const at = await person(who, id); if (at === null) { say({ id, nobody: true }); continue; } await stand(who, Math.floor(at[0]) + 1, Math.floor(at[1]) + 1); await who.key('KeyE'); await who.settle(900); await who.key('Enter'); await who.settle(700); await who.shot(`talk-${id}`); await who.key('Escape'); await who.settle(500); }
  },
  /** The dark after a knockout, and the brackets round somebody one has picked. */
  async knocked(stage) {
    const who = await stage.join(`Kay${tag}`); await who.look(3); await hour(stage, HOUR); await stand(who, 383, 380); await who.key('Tab'); await who.settle(500); await who.shot('brackets-tab');
    const bob = await person(who, 3), me = await look(who), at = bob === null ? undefined : [bob[0] - me.x, bob[1] - me.y] as const;
    if (at !== undefined) { await who.page.mouse.click(640 + at[0] * 48, 360 + at[1] * 48 - 40); await who.settle(600); await near(who, 'brackets', stage); } say({ bob: at });
    await stand(who, 500, 470); await who.lever('shore-knockout').catch(error => say(String(error))); await who.film('knocked', [150, 900, 1800, 2600, 3600]);
  },
  /** Everybody of a camp of foes notices somebody at once: one of them may say something. */
  async onevoice(stage) {
    const who = await stage.join(`Una${tag}`); await who.look(2); await hour(stage, HOUR); await stand(who, 505, 480); const heard = new Map<string, { ms: number; who: string; text: string }>(), begun = Date.now();
    for (let nth = 0; Date.now() - begun < 20_000; nth += 1) { const seen = await look(who); for (const one of seen.speech) if (!heard.has(one.id)) heard.set(one.id, { ms: Date.now() - begun, who: one.who, text: one.text }); if (nth % 20 === 8) await who.shot(`voice-${nth}`); await who.settle(100); if (seen.health < 4000) await who.lever('heal').catch(() => undefined); }
    say({ heard: [...heard.values()] });
  },
  /** Where the messages stand while a key has something to say, and how low the chat goes. */
  async notices(stage) {
    const who = await stage.join(`Ned${tag}`); await who.look(3); await hour(stage, HOUR); await stand(who, 339, 361); await who.settle(500); await who.shot('notice-0-hint');
    await who.key('Digit1'); await who.lever('vigour', '', 0); await who.settle(200); await who.page.mouse.click(900, 300); await who.settle(300); await who.shot('notice-1-refused');
    await who.page.mouse.move(38, 148); await who.page.mouse.down(); await who.page.mouse.move(60, 400, { steps: 6 }); await who.page.mouse.move(38, 715, { steps: 8 }); await who.settle(200); await who.shot('chat-0-dragged'); await who.page.mouse.up(); await who.settle(300);
    await who.key('Enter'); await who.settle(500); await who.shot('chat-1-open'); await who.key('Escape');
  },
  /** The hearths of the union and of the inn: a key opens them, and raw meat and wood go on. */
  async hearths(stage) {
    const who = await stage.join(`Hea${tag}`); await who.look(4); await hour(stage, 14);
    for (const [name, space, x, y] of [['bob', 'space:bob_farmhouse', 9, 6], ['union', 'space:farmers_union_hall', 21, 13], ['inn', 'space:willow_inn', 19, 20]] as const) {
      await who.lever('bag', 'raw_pork', 4, 0); await who.lever('bag', 'wood', 4, 1); await who.lever('space', space, x, y); await who.settle(2500); await who.key('KeyW', 200); await who.settle(600); await who.key('KeyE'); await who.settle(900); await who.shot(`hearth-${name}-0`);
      const [load, fuel] = (process.env['HEARTH_CLICKS'] ?? '670,203;258,608').split(';').map(at => at.split(',').map(Number));
      await who.page.mouse.click(load![0]!, load![1]!); await who.settle(900); await who.page.mouse.click(fuel![0]!, fuel![1]!); await who.settle(1500); await who.shot(`hearth-${name}-1`);
      await stage.sleep(4000); say({ name, bag: (await look(who)).cells }); await who.shot(`hearth-${name}-2`); await who.key('Escape');
    }
  },
  /** Through the country house on foot: each open doorway once, so that every room comes out of the dark. */
  async house(stage) {
    const who = await stage.join(`Hou${tag}`); await who.look(3); await hour(stage, 14); await stage.sleep(6500);
    await who.lever('space', 'space:country_house', 26, 33); await who.settle(3000); await who.shot('house-0-entrance');
    const steps: readonly (readonly [string, number, number, string, number])[] = [
      ['1-great-hall', 22, 30, 'KeyA', 1800], ['2-library', 7, 25, 'KeyW', 2200], ['3-dining', 31, 31, 'KeyD', 1800], ['4-music', 40, 31, 'KeyD', 1800], ['5-winter-garden', 45, 28, 'KeyW', 2200],
    ];
    for (const [name, x, y, key, ms] of steps) {
      await who.lever('space', 'space:country_house', x, y); await who.settle(900); await who.shot(`house-${name}-door`); await who.key(key, ms); await who.settle(900); await who.shot(`house-${name}`);
      say({ name, at: await who.page.evaluate(`(() => { const p = window.__orchardOverworld.snapshot().player; return p && [p.spaceId, p.x / 256, p.y / 256]; })()`) });
    }
  },
  /** Food on the tables of the inn and of the union. */
  async food(stage) {
    const who = await stage.join(`Foo${tag}`); await who.look(4); await hour(stage, 14); await stage.sleep(6500);
    for (const [name, space, x, y] of [['union', 'space:farmers_union_hall', 15, 15], ['inn', 'space:willow_inn', 20, 27]] as const) {
      await who.lever('space', space, x, y); await who.settle(3000); await who.key('KeyW', 200); await who.settle(500); await who.shot(`food-${name}-0`);
      await who.key('KeyE'); await who.settle(500); await who.key('Enter'); await who.settle(500); await who.shot(`food-${name}-1-asked`); await who.key(name === 'union' ? 'Digit1' : 'Digit2'); await who.settle(900); await who.shot(`food-${name}-2-had`);
      say({ name, bag: (await look(who)).cells }); await who.settle(5000); await who.shot(`food-${name}-3-after`);
      if (name === 'union') { await who.key('KeyE'); await who.settle(500); await who.key('Enter'); await who.settle(500); await who.shot(`food-${name}-4-second`); await who.key('Escape'); await who.settle(400); }
    }
  },
  /** Over the ground of an older farm, which used to stop everybody. */
  async oldfarm(stage) {
    const who = await stage.join(`Old${tag}`); await who.look(3); await hour(stage, HOUR); await who.lever('home', `Old${tag}`, 372, 392); await stage.sleep(1500); const walked: unknown[] = [];
    await stand(who, 368, 394).catch(error => say(String(error))); await who.shot('farm-0'); for (let nth = 0; nth < 4; nth += 1) { await walk(who, 'KeyD', 900); const { x, y } = await look(who); walked.push([x.toFixed(1), y.toFixed(1)]); await who.shot(`farm-${nth + 1}`); } say({ walked });
  },
};
