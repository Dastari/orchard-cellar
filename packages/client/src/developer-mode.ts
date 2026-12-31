import { developerModeEnabled } from '../../sim/src/developer-mode.js';
import type { DbConnection } from '@orchard/world-bindings';
import type { DeveloperLook, MapHost, TalkHost, EmbeddedTool } from '@orchard/engine/developer-mode';
import { canAdministerWorld, TILE_SIZE_FIXED } from '@orchard/sim';
import type { OverworldView } from './net/overworld-connection.js';

interface TalkModule { openTalk(host: TalkHost): EmbeddedTool }
interface MapModule { openMap(host: MapHost<DbConnection>): Promise<EmbeddedTool> }
export interface Game {
  worldZoom(): number;
  canvas: HTMLCanvasElement;
  art: TalkHost['art'];
  dialogueAt: TalkHost['dialogueAt'];
  ready(): boolean;
  connection(): DbConnection | null;
  /** The tools read the rows of the content. Null: they are here. Else it resolves when they are, or the connection is gone. */
  contentArrival?(): Promise<void> | null;
  view(): OverworldView;
  suspend(): void;
  /** A draft on this screen only, or null for what is live. */
  tryContent?(draft: Parameters<NonNullable<MapHost<DbConnection>['tryContent']>>[0] | null): boolean;
  notice(words: string, kind?: 'info' | 'failure'): void;
}

// The merchant row carries the runtime slug. Studio indexes the full definition id.
export function merchantTalk(slug: string): string { return 'dialogue:' + slug; }

export function admin(view: Pick<OverworldView, 'membership'>): boolean {
  const member = view.membership;
  return !!member && !member.blocked && member.revokedAt === undefined && canAdministerWorld(member.role);
}

// The private Vite trial asks the same world for admission as a release.
export async function enterTrial(connection: Pick<DbConnection, 'callReducer'>, current: () => boolean,
  load: () => Promise<unknown>, map = false): Promise<void> {
  await connection.callReducer(map ? 'begin_developer_map' : 'begin_developer_mode', new Uint8Array());
  try {
    if (current()) await load();
  } catch (error) {
    await leaveTrial(connection);
    throw error;
  }
}
const leaveTrial = (connection: Pick<DbConnection, 'callReducer'>) =>
  connection.callReducer('end_developer_mode', new Uint8Array());

export function installDeveloperMode(game: Game, live?: MapModule & { connection: DbConnection; position: { x: number; y: number; spaceId: number } }) {
  const listeners = new AbortController(), { signal } = listeners;
  let session: DbConnection | null = null, editor: EmbeddedTool | null = null, closing = false, whole = false;
  function reset() {
    if (live) listeners.abort();
    editor?.dispose(); editor = null; session = null; closing = false; whole = false;
  }
  async function back() {
    if (!session || closing) return;
    const connection = session;
    closing = true;
    try {
      await leaveTrial(connection);
      if ([...connection.db.ownScene.iter()].some(({ tries }) => tries)) game.notice('You are trying a scene. F4 goes back to Studio.', 'info');
    }
    catch { game.notice('Could not return. Reconnect to the world.'); }
    finally { if (session === connection) reset(); }
  }
  async function open(connection: DbConnection, map: boolean) {
    const start = game.view(), here = live?.position ?? (start.identityHex && start.players.get(start.identityHex));
    if (!here) {
      if (live) { session = connection; await back(); }
      return;
    }
    const current = () => session === connection && game.connection() === connection && !signal.aborted;
    session = connection;
    if (!live) game.suspend();
    try {
      const mount = async () => {
        await game.contentArrival?.();
        if (!current()) return;
        const view = game.view(), content = view.content;
        if (!admin(view) || content.status !== 'ready' || content.source !== 'live' || !content.head) throw new Error('not_ready');
        if (map) {
          const path = '/__private-tools/map.js', role = view.membership?.role;
          if (role !== 'owner' && role !== 'admin') throw new Error('map_access_required');
          const { openMap }: MapModule = live ?? await import(/* @vite-ignore */ path);
          if (!current()) return;
          const tool = await openMap({
            canvas: game.canvas, art: game.art, connection, role, registry: content.registry,
            hash: content.head.contentHash, zoom: game.worldZoom(),
            at: { tileX: Math.floor(here.x / TILE_SIZE_FIXED), tileY: Math.floor(here.y / TILE_SIZE_FIXED) },
            current: () => current() && admin(game.view()), back: () => { void back(); },
            ...(game.tryContent ? { tryContent: draft => {
              if (!current() || !game.tryContent!(draft)) return false;
              void back().then(() => game.notice('You see your draft, nobody else does. Health, speed and what the world counts change when it is live. F4 goes back to it.', 'info'));
              return true;
            } } : {}),
          });
          if (current()) { editor = tool; whole = true; } else tool.dispose();
          return;
        }
        const path = '/__private-tools/talk.js';
        const { openTalk }: TalkModule = await import(/* @vite-ignore */ path);
        if (!current()) return;
        const distances = [...view.npcs].flatMap(npc => {
          const merchant = view.merchants.get(npc.id);
          if (!merchant || npc.spaceId !== here.spaceId) return [];
          return [{ name: npc.displayName, dialogue: merchantTalk(merchant.dialogueId), distance: Math.hypot(npc.x - here.x, npc.y - here.y) }];
        }).sort((a, b) => a.distance - b.distance);
        editor = openTalk({
          art: game.art, canvas: game.canvas, dialogueAt: event => {
            const slug = game.dialogueAt(event);
            return slug === undefined ? undefined : merchantTalk(slug);
          }, people: distances, head: content.head,
          rows: [...connection.db.runtimeContentDefinitions.iter()],
          publish: async request => {
            if (!current() || !admin(game.view())) throw new Error('access_changed');
            await connection.reducers.publishContentChangeSet(request);
          },
          live: () => {
            const state = game.view().content;
            return state.status === 'ready' && state.source === 'live' && state.head
              ? { revision: state.head.revision, dialogues: state.registry.dialogues } : null;
          },
          back: () => { void back(); },
        });
      };
      if (live) await mount();
      else await enterTrial(connection, current, mount, map);
    } catch {
      if (live) { await back(); game.notice('Could not open Developer Mode.'); }
      else if (current()) { reset(); game.notice('Cannot edit here. Check your rights and stand safely ashore.'); }
    }
  }

  window.addEventListener('keydown', event => {
    if (event.code === 'F4' && !event.altKey && !event.ctrlKey && !event.metaKey && (!event.shiftKey || import.meta.env.VITE_DEVELOPER_MAP === 'true')) {
      if (!session && (live || !game.ready() || !admin(game.view()))) return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (event.repeat) return;
      if (session) { editor?.back(); return; }
      const connection = game.connection();
      if (connection) {
        const trying = [...connection.db.ownScene.iter()].some(({ tries }) => tries);
        void open(connection, event.shiftKey || (trying && import.meta.env.VITE_DEVELOPER_MAP === 'true'));
      }
    } else if (session && event.target !== editor?.input) {
      event.stopImmediatePropagation();
      if (editor?.key(event)) event.preventDefault();
    }
  }, { capture: true, signal });
  for (const type of ['down', 'up', 'move', 'cancel'] as const) {
    window.addEventListener(`pointer${type}` as const, event => {
      if (!session) return;
      event.stopImmediatePropagation(); event.preventDefault();
      if (!closing) editor?.pointer(type, event);
    }, { capture: true, signal });
  }
  window.addEventListener('wheel', event => {
    if (!session) return;
    event.stopImmediatePropagation(); event.preventDefault();
    editor?.wheel(event);
  }, { capture: true, passive: false, signal });
  for (const type of ['keyup', 'click', 'contextmenu'] as const) {
    window.addEventListener(type, event => {
      if (session) {
        if (event instanceof KeyboardEvent) editor?.keyUp?.(event);
        event.stopImmediatePropagation(); event.preventDefault();
      }
    }, { capture: true, passive: false, signal });
  }
  if (live) void open(live.connection, true);
  return {
    get active() {
      if (session && session !== game.connection()) reset();
      if (session && editor && (!admin(game.view()) || (live && !developerModeEnabled(session.db.spaceAdminFlag.spaceId.find(0)?.flagsJson)))) void back();
      return session !== null;
    },
    /** The desk fills the screen, so the world behind it need not be drawn. The talk of the first trial stands over the world. */
    get covers() { return whole; },
    look: (): DeveloperLook | null => editor?.look?.() ?? null,
    needsDraw(width: number, height: number, scale: number, now?: number): boolean {
      return editor ? (editor.needsDraw?.(width, height, scale, now) ?? true) : true;
    },
    draw(context: CanvasRenderingContext2D, width: number, height: number, scale: number, now?: number) {
      editor?.draw(context, width, height, scale, now);
    },
    dispose() { listeners.abort(); if (session) void back(); reset(); },
  };
}
