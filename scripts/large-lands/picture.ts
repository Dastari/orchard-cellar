/**
 * Paints a drafted map with the real painters of the game and puts the pictures together, without a game running.
 *   npx tsx scripts/large-lands/picture.ts <map.json> <out.png> <x0,y0,x1,y1 in tiles of the map> [pixels a tile, 8] [--night] [--jobs 3]
 * Ground, cliffs, sea and forest, and with `stand.ts` before it also what stands on the map, each thing in the first drawing of its movement. Everything is drawn from north to south by the map row it stands on, so that high
 * ground covers what is behind it and a tree in front of a cliff covers the cliff.
 */
import { fork } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage as loadPicture, type Canvas, type Image } from '@napi-rs/canvas';
import { compileMapDocument, parseMapDocumentV3, terrainDocumentForMapV3 } from '@orchard/sim';
import { TERRAIN_PICTURE_SQUARE as SQUARE } from '@orchard/sim/terrain-pictures';
import { terrainArrayForMapDocument } from '@orchard/engine/editor-terrain';
import { DEEP_SEA_COLOR } from '@orchard/engine/ground-pictures';
import { groundPicture, groundSquareReader, paintGround } from '@orchard/engine/map-painting/ground-pictures';
import { paintSea, seaPicture, seaSquareReader } from '@orchard/engine/map-painting/sea-pictures';
import { wallPainter, wallPicture, wallSquareReader } from '@orchard/engine/map-painting/wall-pictures';
import { woodPainter, woodPicture, woodSquareReader } from '@orchard/engine/map-painting/wood-pictures';
import { wallStrips } from '../../packages/engine/src/wall-pictures.js';
import { woodKinds, woodSets } from '../ground-pictures/forest.js';

const args = process.argv.slice(2).filter((arg) => !arg.startsWith('--')), jobsAt = process.argv.indexOf('--jobs'), jobs = jobsAt < 0 ? 3 : Number(process.argv[jobsAt + 1]), part = process.argv.indexOf('--part');
const [mapFile, outFile, boxText, sizeText = '8'] = args, [x0, y0, x1, y1] = boxText!.split(',').map(Number) as [number, number, number, number], tile = Number(sizeText);
type Drawn = { readonly sheet: Canvas | Image; readonly sx: number; readonly sy: number; readonly sw: number; readonly sh: number; readonly x: number; readonly y: number; readonly w: number; readonly h: number; /** The map row its south edge stands on, and what lies over what within one row. */ readonly row: number; readonly over: number };
const canvasOf = (width: number, height: number, data: Uint8ClampedArray): Canvas => { const canvas = createCanvas(width, height), context = canvas.getContext('2d'), pixels = context.createImageData(width, height); pixels.data.set(data); context.putImageData(pixels, 0, 0); return canvas; };
const NONE = (width: number, height: number) => ({ hash: '0'.repeat(64), byteLength: 1, width, height });

interface Sprite { readonly size: readonly [number, number]; readonly anchor: readonly [number, number]; readonly frames: Readonly<Record<string, readonly unknown[]>> }
const ASSETS = fileURLToPath(new URL('../../packages/assets/', import.meta.url));
/** The drawing of a thing as the painters left it; no build is needed. */
async function pictureOf(asset: string): Promise<{ readonly image: Image; readonly sprite: Sprite } | null> {
  const file = `${ASSETS}props/${asset}.sprite.json`; if (!existsSync(file)) return null;
  const sprite = JSON.parse(readFileSync(file, 'utf8')) as Sprite & { readonly sourcePath?: string }; const sheet = sprite.sourcePath?.endsWith('.hd2.png') === true ? sprite.sourcePath.replace(/^packages\/assets\//u, '') : null;
  return sheet === null || !existsSync(`${ASSETS}${sheet}`) ? null : { image: await loadPicture(`${ASSETS}${sheet}`), sprite };
}

/** Everything between two rows of the screen. */
async function paint(rowFrom: number, rowTo: number): Promise<Canvas> {
  const spent: Record<string, number> = {}; const timed = <T>(what: string, work: () => T): T => { const cpu = process.cpuUsage(), out = work(), { user, system } = process.cpuUsage(cpu); spent[what] = (spent[what] ?? 0) + (user + system) / 1e6; return out; };
  const document = timed('read', () => parseMapDocumentV3(readFileSync(mapFile!, 'utf8'))), flat = terrainDocumentForMapV3(document), terrain = timed('terrain', () => terrainArrayForMapDocument(flat, compileMapDocument(flat), document)), drawn: Drawn[] = [];
  const ground = timed('readers', () => groundSquareReader(terrain, true)), walls = wallSquareReader(terrain), paintWalls = wallPainter(terrain), sea = seaSquareReader(terrain, true), wood = woodSquareReader(terrain), woods = woodPainter(await woodSets(woodKinds(terrain))), roofs = new Map<string, Canvas>();
  const level = (x: number, y: number): number => x < 0 || y < 0 || x >= terrain.width || y >= terrain.height ? 0 : terrain.elevations[y * terrain.width + x]!, highest = terrain.elevations.reduce((most, own) => Math.max(most, own), 0);
  const left = Math.floor(x0 / SQUARE), right = Math.floor((x1 - 1) / SQUARE), upper = Math.floor(rowFrom / SQUARE);
  for (let squareX = left; squareX <= right; squareX += 1) {
    for (let squareY = upper; squareY <= Math.floor((rowTo + highest) / SQUARE); squareY += 1) {
      const square = timed('ground read', () => ground(squareX, squareY)); if (square === null) continue;
      const painted = timed('ground', () => paintGround(square)), sheet = canvasOf(painted.width, painted.height, painted.data), { pieces, density } = groundPicture(square, painted, NONE(painted.width, painted.height));
      for (const piece of pieces) for (let j = 0; j < piece.h; j += 1) for (let i = 0; i < piece.w; i += 1) {
        const x = squareX * SQUARE + piece.x + i, y = squareY * SQUARE + piece.y + j, up = Math.max(0, level(x, y));
        drawn.push({ sheet, sx: (piece.sheetX + i) * density, sy: (piece.sheetY + j) * density, sw: density, sh: density, x, y: y - up, w: 1, h: 1, row: y + 1, over: 0 });
      }
    }
    for (let squareY = upper; squareY <= Math.floor((rowTo + 14) / SQUARE); squareY += 1) {
      const water = sea(squareX, squareY), shown = water === null ? null : timed('sea', () => paintSea(water));
      if (shown !== null) { const { density, pieces } = seaPicture(water!, shown, [NONE(shown.sea.width, shown.sea.height), ...(shown.shore === null ? [] : [NONE(shown.shore.width, shown.shore.height)])]), sheet = canvasOf(shown.sea.width, shown.sea.height, shown.sea.data); for (const piece of pieces) if (piece.layer === 'sea') drawn.push({ sheet, sx: piece.sheetX * density, sy: piece.sheetY * density, sw: piece.w * density, sh: piece.h * density, x: squareX * SQUARE + piece.x, y: squareY * SQUARE + piece.y, w: piece.w, h: piece.h, row: -1e6, over: 0 }); }
      const cliff = walls(squareX, squareY), rock = cliff === null ? null : timed('walls', () => paintWalls(cliff));
      if (rock !== null) { const picture = wallPicture(cliff!, rock, NONE(rock.width, rock.height)), sheet = canvasOf(rock.width, rock.height, rock.data), scale = picture.density / 16; for (const strip of wallStrips(picture)) drawn.push({ sheet, sx: strip.sourceX * scale, sy: strip.sourceY * scale, sw: strip.width * scale, sh: strip.height * scale, x: strip.left / 16, y: strip.top / 16, w: strip.width / 16, h: strip.height / 16, row: strip.footY / 16 + (strip.layer === 'cap' || strip.layer === 'stand' ? strip.level : strip.level - 1), over: strip.layer === 'stand' ? 4 : strip.layer === 'fall' ? 1.9 : 1 + strip.order / 100 }); }
      const trees = wood(squareX, squareY), forest = trees === null ? null : timed('wood', () => woods.square(trees));
      if (forest !== null) {
        const own = forest.height === 0 ? null : canvasOf(forest.width, forest.height, forest.data), kinds = [...new Set(forest.pieces.flatMap(({ roof }) => roof ?? []))].sort();
        for (const kind of kinds) if (!roofs.has(kind)) { const picture = woods.roof(kind); roofs.set(kind, canvasOf(picture.width, picture.height, picture.data)); }
        const picture = woodPicture(trees!, forest, own === null ? null : NONE(forest.width, forest.height), Object.fromEntries(kinds.map((kind) => [kind, NONE(roofs.get(kind)!.width, roofs.get(kind)!.height)]))), sheets = [...(own === null ? [] : [own]), ...kinds.map((kind) => roofs.get(kind)!)];
        if (picture !== null) for (const piece of picture.pieces) {
          const from = { sheet: sheets[piece.image ?? 0]!, sx: piece.sheetX * picture.density, sw: piece.w * picture.density, x: squareX * SQUARE + piece.x, w: piece.w }, y = squareY * SQUARE + piece.y;
          // The shade lies on the ground, row by row; a tree stands in one place.
          if (piece.layer === 'foot') for (let j = 0; j < piece.h; j += 1) drawn.push({ ...from, sy: (piece.sheetY + j) * picture.density, sh: picture.density, y: y + j, h: 1, row: y + j + 1 + piece.level, over: 2 });
          else drawn.push({ ...from, sy: piece.sheetY * picture.density, sh: piece.h * picture.density, y, h: piece.h, row: squareY * SQUARE + (piece.foot ?? 0) / picture.density + piece.level + 1, over: 3 });
        }
      }
    }
  }
  const kinds = new Map(document.prefabs.map((prefab) => [prefab.id, prefab.placements[0]!])), sheets = new Map<string, { readonly image: Image; readonly sprite: Sprite } | null>();
  for (const { prefabId, tileX, tileY, elevation, layer } of document.objects) {
    if (tileX < x0 - 9 || tileX > x1 + 9 || tileY - elevation < rowFrom - 1 || tileY - elevation > rowTo + 17) continue;
    const { assetName, visual } = kinds.get(prefabId)!; let own = sheets.get(assetName);
    if (own === undefined) { own = await pictureOf(assetName); sheets.set(assetName, own); if (own === null) console.log(`no picture for ${assetName}`); } if (own === null) continue;
    // All drawings of all groups stand in one row, at twice the size.
    const { size: [w, h], anchor: [ax, ay], frames } = own.sprite; let at = 0; for (const [name, list] of Object.entries(frames)) { if (name === visual.name) break; at += list.length; } if (visual.kind === 'variant') at += visual.frameIndex ?? 0;
    drawn.push({ sheet: own.image, sx: at * w * 2, sy: 0, sw: w * 2, sh: h * 2, x: tileX + (8 - ax) / 16, y: tileY + 1 - elevation - ay / 16, w: w / 16, h: h / 16, row: tileY + 1, over: layer === 'ground' ? 2.5 : 3.5 });
  }
  if (process.argv.includes('--times')) console.log(Object.entries(spent).map(([what, seconds]) => `${what} ${seconds.toFixed(1)}`).join(' · '));
  drawn.sort((a, b) => a.row - b.row || a.over - b.over);
  const canvas = createCanvas((x1 - x0) * tile, (rowTo - rowFrom) * tile), context = canvas.getContext('2d'); context.fillStyle = DEEP_SEA_COLOR; context.fillRect(0, 0, canvas.width, canvas.height); context.imageSmoothingEnabled = tile < 32;
  // A hair over each edge, or the seams between tiles show when the picture is made smaller.
  for (const { sheet, sx, sy, sw, sh, x, y, w, h } of drawn) { const l = Math.round((x - x0) * tile), t = Math.round((y - rowFrom) * tile); context.drawImage(sheet, sx, sy, sw, sh, l, t, Math.round((x + w - x0) * tile) - l, Math.round((y + h - rowFrom) * tile) - t); }
  return canvas;
}

if (part >= 0) { const [from, to] = process.argv[part + 1]!.split(',').map(Number) as [number, number]; process.send!({ from, data: (await paint(from, to)).toBuffer('image/png') }, () => process.exit(0)); }
else {
  const { loadImage } = await import('@napi-rs/canvas'), rows = Math.ceil((y1 - y0) / jobs / SQUARE) * SQUARE, whole = createCanvas((x1 - x0) * tile, (y1 - y0) * tile), context = whole.getContext('2d');
  await Promise.all(Array.from({ length: Math.ceil((y1 - y0) / rows) }, (_, n) => new Promise<void>((done, fail) => {
    const from = y0 + n * rows, to = Math.min(y1, from + rows), child = fork(fileURLToPath(import.meta.url), [...args, ...(process.argv.includes('--times') ? ['--times'] : []), '--part', `${from},${to}`], { stdio: 'inherit', serialization: 'advanced' }); let came = false;
    child.on('message', (message) => { came = true; const { data } = message as { data: Uint8Array }; void loadImage(Buffer.from(data)).then((image) => { context.drawImage(image, 0, (from - y0) * tile); done(); }, fail); });
    child.on('exit', (code) => { if (!came) fail(new Error(`painter of rows ${from} ended with ${code}`)); });
  })));
  if (process.argv.includes('--night')) { context.globalCompositeOperation = 'multiply'; context.fillStyle = '#39456f'; context.fillRect(0, 0, whole.width, whole.height); }
  writeFileSync(outFile!, whole.toBuffer('image/png')); console.log(`${outFile} ${whole.width}x${whole.height}`);
}
