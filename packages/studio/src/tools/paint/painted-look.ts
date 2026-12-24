import { bringPictureImages } from '@orchard/engine/ground-pictures';
import { LiveForest } from '../../world-chunks/live-forest.js';
import type { StudioLiveAdapter } from '../../shell/studio-connection.js';
import { PaintedMap, painterThreads, type PaintedMapHost, type PictureShelf } from '../../world-chunks/painted-map.js';

/** Pictures of the island that all views of it share: mine, and the one of the players beside it. */
const shelf: PictureShelf = new Map();
/** The map as the game shows it, painted on this machine. Null where there are no threads to paint it: the map then shows its tiles. */
export const paintedLook = (count?: number) => (host: Pick<PaintedMapHost, 'changed'>): PaintedMap | null => {
  const threads = painterThreads(count); return threads === null ? null : new PaintedMap(threads, { ...host, bring: bringPictureImages }, shelf);
};

/** The painted forests of the live map. `live` is asked each time: the world may be reached later, or again. */
export const forestLook = (live: () => Pick<StudioLiveAdapter, 'terrainPicture'> | null | undefined) => (changed: () => void): LiveForest => new LiveForest({ changed, bring: bringPictureImages,
  load: async hash => { const read = live()?.terrainPicture?.(hash); if (read === undefined) throw new Error('not_connected'); return read; },
  // Colours exactly as painted, whatever the screen's profile.
  decode: bytes => createImageBitmap(new Blob([bytes.slice()], { type: 'image/png' }), { colorSpaceConversion: 'none' }) });
