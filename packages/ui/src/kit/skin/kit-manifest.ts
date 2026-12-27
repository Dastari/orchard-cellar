import type { UiSkinEntry } from './manifest.js';
import { UI_ALCHEMY_PICTURES } from './alchemy-pictures.js';

/** The parts of the redrawn window kit: frames, titles, close controls, cards, wells, status strips, bars, buttons,
 * links and the large machine pictures (sources: `art/custom/ui-kit`). Keys read `part.style.state`; an animation
 * adds its frame number. */
function piece(id: string, size: readonly [number, number], slice: readonly [number, number, number, number] | null,
  groups: Readonly<Record<string, string | readonly [key: string, frames: number]>>, whole = false): Record<string, UiSkinEntry> {
  const entries: Record<string, UiSkinEntry> = {};
  for (const [group, value] of Object.entries(groups)) {
    const [key, frames] = typeof value === 'string' ? [value, 0] : value;
    for (let index = 0; index < Math.max(1, frames); index++) entries[frames ? `${key}.${index}` : key] = {
      asset: `ui_orchard_kit_${id}`, group, index, sizing: slice ? 'nine_slice' : 'fixed', size, ...(slice ? { slice } : {}), ...(whole ? { whole: true as const } : {}) };
  }
  return entries;
}
export const UI_KIT_PIECES: Readonly<Record<string, UiSkinEntry>> = {
  ...piece('frame_workshop', [88, 88], [20, 20, 20, 20], { base: 'frame.workshop' }, true),
  ...piece('frame_hearth', [82, 82], [17, 17, 17, 17], { base: 'frame.hearth', cold: 'frame.hearth.cold' }),
  ...piece('frame_cellar', [64, 64], [16, 16, 16, 16], { base: 'frame.cellar' }),
  ...piece('frame_crate', [72, 73], [20, 20, 20, 21], { base: 'frame.crate' }),
  ...piece('frame_book', [64, 133], [24, 24, 24, 24], { base: 'frame.book' }),
  ...piece('frame_notice', [76, 75], [22, 26, 22, 17], { base: 'frame.notice' }),
  ...piece('frame_letter', [56, 56], [20, 20, 20, 20], { base: 'frame.letter' }),
  ...piece('frame_arcane', [88, 88], [20, 20, 20, 20], { base: 'frame.arcane' }, true),
  ...piece('title_workshop', [30, 18], [10, 0, 10, 0], { base: 'title.workshop' }),
  ...piece('title_hearth', [36, 20], [14, 0, 14, 0], { base: 'title.hearth' }),
  ...piece('title_cellar', [32, 19], [10, 0, 10, 0], { base: 'title.cellar' }),
  ...piece('title_crate', [32, 17], [8, 0, 8, 0], { base: 'title.crate' }),
  ...piece('title_book', [28, 17], [9, 0, 9, 0], { base: 'title.book' }),
  ...piece('title_notice', [36, 23], [10, 0, 10, 0], { base: 'title.notice' }),
  ...piece('title_letter', [28, 17], [10, 0, 10, 0], { base: 'title.letter' }),
  ...piece('title_arcane', [36, 18], [13, 0, 13, 0], { base: 'title.arcane' }),
  ...piece('close', [16, 18], null, {
    workshop_idle: 'close.workshop.idle', workshop_hover: 'close.workshop.hover', workshop_pressed: 'close.workshop.pressed',
    hearth_idle: 'close.hearth.idle', hearth_hover: 'close.hearth.hover', hearth_pressed: 'close.hearth.pressed', cellar_idle: 'close.cellar.idle',
    cellar_hover: 'close.cellar.hover', cellar_pressed: 'close.cellar.pressed', crate_idle: 'close.crate.idle', crate_hover: 'close.crate.hover',
    crate_pressed: 'close.crate.pressed', book_idle: 'close.book.idle', book_hover: 'close.book.hover', book_pressed: 'close.book.pressed',
    notice_idle: 'close.notice.idle', notice_hover: 'close.notice.hover', notice_pressed: 'close.notice.pressed', letter_idle: 'close.letter.idle',
    letter_hover: 'close.letter.hover', letter_pressed: 'close.letter.pressed', arcane_idle: 'close.arcane.idle', arcane_hover: 'close.arcane.hover',
    arcane_pressed: 'close.arcane.pressed', glass_idle: 'close.glass.idle', glass_hover: 'close.glass.hover', glass_pressed: 'close.glass.pressed',
  }),
  ...piece('bar', [12, 5], [2, 0, 2, 0], {
    empty: 'bar.empty', work: 'bar.work', fuel: 'bar.fuel', heat: 'bar.heat', power: 'bar.power', water: 'bar.water', short: 'bar.short',
    ready: 'bar.ready', paused: 'bar.paused', needs: 'bar.needs', full: 'bar.full', trouble: 'bar.trouble', waiting: 'bar.waiting', off: 'bar.off',
  }),
  ...piece('bar_thin', [12, 4], [2, 0, 2, 0], {
    empty: 'thin.empty', work: 'thin.work', fuel: 'thin.fuel', heat: 'thin.heat', power: 'thin.power', water: 'thin.water', short: 'thin.short',
    ready: 'thin.ready', paused: 'thin.paused', needs: 'thin.needs', full: 'thin.full', trouble: 'thin.trouble', waiting: 'thin.waiting', off: 'thin.off',
  }),
  ...piece('card', [20, 20], [4, 4, 4, 4], {
    sunk_paper: 'card.sunk.paper', sunk_oak: 'card.sunk.oak', sunk_sack: 'card.sunk.sack', sunk_smoked: 'card.sunk.smoked', sunk_soot: 'card.sunk.soot',
    sunk_board: 'card.sunk.board', sunk_glass: 'card.sunk.glass', sunk_rune: 'card.sunk.rune', plank_paper: 'card.plank.paper', plank_oak: 'card.plank.oak',
    plank_sack: 'card.plank.sack', plank_smoked: 'card.plank.smoked', plank_soot: 'card.plank.soot', plank_board: 'card.plank.board',
    plank_glass: 'card.plank.glass', plank_rune: 'card.plank.rune', paper_light: 'card.paper.light', paper_dark: 'card.paper.dark',
    sunk_smoked_trouble: 'card.sunk.smoked.trouble', sunk_smoked_needs: 'card.sunk.smoked.needs', sunk_smoked_full: 'card.sunk.smoked.full',
    sunk_soot_trouble: 'card.sunk.soot.trouble', sunk_soot_needs: 'card.sunk.soot.needs', sunk_soot_full: 'card.sunk.soot.full',
    sunk_oak_trouble: 'card.sunk.oak.trouble', sunk_oak_needs: 'card.sunk.oak.needs', sunk_oak_full: 'card.sunk.oak.full',
    paper_working: 'card.paper.working', paper_trouble: 'card.paper.trouble', paper_needs: 'card.paper.needs', paper_ready: 'card.paper.ready',
  }),
  ...piece('well', [32, 32], [7, 7, 7, 8], { iron: 'well.iron', oak: 'well.oak', rune: 'well.rune', stone: 'well.stone', wood: 'well.wood' }),
  ...piece('strip', [36, 22], [19, 3, 3, 3], {
    working_dark: 'strip.working.dark', working_light: 'strip.working.light', ready_dark: 'strip.ready.dark', ready_light: 'strip.ready.light',
    off_dark: 'strip.off.dark', off_light: 'strip.off.light', paused_dark: 'strip.paused.dark', paused_light: 'strip.paused.light',
    needs_dark: 'strip.needs.dark', needs_light: 'strip.needs.light', full_dark: 'strip.full.dark', full_light: 'strip.full.light',
    trouble_dark: 'strip.trouble.dark', trouble_light: 'strip.trouble.light', locked_dark: 'strip.locked.dark', locked_light: 'strip.locked.light',
    waiting_dark: 'strip.waiting.dark', waiting_light: 'strip.waiting.light', refused_dark: 'strip.refused.dark', refused_light: 'strip.refused.light',
  }),
  ...piece('icon', [10, 10], null, {
    gear: 'icon.gear', check: 'icon.check', cross: 'icon.cross', lever: 'icon.lever', pause: 'icon.pause', warn: 'icon.warn', box: 'icon.box',
    wrench: 'icon.wrench', lock: 'icon.lock', hourglass: 'icon.hourglass', play: 'icon.play', stop: 'icon.stop', plus: 'icon.plus', minus: 'icon.minus',
    load: 'icon.load', collect: 'icon.collect', left: 'icon.left', right: 'icon.right', up: 'icon.up', down: 'icon.down', swap: 'icon.swap',
    list: 'icon.list', info: 'icon.info', bag: 'icon.bag', flame: 'icon.flame', drop: 'icon.drop', turn: 'icon.turn', heat: 'icon.heat',
    clock: 'icon.clock', dot: 'icon.dot', tools: 'icon.tools', search: 'icon.search', sort: 'icon.sort',
  }),
  ...piece('flame', [18, 22], null, {
    step0: ['flame.0', 4], step1: ['flame.1', 4], step2: ['flame.2', 4], step3: ['flame.3', 4], step4: ['flame.4', 4], step5: ['flame.5', 4],
    step6: ['flame.6', 4], step7: ['flame.7', 4], cold: 'flame.cold',
  }),
  ...piece('tag', [12, 11], [4, 0, 4, 0], {
    working: 'tag.working', ready: 'tag.ready', off: 'tag.off', paused: 'tag.paused', needs: 'tag.needs', full: 'tag.full', trouble: 'tag.trouble',
    locked: 'tag.locked', waiting: 'tag.waiting', refused: 'tag.refused', gold: 'tag.gold', blue: 'tag.blue',
  }),
  ...piece('round32', [16, 18], null, {
    peach_idle: 'round32.peach.idle', peach_pressed: 'round32.peach.pressed', peach_disabled: 'round32.peach.disabled', green_idle: 'round32.green.idle',
    green_pressed: 'round32.green.pressed', green_disabled: 'round32.green.disabled', red_idle: 'round32.red.idle', red_pressed: 'round32.red.pressed',
    red_disabled: 'round32.red.disabled', gold_idle: 'round32.gold.idle', gold_pressed: 'round32.gold.pressed', gold_disabled: 'round32.gold.disabled',
    blue_idle: 'round32.blue.idle', blue_pressed: 'round32.blue.pressed', blue_disabled: 'round32.blue.disabled',
  }),
  ...piece('round44', [22, 24], null, {
    peach_idle: 'round44.peach.idle', peach_pressed: 'round44.peach.pressed', peach_disabled: 'round44.peach.disabled', green_idle: 'round44.green.idle',
    green_pressed: 'round44.green.pressed', green_disabled: 'round44.green.disabled', red_idle: 'round44.red.idle', red_pressed: 'round44.red.pressed',
    red_disabled: 'round44.red.disabled', gold_idle: 'round44.gold.idle', gold_pressed: 'round44.gold.pressed', gold_disabled: 'round44.gold.disabled',
    blue_idle: 'round44.blue.idle', blue_pressed: 'round44.blue.pressed', blue_disabled: 'round44.blue.disabled',
  }),
  ...piece('link_arrow', [8, 20], null, { run: ['link.arrow.run', 4], empty: ['link.arrow.empty', 4], stopped: ['link.arrow.stopped', 4] }),
  ...piece('link_belt', [8, 20], null, { run: ['link.belt.run', 4], empty: ['link.belt.empty', 4], stopped: ['link.belt.stopped', 4] }),
  ...piece('link_pipe', [24, 20], null, { run: ['link.pipe.run', 4], empty: ['link.pipe.empty', 4], stopped: ['link.pipe.stopped', 4] }),
  ...piece('link_belt_bend', [20, 20], null, {
    run_es: ['link.belt.run.es', 4], run_se: ['link.belt.run.se', 4], run_en: ['link.belt.run.en', 4], run_ne: ['link.belt.run.ne', 4],
    empty_es: ['link.belt.empty.es', 4], empty_se: ['link.belt.empty.se', 4], empty_en: ['link.belt.empty.en', 4], empty_ne: ['link.belt.empty.ne', 4],
    stopped_es: ['link.belt.stopped.es', 4], stopped_se: ['link.belt.stopped.se', 4], stopped_en: ['link.belt.stopped.en', 4],
    stopped_ne: ['link.belt.stopped.ne', 4],
  }),
  ...piece('link_belt_upright', [20, 8], null, {
    run_n: ['link.belt.run.n', 4], run_s: ['link.belt.run.s', 4], empty_n: ['link.belt.empty.n', 4], empty_s: ['link.belt.empty.s', 4],
    stopped_n: ['link.belt.stopped.n', 4], stopped_s: ['link.belt.stopped.s', 4],
  }),
  ...piece('port', [17, 17], null, { belt_right: 'port.belt.right', belt_left: 'port.belt.left', pipe_right: 'port.pipe.right', pipe_left: 'port.pipe.left' }),
  ...piece('shaft', [8, 13], null, { stopped: ['shaft.stopped', 1], run: ['shaft.run', 4] }),
  ...piece('padlock_chain', [99, 30], null, { base: 'padlock' }),
  ...piece('seal', [11, 11], null, { base: 'seal' }),
  ...piece('button', [30, 16], [6, 6, 6, 7], {
    peach_idle: 'button.peach.idle', peach_pressed: 'button.peach.pressed', cream_idle: 'button.cream.idle', cream_pressed: 'button.cream.pressed',
    gold_idle: 'button.gold.idle', gold_pressed: 'button.gold.pressed', green_idle: 'button.green.idle', green_pressed: 'button.green.pressed',
    red_idle: 'button.red.idle', red_pressed: 'button.red.pressed', blue_idle: 'button.blue.idle', blue_pressed: 'button.blue.pressed', off: 'button.off',
    ring_gold_idle: 'button.ring.gold.idle', ring_gold_pressed: 'button.ring.gold.pressed', ring_white_idle: 'button.ring.white.idle',
    ring_white_pressed: 'button.ring.white.pressed',
  }),
  ...piece('tab', [20, 17], [5, 7, 5, 4], {
    paper_on: 'tab.paper.on', paper_off: 'tab.paper.off', oak_on: 'tab.oak.on', oak_off: 'tab.oak.off', sack_on: 'tab.sack.on', sack_off: 'tab.sack.off',
    smoked_on: 'tab.smoked.on', smoked_off: 'tab.smoked.off', soot_on: 'tab.soot.on', soot_off: 'tab.soot.off', board_on: 'tab.board.on',
    board_off: 'tab.board.off', glass_on: 'tab.glass.on', glass_off: 'tab.glass.off', rune_on: 'tab.rune.on', rune_off: 'tab.rune.off',
  }),
  ...piece('checkbox', [12, 12], null, { off: 'checkbox.off', on: 'checkbox.on', off_disabled: 'checkbox.off.disabled', on_disabled: 'checkbox.on.disabled' }),
  ...piece('scroll', [6, 16], [0, 3, 0, 3], { rail: 'scroll.rail', thumb: 'scroll.thumb' }),
  ...piece('scroll_flat', [16, 6], [3, 0, 3, 0], { rail: 'scroll_flat.rail', thumb: 'scroll_flat.thumb' }),
  ...piece('value', [12, 14], [3, 3, 3, 3], { base: 'value' }),
  ...piece('hero_furnace', [40, 80], null, { off: ['hero.furnace.off', 1], ember: ['hero.furnace.ember', 1], burn: ['hero.furnace.burn', 5] }),
  ...piece('hero_crucible', [80, 100], null, { idle: ['hero.crucible.idle', 1], run: ['hero.crucible.run', 8], done: ['hero.crucible.done', 1] }),
  ...piece('hero_forging', [100, 100], null, { empty: ['hero.forging.empty', 1], dark: ['hero.forging.dark', 1], red: ['hero.forging.red', 1], bright: ['hero.forging.bright', 1], strike_red: ['hero.forging.strike_red', 6], strike_bright: ['hero.forging.strike_bright', 6], done: ['hero.forging.done', 1] }),
  // The Alchemy Bench: the room, and every tool as it stands before it.
  ...piece('hero_alchemy_room', [98, 72], null, { base: ['hero.alchemy_room.base', 1] }),
  ...piece('hero_alchemy', [60, 72], null, Object.fromEntries(Object.entries(UI_ALCHEMY_PICTURES).map(([state, count]) => [state, [`hero.alchemy.${state}`, count] as [string, number]]))),
  ...piece('hero_campfire', [40, 80], null, { off: ['hero.campfire.off', 1], ember: ['hero.campfire.ember', 1], burn: ['hero.campfire.burn', 8] }),
  ...piece('hero_campfire_spit', [80, 80], null, { base: ['hero.campfire_spit.base', 1] }),
  ...piece('hero_cooking_fire', [64, 88], null, { off: ['hero.cooking_fire.off', 1], burn: ['hero.cooking_fire.burn', 8] }),
  ...piece('hero_press', [64, 64], null, {
    idle: ['hero.press.idle', 1], loaded: ['hero.press.loaded', 1], run: ['hero.press.run', 4], ready: ['hero.press.ready', 1],
    blocked: ['hero.press.blocked', 1],
  }),
  ...piece('hero_cask', [40, 64], null, { idle: ['hero.cask.idle', 1], loaded: ['hero.cask.loaded', 1], rest: ['hero.cask.rest', 4], ready: ['hero.cask.ready', 1] }),
  ...piece('hero_barrel', [40, 64], null, { idle: ['hero.barrel.idle', 1], loaded: ['hero.barrel.loaded', 1], rest: ['hero.barrel.rest', 1], ready: ['hero.barrel.ready', 1] }),
  ...piece('hero_workbench', [64, 64], null, { base: ['hero.workbench.base', 1] }),
  ...piece('hero_sawmill', [96, 88], null, { idle: ['hero.sawmill.idle', 1], run: ['hero.sawmill.run', 4], done: ['hero.sawmill.done', 1], blocked: ['hero.sawmill.blocked', 2] }),
  ...piece('hero_steam_engine', [32, 64], null, { idle: ['hero.steam_engine.idle', 1], run: ['hero.steam_engine.run', 4] }),
  ...piece('hero_boiler', [32, 64], null, { idle: ['hero.boiler.idle', 1], run: ['hero.boiler.run', 4] }),
  // The skill window: the workshop frame in oxblood and in blue steel, with the workshop's own title and close plaque.
  ...piece('frame_war', [88, 88], [20, 20, 20, 20], { base: 'frame.war' }, true),
  ...piece('title_workshop', [30, 18], [10, 0, 10, 0], { base: 'title.war' }),
  ...piece('close', [16, 18], null, { workshop_idle: 'close.war.idle', workshop_hover: 'close.war.hover', workshop_pressed: 'close.war.pressed' }),
  ...piece('frame_forge', [88, 88], [20, 20, 20, 20], { base: 'frame.forge' }, true),
  ...piece('title_workshop', [30, 18], [10, 0, 10, 0], { base: 'title.forge' }),
  ...piece('close', [16, 18], null, { workshop_idle: 'close.forge.idle', workshop_hover: 'close.forge.hover', workshop_pressed: 'close.forge.pressed' }),
  ...piece('card_skills', [20, 20], [4, 4, 4, 4], { sunk_war: 'card.sunk.war', plank_war: 'card.plank.war', sunk_forge: 'card.sunk.forge', plank_forge: 'card.plank.forge' }),
};
