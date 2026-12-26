import { litHexColor } from './overworld-art.js';
import { restoreSpriteTransform, saveSpriteTransform } from './painter-context.js';
import { receiverColor } from './receiver-frame-source.js';

/** Darts of a blowpipe, tip to the right, in half pixels. The tail tells them apart by its shape: a wedge, a ball of down, a fork. `o` line, `s` steel, `l` light, `m` middle. */
const BODY = ['', '', 'ooooo.', 'ssssso', 'ooooo.', '', ''] as const;
const PLAIN = { l: '#fffaf0', m: '#f8ebda', o: '#4e3848', rows: ['......', 'ooo...', 'olloo.', 'ommmmo', 'ommoo.', 'ooo...', '......'] };
const TAILS: Readonly<Record<string, { readonly rows: readonly string[]; readonly l: string; readonly m: string; readonly o: string }>> = {
  dart_plain: PLAIN, dart_waxed: PLAIN,
  dart_sleep: { l: '#c8e8fb', m: '#92c8ee', o: '#122244', rows: ['.ooo..', 'olllo.', 'ollllo', 'olmmmo', 'ommmmo', '.ommo.', '..oo..'] },
  dart_numbing: { l: '#fce6fe', m: '#ac70cb', o: '#311538', rows: ['..oo..', '.ollo.', 'olmmmo', '.olmo.', 'ommmmo', '.ommo.', '..oo..'] },
  dart_poison: { l: '#eaffb4', m: '#a8cc6a', o: '#081c10', rows: ['ooo...', 'ollloo', '.oollo', '...omo', '.oommo', 'ommmoo', 'ooo...'] },
};
const STEEL = '#b1c6de', LINE = '#15152b';
/** From the mouth of whoever blows down to the chest of whoever is hit, in pixels above the feet. */
const MOUTH = 13, CHEST = 9;

export interface DartFlight { readonly kind: string; readonly x: number; readonly y: number; readonly velocityX: number; readonly velocityY: number; /** 0 to 1. */ readonly progress: number }
export const isFlyingDart = (kind: string): boolean => TAILS[kind] !== undefined;
export function drawFlyingDart(context: CanvasRenderingContext2D, flight: DartFlight, cameraX: number, cameraY: number, zoom: number): void {
  const tail = TAILS[flight.kind]; if (tail === undefined) return;
  const light = receiverColor(context), previous = context.fillStyle, saved = saveSpriteTransform(context, true), done = Math.max(0, Math.min(1, flight.progress));
  const inks: Readonly<Record<string, string>> = { o: litHexColor(tail.o, light), l: litHexColor(tail.l, light), m: litHexColor(tail.m, light), s: litHexColor(STEEL, light) }, line = litHexColor(LINE, light);
  context.translate(Math.round((flight.x - cameraX) * zoom), Math.round((flight.y - (MOUTH + (CHEST - MOUTH) * done) - cameraY) * zoom)); context.scale(zoom / 2, zoom / 2);
  context.rotate(Math.atan2(flight.velocityY, flight.velocityX));
  tail.rows.forEach((row, y) => { for (let x = 0; x < row.length; x += 1) { const ink = inks[row[x]!]; if (ink !== undefined) { context.fillStyle = ink; context.fillRect(x - 6, y - 3, 1, 1); } } });
  BODY.forEach((row, y) => { for (let x = 0; x < row.length; x += 1) if (row[x] !== '.') { context.fillStyle = row[x] === 's' ? inks['s']! : line; context.fillRect(x, y - 3, 1, 1); } });
  context.fillStyle = previous; restoreSpriteTransform(context, saved);
}
