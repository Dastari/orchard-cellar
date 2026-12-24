import type { DbConnection } from '@orchard/world-bindings';
import { installDeveloperMode, type Game } from '../packages/client/src/developer-mode.js';
import { openMap } from '../packages/studio/src/embedded/map.js';

/** Production starts only after the game has received the admission reducer's reply. */
export function start(game: Game, connection: DbConnection, position: { x: number; y: number; spaceId: number }) {
  return installDeveloperMode(game, { connection, position, openMap: host => openMap(host, true) });
}
