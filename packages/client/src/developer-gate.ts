import type { DbConnection } from '@orchard/world-bindings';
import type { Game, installDeveloperMode } from './developer-mode.js';
import { canAdministerWorld } from '@orchard/sim';
import { developerModeEnabled } from '../../sim/src/developer-mode.js';

type Frame = ReturnType<typeof installDeveloperMode>;
type Entry = { start(game: Game, connection: DbConnection, location: { x: number; y: number; spaceId: number }): Frame };

/** Only the game knows this release's entry URL. It is outside the game module
 * graph, HTML preload list and service worker's static asset paths. */
async function fetchFrame(): Promise<Entry> {
  const path = '/developer/' + import.meta.env.VITE_PWA_BUILD_ID + '/frame.js';
  return import(/* @vite-ignore */ path);
}

export function editorShortcut(game: Game, load = fetchFrame): Frame {
  const listener = new AbortController();
  let frame: Frame | undefined, pending = false;
  function eligible(connection: DbConnection): boolean {
    const member = game.view().membership;
    return !listener.signal.aborted && game.connection() === connection && !!member && !member.blocked
      && member.revokedAt === undefined && canAdministerWorld(member.role)
      && developerModeEnabled(connection.db.spaceAdminFlag.spaceId.find(0)?.flagsJson);
  }
  async function enter(connection: DbConnection) {
    const view = game.view(), here = view.identityHex && view.players.get(view.identityHex);
    if (!here) return;
    const position = { x: here.x, y: here.y, spaceId: here.spaceId };
    pending = true;
    let admitted = false;
    try {
      await connection.callReducer('begin_developer_map', new Uint8Array());
      admitted = true;
      if (!eligible(connection)) return;
      game.suspend();
      const entry = await load();
      if (!eligible(connection)) return;
      frame = entry.start(game, connection, position);
      admitted = false; // the mounted frame now owns return to play
    } catch {
      if (admitted) game.notice('Could not open Developer Mode.');
    } finally {
      if (admitted) {
        try { await connection.callReducer('end_developer_mode', new Uint8Array()); }
        catch { if (game.connection() === connection) game.notice('Reconnect to return to play.'); }
      }
      pending = false;
    }
  }
  window.addEventListener('keydown', event => {
    if (event.code !== 'F4' || event.repeat || event.altKey || event.ctrlKey || event.metaKey
      || event.shiftKey || pending || frame?.active || !game.ready()) return;
    const connection = game.connection();
    if (!connection || !eligible(connection)) return;
    event.preventDefault(); event.stopImmediatePropagation();
    void enter(connection);
  }, { capture: true, signal: listener.signal });
  return {
    get active() { if (frame && !frame.active) frame = undefined; return pending || !!frame; },
    draw(...args) { frame?.draw(...args); },
    dispose() { listener.abort(); frame?.dispose(); },
  };
}
