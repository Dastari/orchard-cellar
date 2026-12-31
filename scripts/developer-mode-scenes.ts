/* eslint-disable @typescript-eslint/no-explicit-any -- definitions are read by path */
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { bootstrapContentDefinitions } from '../packages/sim/src/index.js';
import { questSeals, sealQuest } from '../packages/sim/src/content/quest-letters.js';
import { readQuestFolder } from './quest-letters.js';
import type { Stage, Traveller } from './travel-connected.js';

/** Developer Mode in the disposable world, with one who edits and one who only plays. Times go to `developer-*.json`. */
const tag = Date.now().toString(36).slice(-4);
const look = 'window.__orchardOverworld.developer()';
interface Part { readonly id: string; readonly label: string; readonly x: number; readonly y: number; readonly width: number; readonly height: number }

/** Somebody at the desk. */
export class Editor {
  constructor(readonly who: Traveller) {}
  get page() { return this.who.page; }
  part(id: string): Promise<Part | null> { return this.page.evaluate(`(${look})?.parts.find(part => part.id === ${JSON.stringify(id)}) ?? null`); }
  parts(start = ''): Promise<readonly Part[]> { return this.page.evaluate(`((${look})?.parts ?? []).filter(part => part.id.startsWith(${JSON.stringify(start)}))`); }
  /** Presses F4 and gives the time until the page takes a press, and until the island is there. */
  async open(whole = true): Promise<{ readonly page: number; readonly settled: number; readonly answer: number }> {
    const start = Date.now(); await this.page.keyboard.press('F4');
    await this.who.until('desk-answer', `(${look}) !== null`, 40_000); const answer = Date.now() - start;
    await this.who.until('desk', `(${look})?.parts.some(part => part.id === 'studio.game')`, 40_000); const page = Date.now() - start;
    // The pages of rules, people and talk do not wait for the island.
    if (whole) await this.who.until('desk-settled', `(${look})?.settled === true`, 90_000); return { answer, page, settled: Date.now() - start };
  }
  async back(): Promise<number> {
    const start = Date.now(); await this.page.keyboard.press('F4');
    await this.who.until('play-again', `(${look}) === null && window.__orchardOverworld.connectionStatus().presentation === 'playing' && window.__orchardOverworld.diagnostics().chunks.readiness?.ready === true`, 60_000); return Date.now() - start;
  }
  async press(id: string): Promise<void> {
    await this.who.until(`part ${id}`, `(${look})?.parts.some(part => part.id === ${JSON.stringify(id)})`);
    const part = (await this.part(id))!; await this.page.mouse.move(part.x + part.width / 2, part.y + part.height / 2); await this.page.mouse.down(); await this.page.mouse.up(); await this.who.settle(60);
  }
  /** Goes to a tool, also when the strip is short and holds them behind one button. */
  async tool(id: string): Promise<void> {
    await this.who.until('strip', `(${look})?.parts.some(part => part.id === 'studio.game.tools' || part.id === 'studio.game.map')`);
    if (await this.part('studio.game.tools') && !await this.part('studio.game.map')) await this.press('studio.game.tools');
    await this.press(`studio.game.${id}`); await this.who.settle(150);
  }
  async type(id: string, words: string): Promise<void> { await this.press(id); await this.page.keyboard.press('Control+a'); await this.page.keyboard.type(words); await this.who.settle(450); }
}
/** The land lies there and has stayed so for a moment. */
const calm = `(() => { const { readiness, collision } = window.__orchardOverworld.diagnostics().chunks, now = performance.now(); if (!readiness?.ready || collision.missingChunks > 0) window.__calm = undefined; else window.__calm ??= now; return now - window.__calm > 1500; })()`;
/** A page with the switch on: `Ed` edits, `Vera` plays beside. */
export async function desk(stage: Stage): Promise<{ readonly ed: Editor; readonly vera: Traveller }> {
  const [one, vera] = await Promise.all([stage.join(`Ed${tag}`), stage.join(`Vera${tag}`)]);
  await one.lever('admin'); await stage.owner.world.connection.reducers.setDeveloperMode({ enabled: true });
  await one.until('switch', `window.__orchardOverworld.snapshot().membership?.role === 'admin'`); 
  // The land comes in twice at an arrival; F4 waits for the second time, as a hand does.
  await one.until('calm', calm, 60_000);
  return { ed: new Editor(one), vera };
}
/** What Vera's game knows of one thing now. */
const known = (id: string, path: string): string => `JSON.stringify(${JSON.stringify(path)}.split('.').reduce((inner, key) => inner?.[key], window.__orchardOverworld.snapshot().content.registry.definitions.get(${JSON.stringify(id)})) ?? null)`;
/** One change of one kind, as a hand does it. */
interface Job { readonly kind: string; readonly id: string; readonly path: string; readonly page: string; readonly change: (ed: Editor) => Promise<void> }
function jobs(): Job[] {
  const all = bootstrapContentDefinitions(), of = (kind: string, good: (entry: any) => boolean = () => true) => all.find(entry => entry.kind === kind && entry.retired !== true && good(entry)) as any;
  const rule = (kind: string, group: string, path: string, good?: (entry: any) => boolean): Job => { const { id } = of(kind, good); return { kind, id, path, page: 'rules', change: async ed => { await ed.tool('rules'); await ed.press(`rules.job.${group}`); await ed.type('rules.search', id); await ed.press(`rules.row.${id}`); await ed.press(`rules.fact.${path}.more`); } }; };
  const shop = of('shop', entry => entry.offers.length > 3), offer = shop.offers[0].item, loot = of('loot', entry => entry.groups[0].entries.length > 1), group = loot.groups[0], drop = group.entries[0];
  const items = new Set(all.filter(entry => entry.kind === 'item').map(entry => entry.id as string)), recipe = of('recipe', entry => items.has(entry.output.item) && entry.stationRequirement?.objectTag === 'station.workbench'), quest = of('quest'), room = of('space', entry => entry.roomPlan?.rooms.length > 0 && entry.roomPlan.rooms[0].wall !== undefined);
  const seller = async (ed: Editor) => { await ed.tool('rules'); await ed.press('rules.job.shops'); await ed.type('rules.search', shop.id); await ed.press(`rules.row.${shop.id}`); };
  return [
    { kind: 'item (price)', id: offer, path: 'economy.buy', page: 'rules', change: async ed => { await seller(ed); await ed.press(`rules.price.${offer}.more`); } },
    { kind: 'shop', id: shop.id, path: 'offers', page: 'rules', change: async ed => { await seller(ed); await ed.press(`rules.offer.${shop.offers[1].item}.up`); } },
    { kind: 'loot', id: loot.id, path: 'groups', page: 'rules', change: async ed => { await ed.tool('rules'); await ed.press('rules.job.loot'); await ed.type('rules.search', loot.id); await ed.press(`rules.row.${loot.id}`); await ed.press(`rules.loot.${group.id}.${drop.id}.weight.more`); } },
    { kind: 'npc', id: 'npc:farmer_bob', path: 'facing', page: 'people', change: async ed => { await ed.tool('people'); await ed.press('people.job.place'); const now = JSON.parse(await ed.page.evaluate(known('npc:farmer_bob', 'facing'))) as string | null; await ed.press(`people.facing.${now === 'left' ? 'right' : 'left'}`); } },
    { kind: 'npc (name)', id: 'npc:farmer_bob', path: 'displayName', page: 'names', change: async ed => { await ed.tool('names'); await ed.type('names.search', 'Bob'); await ed.press('names.row.npc:farmer_bob'); await ed.type('names.name', `Bob ${tag}`); } },
    { kind: 'dialogue', id: all.find(entry => entry.id === 'npc:farmer_bob' && entry.kind === 'npc' && entry.dialogue !== undefined) ? (of('npc', entry => entry.id === 'npc:farmer_bob').dialogue as string) : of('dialogue').id, path: 'nodes', page: 'talk', change: async ed => { await ed.tool('talk'); await ed.type('talk.body', `Good day to you ${tag}.`); } },
    { kind: 'recipe', id: recipe.id, path: 'output.count', page: 'item', change: async ed => { await ed.tool('items'); await ed.press('item.all'); await ed.type('item.pick.search', all.find(entry => entry.id === recipe.output.item)!.displayName); await ed.press(`item.pick.${recipe.output.item}`); await ed.press('item.job.recipe'); await ed.press('item.output.more'); } },
    { kind: 'quest', id: quest.id, path: 'title', page: 'quest', change: async ed => { await ed.tool('quests'); await ed.press('quest.shelf.all'); await ed.type('quest.pick.search', quest.title); await ed.press(`quest.pick.${quest.id}`); await ed.press('quest.job.facts'); await ed.type(`${quest.id}.title`, `${quest.title.slice(0, 20)} ${tag}`); } },
    { kind: 'space (room)', id: room.id, path: 'roomPlan.rooms.0', page: 'rooms', change: async ed => { await ed.tool('rooms'); await ed.press(`rooms.space.${room.id}`); await ed.press('rooms.job.outline'); await ed.press('rooms.wall.next'); await ed.press('rooms.floor.next'); } },
    rule('enemy', 'enemies', 'health'), rule('encounter', 'enemies', 'radiusTiles'), rule('creature', 'animals', 'wanderRadiusTiles'), rule('spawn', 'animals', 'packCount', entry => entry.packCount !== undefined), rule('crop', 'crops', 'harvestQuantity'), rule('resource', 'crops', 'health.initial'), rule('process', 'making', 'ticksPerUnit'), rule('machine', 'making', 'power.need', entry => entry.power?.need !== undefined), rule('upgrade', 'making', 'maximumRank', entry => entry.maximumRank !== undefined),
    rule('object', 'things', 'components.light.radiusTiles', entry => entry.components.light?.radiusTiles !== undefined), rule('spell', 'magic', 'cooldownTicks'), rule('effect', 'growth', 'durationTicks'), rule('balance', 'numbers', 'value', entry => entry.group !== 'travel' && typeof entry.value === 'number'), rule('place', 'places', 'radius'),
  ];
}

export const DEVELOPER_SCENES: Readonly<Record<string, (stage: Stage) => Promise<void>>> = {
  /** Paint through the desk. Check both the served revision and the saved terrain, including after F4. */
  async mapUndo(stage) {
    const { ed, vera } = await desk(stage);
    const read = async () => {
      // The harness caches the owner’s first map row. Re-read the authority after each change.
      const { revision, documentJson } = JSON.parse(await stage.owner.world.connection.procedures.readLiveMapPublicationBase({}));
      const document = JSON.parse(documentJson);
      return { revision, terrain: JSON.stringify(document.cells) };
    };
    const byHand = process.env['DEVELOPER_BY_HAND'] === 'yes', land = process.env['DEVELOPER_LAND'] === 'yes';
    if (!byHand) await ed.open();
    const initial = await read();
    console.log('Starting map ' + initial.revision);
    const seen = async (step: number) => {
      const revision = initial.revision + step;
      await vera.until('sees map ' + revision, `(() => { const { runtime, readiness } = window.__orchardOverworld.diagnostics().chunks; return readiness?.ready && runtime?.servingRevision === '0:${revision}' && !runtime.pendingRevision; })()`, land ? 900_000 : 180_000);
      const now = await read();
      if (now.revision !== revision || now.terrain === undefined) throw new Error('Wrong map received');
      console.log('Observer sees map ' + revision);
      return now.terrain;
    };
    if (!byHand) {
      await ed.press('map.job.ground');
      if (await ed.part('map.set.land-snow')) await ed.press('map.set.land-snow');
      else { await ed.press('map.sets.all'); await ed.press('map.sets.set.land-snow'); }
      await ed.press('map.land.tick.path');
      await ed.press('map.land.part.ground');
      await ed.press('map.land.choose.snow');
      await ed.who.shot('developer-land');
      await ed.press('map.stage'); await ed.who.settle(400); await ed.who.shot('developer-stroke');
      await ed.page.keyboard.press('Control+z'); await ed.who.settle(250);
      await ed.press('map.storey.deck');
      for (let i = 0; i < 4; i += 1) await ed.press('map.size.more');
      await ed.press('map.stage'); await ed.who.settle(300); await ed.who.shot('developer-deck');
      await ed.press('map.storey.ground'); await ed.who.shot('developer-below');
      await ed.page.keyboard.press('Control+z'); await ed.who.settle(250);
      if (!land) await ed.press('map.job.path');
      await ed.press('map.stage');
      await ed.press('studio.publish'); await ed.who.settle(1200); await ed.who.shot('developer-map-publish');
      await ed.press('map.publish.go');
      if (await ed.part('map.publish.anyway')) await ed.press('map.publish.anyway');
      if (land) {
        await ed.who.until('asks before repainting', `(${look})?.parts.some(part => part.id === 'map.look.compare')`, 120_000);
        if (await ed.part('map.look.yes')) throw new Error('No comparison yet');
        await ed.press('map.look.compare'); await ed.who.settle(1800); await ed.who.shot('developer-compare');
        await ed.press('map.look.yes'); await ed.who.settle(1200); await ed.press('map.publish.go');
        console.log('Approved a new look in the disposable world');
        await ed.who.until('repainted', `(${look})?.parts.some(part => part.id === 'map.news.undo' || part.id === 'map.publish.error')`, 900_000);
        if (await ed.part('map.publish.error')) { await ed.who.shot('developer-paint-refused'); throw new Error('Repaint refused'); }
      }
    }
    const painted = await seen(1);
    if (painted === initial.terrain) throw new Error('No terrain changed');
    if (!byHand) {
      await ed.who.until('published', `(${look})?.parts.some(part => part.id === 'map.news.undo')`, 60_000);
      await ed.who.shot('developer-map-undo');
    }
    for (const step of [2, 3, 4]) {
      if (!byHand) await ed.press('map.news.undo');
      if (await seen(step) !== (step === 3 ? painted : initial.terrain)) throw new Error('Wrong terrain after restore');
      if (byHand) continue;
      await ed.who.until('next restore', `(${look})?.parts.some(part => part.id === 'map.news.undo')`, 60_000);
      await ed.who.shot('developer-map-' + step);
    }
    if (byHand) return;
    // Whoever left has read it: the old message does not come back with them.
    await ed.who.settle(2000); await ed.back(); await ed.open(); await ed.who.shot('developer-map-back');
    if (await ed.part('map.news.undo')) throw new Error('The old message came back');
  },
  /** In and out three times. */
  async f4(stage) {
    const { ed } = await desk(stage), times: unknown[] = [];
    for (let turn = 0; turn < 3; turn += 1) { const open = await ed.open(); await ed.who.shot(`developer-f4-${turn}`); times.push({ ...open, back: await ed.back() }); await stage.sleep(400); }
    console.log(JSON.stringify(times)); await writeFile(join(stage.out, 'developer-f4.json'), JSON.stringify(times));
  },
  /** One change of each kind: from "Publish and return" to a second player who has it, and from "Undo it" to the same player who has the old one again. `DEVELOPER_KINDS` picks some by name. */
  async kinds(stage) {
    const only = process.env['DEVELOPER_KINDS']?.split(','), selected = jobs().filter(({ kind }) => !only || only.includes(kind));
    const quest = selected.find(job => job.kind === 'quest'), folder = process.env['QUEST_LETTERS_DIR'];
    if (quest && folder) {
      // A fresh local world has the public marks, but no letters to restore.
      const known = bootstrapContentDefinitions().find(entry => entry.id === quest.id);
      const written = (await readQuestFolder(folder)).find(entry => entry.id === quest.id);
      if (!written || known?.kind !== 'quest' || !questSeals(known).includes(sealQuest(written)!.letters.seal)) throw new Error('Quest letters do not match');
      await stage.keepLetters(JSON.stringify([{ kind: 'quest', json: JSON.stringify(written) }]));
    }
    if (process.env['DEVELOPER_BY_HAND'] === 'yes') {
      // Leave the other browser to the tester. Report only whether the observer saw each state.
      const observer = await stage.join(`Vera${tag}`);
      for (const job of selected) {
        const expression = known(job.id, job.path), original = await observer.page.evaluate(expression);
        console.log(`Watching ${job.kind}`);
        await observer.until('changed', `${expression} !== ${JSON.stringify(original)}`, 180_000);
        const changed = await observer.page.evaluate(expression);
        console.log('Observer sees publication');
        for (const [step, value] of [['undo', original], ['redo', changed], ['restore', original]]) {
          await observer.until(step, `${expression} === ${JSON.stringify(value)}`, 90_000);
          console.log('Observer sees ' + step);
        }
      }
      return;
    }
    const { ed, vera } = await desk(stage), rows: Record<string, unknown>[] = []; await ed.open(false);
    for (const job of selected) {
      const row: Record<string, unknown> = { kind: job.kind }; rows.push(row);
      try {
        const expression = known(job.id, job.path), was = await vera.page.evaluate(expression); if (await ed.page.evaluate(`(${look}) === null`)) row['open'] = (await ed.open(false)).page;
        await job.change(ed); await ed.press('studio.publish'); await ed.who.until('publishable', `(${look})?.parts.some(part => part.id === '${job.page}.publish.return')`); if (job.kind !== 'quest' && rows.length < 3) await ed.who.shot(`developer-publish-${rows.length}`);
        const sent = Date.now(); await ed.press(`${job.page}.publish.return`); await vera.until(`sees ${job.kind}`, `${expression} !== ${JSON.stringify(was)}`, 30_000); row['seen'] = Date.now() - sent; const changed = await vera.page.evaluate(expression);
        if (job.kind === 'space (room)') {
          const before = JSON.parse(was), after = JSON.parse(changed);
          if (before.floor === after.floor || before.wall === after.wall) throw new Error('Both room styles must change');
        }
        await ed.who.until('back in the game', `(${look}) === null`, 30_000); row['playing'] = Date.now() - sent; await ed.who.settle(300); row['open again'] = (await ed.open(false)).page;
        const undone = Date.now(); await ed.press(`${job.page}.news.undo`); await vera.until(`has ${job.kind} back`, `${expression} === ${JSON.stringify(was)}`, 30_000); row['undone'] = Date.now() - undone;
        const again = Date.now(); await ed.press(`${job.page}.news.undo`); await vera.until(`sees ${job.kind} again`, `${expression} === ${JSON.stringify(changed)}`, 30_000); row['redone'] = Date.now() - again;
        await ed.press(`${job.page}.news.undo`); await vera.until(`has original ${job.kind}`, `${expression} === ${JSON.stringify(was)}`, 30_000);
        await ed.press(`${job.page}.news.good`);
      } catch (error: unknown) {
        row['fault'] = error instanceof Error && error.message.endsWith('took too long') ? 'Timed out' : 'Check failed';
        if (job.kind !== 'quest') await ed.who.shot(`developer-fault-${job.kind.replaceAll(/[^a-z]/gu, '')}`);
      }
      console.log(JSON.stringify(row)); await writeFile(join(stage.out, 'developer-kinds.json'), JSON.stringify(rows, null, 1));
      if (row['fault']) throw new Error(`Could not verify ${job.kind}. Stopping before another change shares its draft.`);
    }
  },
  /** Two at once: Vera publishes while Ed still works on the same enemy. Ed's change stays, both are shown, and Ed's goes on top. */
  async conflict(stage) {
    const { ed, vera } = await desk(stage), enemy = jobs().find(({ kind }) => kind === 'enemy')!, expression = known(enemy.id, enemy.path), told: Record<string, unknown> = { before: await vera.page.evaluate(expression) };
    await ed.open(false); await enemy.change(ed); await enemy.change(ed);
    await vera.lever('admin'); await vera.until('switch', `window.__orchardOverworld.snapshot().membership?.role === 'admin'`); const other = new Editor(vera);
    await other.open(false); await enemy.change(other); await other.press('studio.publish'); await other.press('rules.publish.return'); await vera.until('back', `(${look}) === null`, 30_000); told['first'] = await vera.page.evaluate(expression);
    await ed.press('studio.publish'); await ed.who.until('both are shown', `(${look})?.parts.some(part => part.id === 'rules.publish.mine')`, 20_000); await ed.who.shot('developer-conflict'); await ed.press('rules.publish.mine');
    if (!await ed.part('rules.publish.return')) await ed.press('studio.publish'); await ed.press('rules.publish.return'); await vera.until('sees the second', `${expression} !== ${JSON.stringify(told['first'])}`, 30_000); told['second on top'] = await vera.page.evaluate(expression);
    console.log(JSON.stringify(told)); await writeFile(join(stage.out, 'developer-conflict.json'), JSON.stringify(told));
  },
  /** Presses the land all over what one sees and tells what answered, then goes from the first of each kind to its page. */
  async point(stage) {
    const { ed } = await desk(stage); await ed.open(); const land = (await ed.part('map.stage'))!, found = new Set<string>();
    const at = async (x: number, y: number) => { await ed.page.mouse.move(x, y); await ed.page.mouse.down(); await ed.page.mouse.up(); await ed.who.settle(120); const parts = await ed.parts('world.pointed'); return { name: parts.find(({ id }) => id === 'world.pointed')?.label ?? '', pages: parts.filter(({ id }) => /^world\.pointed\.\d/u.test(id)).map(({ label }) => label), open: parts.length > 0 }; };
    const rows: Record<string, unknown>[] = [];
    // Right of the window that opens, so that no press lands on it. Each is followed at once: an animal does not wait to be pressed a second time.
    for (let y = land.y + 100; y < land.y + land.height - 20; y += 32) for (let x = land.x + 490; x < land.x + land.width - 20; x += 32) {
      const { open, name, pages } = await at(x, y); if (!open || found.has(name + pages.join())) continue; found.add(name + pages.join()); const row: Record<string, unknown> = { name, pages }; rows.push(row); await ed.who.shot(`developer-point-${rows.length}`);
      if (pages.length > 0) { await ed.press('world.pointed.0'); await ed.who.settle(400); row['page'] = (await ed.parts('')).filter(({ id }) => id.startsWith('rules.') || id.startsWith('people.')).length > 0; await ed.who.shot(`developer-point-${rows.length}-page`); await ed.tool('map'); await ed.who.settle(300); await ed.who.shot(`developer-point-${rows.length}-back`); }
      console.log(JSON.stringify(row)); if (rows.length === 6) break;
    }
    await ed.who.shot('developer-point-end'); console.log(JSON.stringify(rows)); await writeFile(join(stage.out, 'developer-point.json'), JSON.stringify(rows, null, 1));
  },
  /** Pictures of the way: the menu, Bob pressed on the land, a page of rules, the window to publish, and the land again. */
  async pictures(stage) {
    const { ed } = await desk(stage); await ed.who.light(12); await ed.who.to(384, 381); await ed.who.settle(1500); const bob = await ed.who.until('bob', `(() => { const found = window.__orchardOverworld.snapshot().npcs.find(npc => npc.displayName === 'Farmer Bob' && npc.spaceId === 0); return found && { tileX: Math.floor(found.x / 256), tileY: Math.floor(found.y / 256) }; })()`).catch(() => null) as { readonly tileX: number; readonly tileY: number } | null;
    console.log(JSON.stringify(bob)); if (bob) await ed.who.to(bob.tileX, bob.tileY + 2); await ed.who.settle(2000); await ed.open(); await ed.who.settle(700); await ed.who.shot('developer-1-land');
    const land = await ed.part('map.stage'); if (land) for (const down of [64, 96, 48, 32, 80]) { await ed.page.mouse.move(land.x + land.width / 2, land.y + land.height / 2 - down); await ed.page.mouse.down(); await ed.page.mouse.up(); await ed.who.settle(200); if (await ed.part('world.pointed.0')) break; }
    await ed.who.shot('developer-2-pointed'); if (!await ed.part('studio.game.map')) { await ed.press('studio.game.tools'); await ed.who.shot('developer-3-tools'); }
    const enemy = jobs().find(({ kind }) => kind === 'enemy')!, shop = jobs().find(({ kind }) => kind === 'item (price)')!; await enemy.change(ed); await ed.who.shot('developer-4-enemy'); await shop.change(ed); await ed.who.shot('developer-5-shop'); await ed.press('studio.publish'); await ed.who.settle(200); await ed.who.shot('developer-6-publish');
    await ed.press('rules.publish.try'); await ed.who.until('trying', `(${look}) === null`, 30_000); await ed.who.settle(500); await ed.who.shot('developer-7-trying');
    await ed.open(); await ed.press('studio.publish'); await ed.press('rules.publish.return'); await ed.who.until('back', `(${look}) === null`, 30_000); await ed.open(); await ed.who.settle(300); await ed.who.shot('developer-8-undo'); await ed.press('rules.news.undo'); await ed.who.until('taken back', `(${look})?.parts.some(part => part.id === 'rules.news.good')`); await ed.tool('rules'); await ed.press('studio.live'); await ed.who.settle(300); await ed.who.shot('developer-9-before');
    await ed.back();
  },
  /** The same way with a finger: the button of the menu, the tools, and back. */
  async phone(stage) {
    await desk(stage); const phone = await stage.join(`Pip${tag}`, 'phone'); await phone.lever('admin'); await phone.until('switch', `window.__orchardOverworld.snapshot().membership?.role === 'admin'`); await phone.until('calm', calm, 60_000);
    // Where to tap, one after another: the gear, "Developer" in the menu, and "Change the world" there.
    const taps = (process.env['DEVELOPER_TAPS'] ?? '25,362;422,330;422,337').split(';').map(tap => tap.split(',').map(Number) as [number, number]);
    for (const [index, [x, y]] of taps.entries()) { await phone.page.touchscreen.tap(x, y); await phone.settle(900); await phone.shot(`developer-phone-tap-${index}`); }
    if (taps.length < 3) return;
    await phone.until('desk', `(${look})?.parts.some(part => part.id === 'studio.game')`, 40_000);
    const hand = new Editor(phone); await phone.settle(1500); await phone.shot('developer-phone-land'); await hand.tool('rules'); await phone.settle(300); await phone.shot('developer-phone-rules');
  },
};
