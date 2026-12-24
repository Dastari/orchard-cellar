/** One painter in a thread of its own. It answers every order once and in turn; who asks decides what comes first (painted-map.ts). */
import { paintedImage } from '@orchard/engine/ground-pictures';
import { SquarePainter, type SquareSpot } from './square-painter.js';
import type { PainterOrder, PainterReply } from './painted-map.js';

declare const self: DedicatedWorkerGlobalScope;
const painter = new SquarePainter();

async function answer(order: PainterOrder): Promise<{ readonly reply: PainterReply; readonly give?: Transferable[] }> {
  const { kind } = order;
  if (kind === 'map') { painter.take(order.map); return { reply: { kind: 'ready' } }; }
  if (kind === 'tiles') { painter.change(order.change); return { reply: { kind: 'ready' } }; }
  if (kind === 'names') return { reply: { kind, round: order.round, names: order.spots.map((spot: SquareSpot) => painter.name(spot)) } };
  const painting = painter.paint(order.spot); if (painting === null) return { reply: { kind, round: order.round, spot: order.spot, painting: null } };
  const images = await Promise.all(painting.sheets.map(({ width, height, data }) => paintedImage(width, height, data)));
  return { reply: { kind, round: order.round, spot: order.spot, painting: { key: painting.key, picture: painting.picture, images } }, give: images };
}

let last: Promise<void> = Promise.resolve();
self.onmessage = (event: MessageEvent<PainterOrder>): void => {
  last = last.then(async () => {
    try { const { reply, give } = await answer(event.data); self.postMessage(reply, give ?? []); }
    catch (error) { self.postMessage({ kind: 'failed', order: event.data.kind, message: error instanceof Error ? error.message : String(error) } satisfies PainterReply); }
  });
};
