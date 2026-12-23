/** node art/custom/skill-window/bake-spells.mjs <art/hd folder of the art workshop> [spell or skill ids]
 * Bakes what the roads of magic need: the emblem of each skill (64 and 32 px, and a 16 px sprite made from the small one),
 * the sheet of all those sprites (`art/custom/magic-road-skills.png`, always whole; new emblems go at the end) and the picture of each spell at work, for the desktop and the phone. */
import console from 'node:console';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import process from 'node:process';
import { pathToFileURL, URL } from 'node:url';

const [shop, ...wanted] = process.argv.slice(2); if (!shop) throw new Error('Name the art/hd folder');
const from = file => import(pathToFileURL(`${shop}/families/${file}`));
const [{ draw }, { ICONS: roads }, ways, { SMALL }] = await Promise.all([from('icons/skills2/kit.mjs'), from('icons/skills2/magic-roads.mjs'), from('icons/skills2/magic-ways.mjs'), from('spellbook/small.mjs')]);
const ICONS = { ...roads, icon_skill_magic_ways_hearth: ways.hearthRecall, icon_skill_magic_ways_mark: ways.markRecall, icon_skill_magic_ways_blink: ways.blink, icon_skill_magic_ways_portal: ways.portal, icon_skill_magic_ways_recall: ways.recall };
const { createCanvas } = createRequire(import.meta.url)('@napi-rs/canvas');
const assets = new URL('../../../packages/assets/', import.meta.url), pictures = new URL('../../../packages/ui/public/ui/skills/', import.meta.url);
const picked = id => wanted.length === 0 || wanted.includes(id);
function save(file, width, height, data) {
  const canvas = createCanvas(width, height), context = canvas.getContext('2d'), image = context.createImageData(width, height);
  image.data.set(data); context.putImageData(image, 0, 0); writeFileSync(file, canvas.toBuffer('image/png')); console.log(file.pathname.split('/').at(-1), `${width}x${height}`);
}
const hex = (data, at) => `#${[0, 1, 2].map(k => data[at + k].toString(16).padStart(2, '0')).join('')}`;
const far = (a, b) => [1, 3, 5].reduce((sum, at) => sum + (parseInt(a.slice(at, at + 2), 16) - parseInt(b.slice(at, at + 2), 16)) ** 2, 0);
const LETTERS = '0123456789abcdef', bright = colour => [1, 3, 5].reduce((sum, at, k) => sum + parseInt(colour.slice(at, at + 2), 16) * [3, 6, 1][k], 0);
/** Every pixel takes the colour most of its four have, the brightest of equals; the rarest colours join their nearest. */
const SHEET = 'magic-road-skills.png', COLUMNS = 8, names = Object.keys(ICONS);
function sprite(name, small) {
  const place = names.indexOf(name);
  const pixels = Array.from({ length: 256 }, (_, index) => { const x = index % 16 * 2, y = Math.floor(index / 16) * 2, four = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => hex(small.data, ((y + b) * 32 + x + a) * 4));
    return four.sort((a, b) => four.filter(c => c === b).length - four.filter(c => c === a).length || bright(b) - bright(a))[0]; });
  const count = new Map(); for (const colour of pixels) count.set(colour, (count.get(colour) ?? 0) + 1);
  const keep = [...count].sort((a, b) => b[1] - a[1]).slice(0, 16).map(([colour]) => colour), near = colour => keep.reduce((best, other) => far(colour, other) < far(colour, best) ? other : best);
  return { name, category: 'ui', size: [16, 16], anchor: [8, 15], frames: { base: [Array.from({ length: 16 }, (_, y) => pixels.slice(y * 16, y * 16 + 16).map(colour => LETTERS[keep.indexOf(near(colour))]).join(''))] }, frameKinds: { base: 'state' },
    sourcePalette: Object.fromEntries(keep.map((colour, index) => [LETTERS[index], colour])), sourcePaletteMode: 'exact', approved: true,
    importedFrom: SHEET, sourcePath: `art/custom/${SHEET}`, sourceRegion: [place % COLUMNS * 16, Math.floor(place / COLUMNS) * 16, 16, 16],
    tags: ['ui.icon', 'ui.skill', `skill.${name.slice('icon_skill_'.length)}`, 'source.orchard_original'], placement: { layer: 'ui', builderAvailable: false } };
}
for (const [name, paint] of Object.entries(ICONS)) if (picked(name.slice('icon_skill_'.length))) {
  const big = draw(paint, 64), small = draw(paint, 32);
  save(new URL(`detail/icons/${name}.hd4.png`, assets), 64, 64, big.data); save(new URL(`detail/icons/${name}.hd2.png`, assets), 32, 32, small.data);
  writeFileSync(new URL(`ui/${name}.sprite.json`, assets), `${JSON.stringify(sprite(name, small), null, 2)}\n`);
}
const sheet = { width: COLUMNS * 16, height: Math.ceil(names.length / COLUMNS) * 16 }, painted = new Uint8ClampedArray(sheet.width * sheet.height * 4);
for (const name of names) {
  const { frames, sourcePalette, sourceRegion: [left, top] } = sprite(name, draw(ICONS[name], 32));
  frames.base[0].forEach((row, y) => [...row].forEach((letter, x) => painted.set([...[1, 3, 5].map(at => parseInt(sourcePalette[letter].slice(at, at + 2), 16)), 255], ((top + y) * sheet.width + left + x) * 4)));
}
save(new URL(`../${SHEET}`, import.meta.url), sheet.width, sheet.height, painted);
/** What the picture shows first when it is cut: the middle of the spell in the still. */
const FOCUS = { fire: [96, 56], kindle: [112, 60], flame_burst: [126, 62], flame_wall: [92, 58], spark: [110, 52], charge: [98, 62], thunderclap: [94, 58], thunderhead: [122, 46], rain: [100, 56], quicken_growth: [122, 60], frost_shard: [112, 54], root_snare: [106, 56],
  ice_path: [112, 58], harvest_moon: [62, 44], wisp: [98, 52], mend: [104, 56], ward: [92, 56], storm_ward: [94, 50], daybreak: [90, 52],
  hearth_recall: [96, 56], mark: [96, 56], recall: [96, 58], blink: [128, 56], portal: [112, 56] };
for (const [spell, [fx, fy]] of Object.entries(FOCUS)) if (picked(spell)) {
  const still = SMALL[spell]();
  for (const [size, w, h] of [['', 121, 68], ['-wide', 174, 55]]) {
    const x0 = Math.max(0, Math.min(still.width - w, Math.round(fx - w / 2))), y0 = Math.max(0, Math.min(still.height - h, Math.round(fy - h / 2))), data = new Uint8ClampedArray(w * h * 16);
    for (let y = 0; y < h * 2; y++) for (let x = 0; x < w * 2; x++) { const o = ((y0 + (y >> 1)) * still.width + x0 + (x >> 1)) * 4; data.set([still.data[o], still.data[o + 1], still.data[o + 2], 255], (y * w * 2 + x) * 4); }
    save(new URL(`scene-spell-${spell.replaceAll('_', '-')}${size}.png`, pictures), w * 2, h * 2, data);
  }
}
