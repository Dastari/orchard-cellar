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

/** Why the world does not let somebody to the desk now, in words. Null: it is about their rights, and those are not told here. */
export function deskRefusal(error: unknown): string | null {
  const said = error instanceof Error ? error.message : String(error);
  if (/developer_mode_unsafe/u.test(said)) return 'Developer Mode opens outdoors on the main island, away from enemies and on foot.';
  if (/developer_mode_busy/u.test(said)) return 'Finish your trade or jump, and close the game in other windows. Then press F4 again.';
  if (/combat_recovery|action_in_progress|stand_before_action|disembark_first/u.test(said)) return 'Stand still for a moment, then press F4 again.';
  return null;
}

export function editorShortcut(game: Game, load = fetchFrame): Frame & { ready(): boolean; open(): void } {
  const listener = new AbortController();
  let frame: Frame | undefined, pending = false, waiting: DbConnection | null = null;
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
    // The desk works on what is live; a draft that was tried lies on it as it was.
    game.tryContent?.(null);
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
    } catch (error) {
      const why = admitted ? 'Could not open Developer Mode.' : deskRefusal(error);
      if (why !== null) game.notice(why, admitted ? 'failure' : 'info');
    } finally {
      if (admitted) {
        try { await connection.callReducer('end_developer_mode', new Uint8Array()); }
        catch { if (game.connection() === connection) game.notice('Reconnect to return to play.'); }
      }
      pending = false;
    }
  }
  /** The connection on which this player may ask for the desk at all. */
  const allowed = (): DbConnection | null => {
    const connection = pending || frame?.active ? null : game.connection();
    return connection && eligible(connection) ? connection : null;
  };
  function ask(connection: DbConnection) {
    if (game.ready()) {
      const arrival = game.contentArrival?.() ?? null;
      if (arrival === null) { void enter(connection); return; }
      game.notice('What the world holds is still on its way. Developer Mode opens by itself when it is here.', 'info');
      if (waiting === connection) return;
      waiting = connection;
      void arrival.then(() => {
        if (waiting !== connection) return;
        waiting = null;
        if (allowed() === connection) ask(connection);
      });
    } else game.notice('Close what is open and wait until the land is there. Then try again.', 'info');
  }
  window.addEventListener('keydown', event => {
    if (event.code !== 'F4' || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const connection = allowed();
    if (!connection) return;
    event.preventDefault(); event.stopImmediatePropagation();
    ask(connection);
  }, { capture: true, signal: listener.signal });
  return {
    get active() { if (frame && !frame.active) frame = undefined; return pending || !!frame; },
    get covers() { return frame?.covers === true; },
    look: () => frame?.look() ?? null,
    /** The same as F4, for a button of the menu, which stands open while it asks. */
    ready: () => allowed() !== null,
    open: () => { const connection = allowed(); if (connection) ask(connection); },
    needsDraw: (width, height, scale, now) => frame ? frame.needsDraw(width, height, scale, now) : true,
    draw(...args) { frame?.draw(...args); },
    dispose() { listener.abort(); frame?.dispose(); },
  };
}
