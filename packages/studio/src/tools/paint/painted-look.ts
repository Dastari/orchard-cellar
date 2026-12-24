import { bringPictureImages } from '@orchard/engine/ground-pictures';
import { PaintedMap, painterThreads, type PaintedMapHost, type PictureShelf } from '../../world-chunks/painted-map.js';

/** Pictures of the island that all views of it share: mine, and the one of the players beside it. */
const shelf: PictureShelf = new Map();
/** The map as the game shows it, painted on this machine. Null where there are no threads to paint it: the map then shows its tiles. */
export const paintedLook = (count?: number) => (host: Pick<PaintedMapHost, 'changed'>): PaintedMap | null => {
  const threads = painterThreads(count); return threads === null ? null : new PaintedMap(threads, { ...host, bring: bringPictureImages }, shelf);
};
