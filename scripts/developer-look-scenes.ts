import { desk, type Editor } from './developer-mode-scenes.js';
import type { Stage } from './travel-connected.js';

/** Pictures of the pages of Developer Mode, for the owner to compare. Nothing is published.
 * LOOK_SIZES=2000x720,1280x720  LOOK_PAGES=talk,people  LOOK_NAME=before  LOOK_STYLE=a (`?desk=a` of the trial), LOOK_PUBLISH=1 for the window that sends a price */
type Steps = readonly (readonly [name: string, ...presses: string[]])[];
const PAGES: Readonly<Record<string, Steps>> = {
  map: [['look', 'map.job.look'], ['land', 'map.job.ground'], ['path', 'map.job.path'], ['height', 'map.job.height'], ['regions', 'map.job.regions'], ['check', 'map.job.check'], ['compare', 'map.job.compare'], ['layers', 'map.job.look', 'map.layers']],
  things: [['browser']],
  people: [['looks', 'people.job.looks'], ['place', 'people.job.place'], ['day', 'people.job.day'], ['check', 'people.job.check']],
  talk: [['talk', 'talk.job.talk'], ['answer', 'talk.choice.0|talk.sheet.answer.*'], ['letters', 'talk.job.letters'], ['shop', 'talk.job.shop'], ['quests', 'talk.job.quests'], ['try', 'talk.job.try'], ['check', 'talk.job.check']],
  quests: [['board', 'quest.job.board'], ['facts', 'quest.job.facts'], ['talk', 'quest.job.talk'], ['scenes', 'quest.job.scenes'], ['check', 'quest.job.check']],
  items: [['picture', 'item.job.picture'], ['facts', 'item.job.facts'], ['recipe', 'item.job.recipe'], ['found', 'item.job.found'], ['used', 'item.job.used'], ['check', 'item.job.check']],
  rooms: [['rooms']], names: [['all']],
  rules: [['shops', 'rules.job.shops'], ['enemies', 'rules.job.enemies'], ['numbers', 'rules.job.numbers']],
};
const sizes = (process.env['LOOK_SIZES'] ?? '2000x720,1280x720').split(',').map(size => size.split('x').map(Number) as [number, number]);
const pages = process.env['LOOK_PAGES']?.split(',') ?? Object.keys(PAGES), label = process.env['LOOK_NAME'] ?? 'desk';
/** `a|b.*`: the first of these that is on the page. */
async function first(ed: Editor, ids: string): Promise<string | null> {
  for (const id of ids.split('|')) { const found = id.endsWith('*') ? (await ed.parts(id.slice(0, -1)))[0]?.id : (await ed.part(id))?.id; if (found) return found; }
  return null;
}
async function walk(ed: Editor, name: (page: string, step: string) => string): Promise<void> {
  for (const page of pages) {
    const steps = PAGES[page]; if (!steps) continue;
    await ed.tool(page); await ed.who.settle(350);
    for (const [step, ...presses] of steps) {
      let missing = false;
      for (const id of presses) { const found = await first(ed, id); if (found) await ed.press(found); else { missing = true; console.log(`${page}: no ${id}`); break; } }
      if (missing) continue; await ed.who.settle(300); await ed.who.shot(name(page, step));
    }
    await ed.page.keyboard.press('Escape'); await ed.page.mouse.move(700, 14);
  }
}
export const DEVELOPER_LOOK_SCENES: Readonly<Record<string, (stage: Stage) => Promise<void>>> = {
  async deskLook(stage) {
    const { ed } = await desk(stage); await ed.who.light(12); await ed.page.setViewportSize({ width: sizes[0]![0], height: sizes[0]![1] });
    if (process.env['LOOK_STYLE']) await ed.page.evaluate(`history.replaceState(null, '', location.pathname + location.search + '&desk=${process.env['LOOK_STYLE']}')`);
    await ed.open(pages.some(page => page === 'map' || page === 'things')); await ed.who.settle(500);
    for (const [width, height] of sizes) { await ed.page.setViewportSize({ width, height }); await ed.who.settle(500); await walk(ed, (page, step) => `${label}-${width}-${page}-${step}`); }
    await ed.page.setViewportSize({ width: sizes[0]![0], height: sizes[0]![1] }); await ed.who.settle(300);
    // One price that nobody will publish, for the button and the window that sends it.
    if (!process.env['LOOK_PUBLISH']) return;
    await ed.tool('rules'); await ed.press('rules.job.shops'); const price = (await ed.parts('rules.price.')).find(({ id }) => id.endsWith('.more'));
    if (price) { await ed.press(price.id); await ed.who.settle(300); await ed.who.shot(`${label}-${sizes[0]![0]}-rules-changed`); await ed.press('studio.publish'); await ed.who.settle(500); await ed.who.shot(`${label}-${sizes[0]![0]}-publish`); if (await ed.part('rules.publish.before')) { await ed.press('rules.publish.before'); await ed.who.settle(400); await ed.who.shot(`${label}-${sizes[0]![0]}-changes-before`); } }
  },
};
