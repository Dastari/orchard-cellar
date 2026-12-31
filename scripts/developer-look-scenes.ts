import { desk, type Editor } from './developer-mode-scenes.js';
import type { Stage } from './travel-connected.js';

/** Pictures of every page and job of Developer Mode, to look at the whole of each. Nothing is published.
 * LOOK_SIZES=2000x720,1280x720  LOOK_PAGES=talk,people  LOOK_NAME=before  LOOK_PUBLISH=1 for the windows that send something */
type Steps = readonly (readonly [name: string, ...presses: string[]])[];
const PAGES: Readonly<Record<string, Steps>> = {
  map: [['look', 'map.job.look'], ...['ground', 'water', 'path', 'height', 'stairs', 'bridges', 'decks', 'houses', 'walls', 'things', 'regions', 'check', 'compare'].map(job => [job, `map.job.${job}`] as const), ['layers', 'map.job.look', 'map.layers'], ['sets', 'map.job.ground', 'map.sets.all'], ['house-parts', 'map.job.houses', 'map.house.mode.part'], ['house-ready', 'map.job.houses', 'map.house.mode.plan'], ['private', 'map.job.regions', 'map.region.tab.private'], ['private-new', 'private.new'], ['finder', 'map.job.look', 'studio.find']],
  things: [['browser'], ['placing', 'map.card.*oak*|map.card.*'], ['selected', '@thing'], ['footprint', 'map.thing.foot']],
  people: ['looks', 'place', 'day', 'walk', 'check'].map(job => [job, `people.job.${job}`] as const),
  talk: [['talk', 'talk.job.talk'], ['answer', 'talk.choice.0|talk.sheet.answer.*'], ['letters', 'talk.job.letters'], ['shop', 'talk.job.shop'], ['quests', 'talk.job.quests'], ['try', 'talk.job.try'], ['check', 'talk.job.check']],
  quests: ['board', 'facts', 'talk', 'scenes', 'try', 'check'].map(job => [job, `quest.job.${job}`] as const),
  items: ['picture', 'facts', 'recipe', 'found', 'used', 'check'].map(job => [job, `item.job.${job}`] as const),
  rooms: [...['rooms', 'outline', 'furniture', 'lamps', 'doors', 'check', 'private'].map(job => [job, `rooms.job.${job}`] as const), ['private-area', 'private.area.*']],
  names: ['all', 'people', 'creatures', 'items', 'places', 'regions', 'guilds', 'check'].map(job => [job, `names.job.${job}`] as const),
  rules: ['shops', 'loot', 'enemies', 'animals', 'crops', 'making', 'things', 'magic', 'growth', 'travel', 'numbers', 'places', 'more', 'elsewhere'].flatMap(job => [[job, `rules.job.${job}`] as const, ...(job === 'shops' || job === 'enemies' ? [[`${job}-all`, `rules.job.${job}`, 'rules.all'] as const] : [])]),
};
const sizes = (process.env['LOOK_SIZES'] ?? '2000x720,1280x720').split(',').map(size => size.split('x').map(Number) as [number, number]);
const pages = process.env['LOOK_PAGES']?.split(',') ?? Object.keys(PAGES), label = process.env['LOOK_NAME'] ?? 'desk';
/** `a|b.*|c.*oak*`: the first of these that is on the page. */
async function first(ed: Editor, ids: string): Promise<string | null> {
  for (const id of ids.split('|')) { const [start, word = ''] = id.split('*'), found = id.includes('*') ? (await ed.parts(start!)).find(part => part.id.includes(word))?.id : (await ed.part(id))?.id; if (found) return found; }
  return null;
}
/** Puts the chosen thing down and picks it up again; `undo` at the end of the page takes it back. */
async function pickUp(ed: Editor): Promise<boolean> {
  const land = await ed.part('map.stage'); if (!land) return false;
  const x = land.x + land.width * .45, y = land.y + land.height * .6;
  await ed.page.mouse.click(x, y); await ed.who.settle(200); await ed.press('map.job.look'); await ed.who.settle(150); await ed.page.mouse.click(x, y); await ed.who.settle(200);
  return Boolean(await ed.part('map.thing.foot'));
}
async function walk(ed: Editor, name: (page: string, step: string) => string): Promise<void> {
  for (const page of pages) {
    const steps = PAGES[page]; if (!steps) continue;
    await ed.tool(page); await ed.who.settle(350);
    for (const [step, ...presses] of steps) {
      let missing = false;
      for (const id of presses) { if (id === '@thing') { missing = !await pickUp(ed); if (missing) console.log(`${page}: nothing picked up`); continue; } const found = await first(ed, id); if (found) await ed.press(found); else { missing = true; console.log(`${page}: no ${id}`); break; } }
      if (missing) continue; await ed.who.settle(300); await ed.who.shot(name(page, step));
    }
    await ed.page.keyboard.press('Escape'); if (page === 'things' && steps.some(([, ...presses]) => presses.includes('@thing'))) { await ed.who.settle(150); await ed.press('studio.undo'); }
    await ed.page.mouse.move(700, 14);
  }
}
export const DEVELOPER_LOOK_SCENES: Readonly<Record<string, (stage: Stage) => Promise<void>>> = {
  async deskLook(stage) {
    const { ed } = await desk(stage); await ed.who.light(12); await ed.page.setViewportSize({ width: sizes[0]![0], height: sizes[0]![1] });
    await ed.open(pages.some(page => page === 'map' || page === 'things')); await ed.who.settle(500);
    for (const [width, height] of sizes) { await ed.page.setViewportSize({ width, height }); await ed.who.settle(500); await walk(ed, (page, step) => `${label}-${width}-${page}-${step}`); }
    await ed.page.setViewportSize({ width: sizes[0]![0], height: sizes[0]![1] }); await ed.who.settle(300);
    // One price that nobody will publish, for the button and the window that sends it.
    if (!process.env['LOOK_PUBLISH']) return;
    await ed.tool('rules'); await ed.press('rules.job.shops'); const price = (await ed.parts('rules.price.')).find(({ id }) => id.endsWith('.more'));
    if (price) { await ed.press(price.id); await ed.who.settle(300); await ed.who.shot(`${label}-${sizes[0]![0]}-rules-changed`); await ed.press('studio.publish'); await ed.who.settle(500); await ed.who.shot(`${label}-${sizes[0]![0]}-publish`); if (await ed.part('rules.publish.before')) { await ed.press('rules.publish.before'); await ed.who.settle(400); await ed.who.shot(`${label}-${sizes[0]![0]}-changes-before`); } }
  },
};
