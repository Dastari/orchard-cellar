/**
 * Proof pictures of the people, drawn with the figures the game itself uses:
 *
 *   npx tsx scripts/people/pictures.ts <folder> sheet            everybody, from three sides
 *   npx tsx scripts/people/pictures.ts <folder> strip <what> …   a film strip per work or act, one row a side
 *   npx tsx scripts/people/pictures.ts <folder> work|fights      a GIF of everybody at work, and of everybody fighting
 *   npx tsx scripts/people/pictures.ts <folder> poses <who>      every pose of one of them, to look for holes
 *
 * PEOPLE=<file> reads outfits from a file ({ name: outfit }) in place of the content.
 */
import { createCanvas, GifEncoder, ImageData, type Canvas } from '@napi-rs/canvas';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bootstrapContentRegistry, type Direction, type NpcContentDefinition, type NpcOutfitContentDefinition, type PersonWork } from '../../packages/sim/src/index.js';
import { actorPose, facesLeft, FIGURE_SIZE, footColumn, lookSheets, outfitLook, wardrobeArt, wardrobeFigures, type ActorMotion, type WardrobeLook } from '../../packages/ui/src/wardrobe/index.js';
import { drawArt, repositoryWardrobe } from '../../packages/ui/src/wardrobe/testing.js';
import { fightFrame, weaponSwing, type FightClip } from '../../packages/client/src/gameplay-people-fight.js';
import { personLife } from '../../packages/client/src/gameplay-people-life.js';

Object.assign(globalThis, { ImageData, document: { createElement: () => createCanvas(1, 1) } });
Object.assign(wardrobeArt, { source: await repositoryWardrobe() });
const wardrobe = await wardrobeArt.load(), registry = bootstrapContentRegistry();
const [folder = '.', what = 'sheet', ...rest] = process.argv.slice(2); mkdirSync(folder, { recursive: true });

interface Person { readonly name: string; readonly outfit: NpcOutfitContentDefinition; readonly npc?: NpcContentDefinition }
const people: Person[] = process.env.PEOPLE === undefined
  ? [...[...registry.npcs.values()].filter(npc => npc.outfit !== undefined && (npc.rounds !== undefined || npc.work !== undefined || npc.id.includes('guard'))).map(npc => ({ name: npc.displayName, outfit: npc.outfit!, npc })),
    ...[...registry.enemies.values()].filter(enemy => enemy.outfit !== undefined).map(enemy => ({ name: enemy.displayName, outfit: enemy.outfit! }))]
  : Object.entries(JSON.parse(readFileSync(process.env.PEOPLE, 'utf8')) as Record<string, NpcOutfitContentDefinition>).map(([name, outfit]) => ({ name, outfit }));

const CELL = 60, night = process.env.NIGHT !== undefined;
type Context = CanvasRenderingContext2D;
const drawn = new Map<string, Canvas>();
async function figure(context: Context, look: WardrobeLook, motion: ActorMotion, footX: number, footY: number, zoom: number): Promise<void> {
  const pose = actorPose(look, motion, wardrobe), key = `${JSON.stringify(look)}${pose.group}${pose.index}`; let probe = drawn.get(key);
  if (probe === undefined) {
    await Promise.all(lookSheets(look, wardrobe).flatMap(sheet => [wardrobeArt.request(sheet), wardrobeArt.request(sheet, 2)]));
    const made = wardrobeFigures.figure(look, pose); if (made === null) throw new Error(`No figure for ${pose.group}`);
    const canvas = createCanvas(FIGURE_SIZE * 2, FIGURE_SIZE * 2), target = canvas.getContext('2d') as unknown as Context;
    const once = () => drawArt(target, made.image, 0, 0, FIGURE_SIZE, FIGURE_SIZE, 0, 0, FIGURE_SIZE * 2, FIGURE_SIZE * 2);
    // The 2x picture is made when it is first asked for.
    once(); await new Promise(done => { setTimeout(done, 3); }); target.clearRect(0, 0, 128, 128); once(); drawn.set(key, probe = canvas);
  }
  const left = facesLeft(motion.facing), x = (footX - footColumn(left)) * zoom, y = (footY - 47) * zoom, side = FIGURE_SIZE * zoom;
  context.save(); if (left) { context.translate(2 * x + side, 0); context.scale(-1, 1); }
  context.imageSmoothingEnabled = false; context.drawImage(probe as unknown as CanvasImageSource, x, y, side, side); context.restore();
}
function page(columns: number, rows: number, zoom: number, cell = CELL): { canvas: Canvas; context: Context } {
  const canvas = createCanvas(columns * cell * zoom, rows * cell * zoom), context = canvas.getContext('2d') as unknown as Context;
  for (let y = 0; y < rows * cell / 8; y += 1) for (let x = 0; x < columns * cell / 8; x += 1) { context.fillStyle = (x + y) % 2 ? '#76a352' : '#7bab56'; context.fillRect(x * 8 * zoom, y * 8 * zoom, 8 * zoom, 8 * zoom); }
  return { canvas, context };
}
const dusk = (context: Context, width: number, height: number) => { if (!night) return; context.save(); context.globalCompositeOperation = 'multiply'; context.fillStyle = '#4a5590'; context.fillRect(0, 0, width, height); context.restore(); };
const label = (context: Context, text: string, x: number, y: number) => { context.font = 'bold 11px sans-serif'; context.fillStyle = '#10180c'; for (const [row, line] of text.split('\n').entries()) context.fillText(line, x, y + row * 13); };
const save = (name: string, canvas: Canvas) => { const file = join(folder, name); writeFileSync(file, canvas.toBuffer('image/png')); console.log(file); };
const sides: readonly Direction[] = ['down', 'right', 'up'];

if (what === 'sheet') {
  const zoom = 3, across = 3, { canvas, context } = page(across * 3, Math.ceil(people.length / across), zoom, 58);
  for (const [index, { name, outfit }] of people.entries()) for (const [side, facing] of sides.entries()) {
    const x = (index % across * 3 + side) * 58, y = Math.floor(index / across) * 58;
    await figure(context, outfitLook(outfit), { facing, moving: side === 1, frame: 1, hold: 'ready' }, x + 29, y + 50, zoom); if (side === 0) label(context, name.replaceAll('_', ' '), x * zoom + 6, y * zoom + 12);
  }
  dusk(context, canvas.width, canvas.height); save(night ? 'everybody-night.png' : 'everybody.png', canvas);
}
const COUNT = new Map((JSON.parse(readFileSync('packages/assets/wardrobe/catalogue.json', 'utf8')) as { layouts: string[][]; sheets: Record<string, { layout: number }> }).layouts[0]!.map(entry => [entry.split(':')[0]!, Number(entry.split(':')[1])]));
if (what === 'poses') { const only = new RegExp(rest[1] ?? '.');
  const person = people.find(({ name }) => name === rest[0])!, look = outfitLook(person.outfit), groups = [...wardrobe.sheets.get('base')!.groups].filter(([group]) => !/^fish_cast|^mount/.test(group) && only.test(group)), cells = groups.flatMap(([group]) => Array.from({ length: COUNT.get(group) ?? 1 }, (_, index) => ({ group, index })));
  const zoom = 2, across = 16, { canvas, context } = page(across, Math.ceil(cells.length / across), zoom, 48);
  await Promise.all(lookSheets(look, wardrobe).map(sheet => wardrobeArt.request(sheet)));
  for (const [index, pose] of cells.entries()) { const made = wardrobeFigures.figure(look, pose); if (made !== null) drawArt(context, made.image, 0, 0, FIGURE_SIZE, FIGURE_SIZE, (index % across * 48 - 8) * zoom, (Math.floor(index / across) * 48 - 5) * zoom, FIGURE_SIZE * zoom, FIGURE_SIZE * zoom); }
  save(`poses-${person.name}.png`, canvas);
}
const TOOL: Readonly<Record<PersonWork, string>> = { hammer: 'hammer_forge', chop: 'axe_felling', dig: 'pick_mattock', fork: 'pitchfork', stir: 'camp_ladle', write: 'field_book', carry: 'basket_fruit', feed: 'pail_wood', cast: 'rod_cane', guard: 'hunting_spear', practise: 'bow_long' };
if (what === 'strip') for (const act of rest) {
  const person = people[Number(process.env.WHO ?? 0)]!, works = act in TOOL, zoom = 2, steps = Number(process.env.STEPS ?? 24), { canvas, context } = page(steps / 1.5, 3 * 1.5, zoom, 40);
  const npc = { ...person.npc, outfit: person.outfit, work: works ? { act, tool: { piece: TOOL[act as PersonWork] } } : { act: 'guard' } } as unknown as NpcContentDefinition;
  for (const [side, facing] of sides.entries()) for (let step = 0; step < steps; step += 1) {
    const shown = personLife(npc, { activity: works ? 'work' : act, facing, moving: false, clock: step * Number(process.env.EVERY ?? 1) }, wardrobe)!;
    await figure(context, shown.look, shown.frame.motion, step * 26.6 + 14 + shown.frame.right, side * 60 + 48 + shown.frame.lower, zoom);
  }
  save(`strip-${act}.png`, canvas);
}
/** One loop, twelve pictures a second, four across. */
async function film(name: string, cells: readonly { readonly label: string; readonly draw: (context: Context, second: number, x: number, y: number, zoom: number) => Promise<void> }[], seconds: number, across: number): Promise<void> {
  const zoom = 2, rows = Math.ceil(cells.length / across), rate = 12, first = page(across, rows, zoom, 72), encoder = new GifEncoder(first.canvas.width, first.canvas.height, { repeat: 0, quality: 10 });
  for (let shot = 0; shot < seconds * rate; shot += 1) {
    const { canvas, context } = page(across, rows, zoom, 72);
    for (const [index, cell] of cells.entries()) { const x = index % across * 72, y = Math.floor(index / across) * 72; await cell.draw(context, shot / rate, x + 36, y + 58, zoom); label(context, cell.label, x * zoom + 6, y * zoom + 12); }
    dusk(context, canvas.width, canvas.height); encoder.addFrame(new Uint8Array(context.getImageData(0, 0, canvas.width, canvas.height).data.buffer), canvas.width, canvas.height, { delay: 1000 / rate });
  }
  const file = join(folder, name); writeFileSync(file, encoder.finish()); console.log(file);
}
if (what === 'work') await film('work.gif', people.filter(({ npc }) => npc?.work !== undefined).map(({ name, npc }, index) => ({ label: `${name.replaceAll('_', ' ')}\n${npc!.work!.act}`, draw: async (context, second, x, y, zoom) => {
  const shown = personLife(npc!, { activity: 'work', facing: (['right', 'down', 'left'] as const)[index % 3]!, moving: false, clock: Math.floor(second * 8) }, wardrobe)!; await figure(context, shown.look, shown.frame.motion, x + shown.frame.right, y + shown.frame.lower, zoom);
} })), 7.5, 5);
if (what === 'fights') {
  const clips: readonly (readonly [FightClip | 'hit' | 'yield' | 'fall' | 'run', number])[] = [['run', 1.2], ['blow', 1.6], ['hit', .4], ['guard', .8], ['rush', 1.4], ['call', 1.2], ['yield', 1.6]];
  await film('fights.gif', people.filter(({ npc }) => npc === undefined || /guard|captain|archer/.test(npc.id)).map(({ name, outfit }) => { const look = outfitLook(outfit), swing = weaponSwing(look, wardrobe), carry = wardrobe.held[look.held?.design ?? '']?.carry, shoots = carry === 'bow' || carry === 'crossbow' || carry === 'sling';
    return { label: name.replaceAll('_', ' '), draw: async (context, second, x, y, zoom) => {
      let time = second % clips.reduce((sum, [, length]) => sum + length, 0), index = 0; while (time >= clips[index]![1]) { time -= clips[index]![1]; index += 1; }
      const [clip, length] = clips[index]!, part = time / length, calm = { facing: 'right' as const, moving: clip === 'run', activity: 'alert', health: 10, clock: Math.floor(second * 8), hitAge: clip === 'hit' ? time : 9, downFor: 0 };
      const phase = part < .45 ? 'tell' as const : part < .65 ? 'act' as const : 'end' as const, progress = phase === 'tell' ? part / .45 : phase === 'act' ? (part - .45) / .2 : (part - .65) / .35;
      const fighting = clip === 'run' || clip === 'hit' || clip === 'yield' || clip === 'fall' ? undefined : { clip: clip === 'blow' && shoots ? carry === 'sling' ? 'throw' as const : 'shoot' as const : clip, phase, progress };
      const frame = fightFrame({ ...calm, ...(clip === 'yield' ? { health: 0, activity: 'gives_up', downFor: time } : {}), ...(fighting === undefined ? {} : { attack: fighting }) }, swing); if (frame === null) return;
      const { held, ...bare } = look; await figure(context, frame.disarmed ? bare : { ...bare, ...(held === undefined ? {} : { held }) }, frame.motion, x + frame.right, y + frame.lower, zoom);
    } }; }), clips.reduce((sum, [, length]) => sum + length, 0), 5);
}
