import { litHexColor } from './overworld-art.js';
import { restoreSpriteTransform, saveSpriteTransform } from './painter-context.js';
import { receiverColor } from './receiver-frame-source.js';

/** A thrown knife, tip to the right, in half pixels: `o` line, `s` light steel, `d` dark steel, `r` red cord, `g` ring. */
const KNIFE = [
  '...oooooooo....',
  'ooorrosssssoo..',
  'ogorrrosssssso.',
  'ooorrodddddoo..',
  '...oooooooo....',
] as const;
const COLOURS: Readonly<Record<string, string>> = { o: '#1b1a2e', s: '#eef0ee', d: '#8b91a1', r: '#dc4a42', g: '#5c6179' };
/** Turns a second while it flies: a flat spin, seen from above. */
const TURNS_PER_FLIGHT = 3;

export interface KnifeFlight {
  readonly x: number; readonly y: number; readonly velocityX: number; readonly velocityY: number;
  /** 0 to 1. */
  readonly progress: number;
  /** It stands in the ground or in the target, tip first. */
  readonly stuck: boolean;
}
/** The angle of the knife. It leaves the hand and arrives tip first; what stands in the ground leans back towards the thrower. */
export function knifeAngle({ velocityX, velocityY, progress, stuck }: Pick<KnifeFlight, 'velocityX' | 'velocityY' | 'progress' | 'stuck'>): number {
  const way = Math.atan2(velocityY, velocityX); if (!stuck) return way + Math.round(Math.max(0, Math.min(1, progress)) * TURNS_PER_FLIGHT * 8) * Math.PI / 4;
  // Seen from the side the tip points into the ground, whichever way it flew.
  return Math.PI / 2 - Math.max(-1, Math.min(1, Math.cos(way))) * .7;
}
export function drawThrownKnife(context: CanvasRenderingContext2D, flight: KnifeFlight, cameraX: number, cameraY: number, zoom: number): void {
  const light = receiverColor(context), previous = context.fillStyle, saved = saveSpriteTransform(context, true);
  context.translate(Math.round((flight.x - cameraX) * zoom), Math.round((flight.y - cameraY) * zoom)); context.scale(zoom / 2, zoom / 2);
  if (flight.stuck) { context.fillStyle = litHexColor('#2c1b26', light); context.fillRect(-3, 0, 7, 2); }
  context.rotate(knifeAngle(flight));
  // In the ground the last third of the blade cannot be seen.
  const shown = flight.stuck ? 11 : KNIFE[0].length, left = flight.stuck ? -shown : -Math.round(shown / 2);
  KNIFE.forEach((row, y) => { for (let x = 0; x < shown; x += 1) { const colour = COLOURS[row[x]!]; if (colour === undefined) continue; context.fillStyle = litHexColor(colour, light); context.fillRect(left + x, y - 2, 1, 1); } });
  context.fillStyle = previous; restoreSpriteTransform(context, saved);
}
