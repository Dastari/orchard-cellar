import { ConnectionId, type Identity } from 'spacetimedb';
import { CAMP_NOTICE, CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION, campConnectionId } from '@orchard/sim';
import type { PlayerAppearanceSelection } from '@orchard/sim/appearance';
import { ensureOidcSession, localProfilesEnabled, oidcConfigured, readOidcSession } from '@orchard/auth';
import { DbConnection, tables } from '@orchard/world-bindings';
import { isOwnConnection, rememberOwnConnection } from '../camp-session.js';
import { ConnectionRecovery, recoveryTerminalFor, sdkConnectionFailureTerminal, type ConnectionRecoveryState, type RecoveryWait } from './connection-recovery.js';
import { WORLD_DATABASE, WORLD_HOST, worldTokenKey } from './world-address.js';

type SocketFactory = Parameters<ReturnType<typeof DbConnection.builder>['withWSFn']>[0];
type SocketArguments = Parameters<SocketFactory>[0];
type Socket = Awaited<ReturnType<SocketFactory>>;

function randomBits(): bigint {
  const words = crypto.getRandomValues(new Uint32Array(2));
  return BigInt(words[0]!) << 32n | BigInt(words[1]!);
}

/** Opens the world's socket under a connection number that waits at the camp (`waitsAtCamp`), so nobody enters the
 * world before a character is chosen. The SDK picks a number of its own and does not export its socket, so this is its
 * `openWebSocket` for uncompressed messages: each one begins with a compression byte, 0 for none. */
export async function openCampSocket(args: SocketArguments, random = randomBits): Promise<Socket> {
  const base = new URL(args.url.toString());
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  const address = new URL(`v1/database/${args.nameOrAddress}/subscribe`, base);
  if (args.authToken !== undefined && args.authToken !== '') {
    const tokenUrl = new URL('v1/identity/websocket-token', base);
    tokenUrl.protocol = base.protocol === 'wss:' ? 'https:' : 'http:';
    const response = await fetch(tokenUrl, { method: 'POST', headers: { Authorization: `Bearer ${args.authToken}` } });
    if (!response.ok) throw new Error(`Failed to verify token: ${response.status} ${response.statusText}`);
    address.searchParams.set('token', (await response.json() as { token: string }).token);
  }
  address.searchParams.set('compression', 'None');
  if (args.lightMode) address.searchParams.set('light', 'true');
  if (args.confirmedReads !== undefined) address.searchParams.set('confirmed', String(args.confirmedReads));
  address.searchParams.set('connection_id', new ConnectionId(campConnectionId(random())).toHexString());
  const socket = new WebSocket(address, args.wsProtocol);
  socket.binaryType = 'arraybuffer';
  return {
    get protocol() { return socket.protocol; },
    get readyState() { return socket.readyState; },
    set onclose(handler: (event: CloseEvent) => void) { socket.onclose = handler; },
    set onopen(handler: () => void) { socket.onopen = handler; },
    set onerror(handler: (event: ErrorEvent) => void) { socket.onerror = handler as (event: Event) => void; },
    set onmessage(handler: (message: { data: Uint8Array }) => void) {
      socket.onmessage = (event: MessageEvent<ArrayBuffer>) => {
        const bytes = new Uint8Array(event.data);
        if (bytes[0] !== 0) { socket.close(); return; }
        handler({ data: bytes.subarray(1) });
      };
    },
    send: (message: Uint8Array<ArrayBuffer>) => socket.send(message),
    close: () => socket.close(),
  } as Socket;
}

export type CampLooks = PlayerAppearanceSelection;
type CampViews = Pick<DbConnection['db'], 'ownCharacters' | 'ownCharacterAppearances' | 'ownCharacterSheets' | 'ownCharacterSkillTracks'>;
type RowsOf<Name extends keyof CampViews> = CampViews[Name] extends { iter(): Iterable<infer Row> } ? readonly Row[] : never;
export interface CampRows {
  readonly characters: RowsOf<'ownCharacters'>;
  readonly appearances: RowsOf<'ownCharacterAppearances'>;
  readonly sheets: RowsOf<'ownCharacterSheets'>;
  readonly skillTracks: RowsOf<'ownCharacterSkillTracks'>;
}
const NO_ROWS: CampRows = { characters: [], appearances: [], sheets: [], skillTracks: [] };
const TRAFFIC_INTERVAL_MS = 5_000;

/** The account's characters, without entering the world. */
export class CampConnection {
  rows: CampRows = NO_ROWS;
  /** True while the account plays on another device or in another tab. */
  elsewhere = false;
  error: string | null = null;
  private connection: DbConnection | null = null;
  private account: Identity | null = null;
  private readonly recovery: ConnectionRecovery;
  private watch: ReturnType<typeof setInterval> | undefined;
  private lastHeartbeatAt = 0;

  constructor(
    /** A local preview profile, or null for the signed-in account. */
    private readonly slot: string | null,
    private readonly onChanged: () => void,
    private readonly host = WORLD_HOST,
    private readonly database = WORLD_DATABASE,
  ) {
    this.recovery = new ConnectionRecovery({
      connect: (generation) => this.connect(generation),
      disconnect: () => this.release(),
      changed: (error) => { if (error !== undefined) this.error = error; this.onChanged(); },
      online: () => navigator.onLine !== false,
      visible: () => !document.hidden,
      socketClosed: () => this.connection?.isSocketClosed === true,
    });
  }

  /** Connects. Nothing is reported before, so the screens can be built round this object first. */
  start(): void {
    this.watch ??= setInterval(() => { this.heartbeat(); this.recovery.check(); }, 1_000);
    this.recovery.resume();
  }

  get state(): ConnectionRecoveryState { return this.recovery.state; }
  get waiting(): RecoveryWait | null { return this.recovery.waiting; }
  pause(): void { this.recovery.pause(); }
  resume(): void { this.recovery.resume(); this.lastHeartbeatAt = 0; this.heartbeat(); }
  retry(): void { this.recovery.retry(); }
  signedIn(): void { this.recovery.signedIn(); }
  dispose(): void { clearInterval(this.watch); this.recovery.stop(); }

  enter(number: number): Promise<void> { return this.call((world) => world.reducers.enterAsCharacter({ number })); }
  remove(number: number, typedName: string): Promise<void> { return this.call((world) => world.reducers.deleteCharacter({ number, typedName })); }
  restore(number: number): Promise<void> { return this.call((world) => world.reducers.restoreCharacter({ number })); }
  rename(number: number, displayName: string): Promise<void> { return this.call((world) => world.reducers.renameCharacter({ number, displayName })); }
  dress(number: number, looks: CampLooks): Promise<void> { return this.call((world) => world.reducers.setCharacterAppearance({ number, ...looks })); }
  create(displayName: string, looks: CampLooks): Promise<void> {
    return this.call((world) => world.reducers.createCharacter({ displayName, ...looks }));
  }

  private call(run: (connection: DbConnection) => Promise<unknown>): Promise<void> {
    const connection = this.connection;
    if (connection === null || this.recovery.state !== 'ready') return Promise.reject(new Error('disconnected'));
    return run(connection).then(() => undefined);
  }

  private async connect(generation: number): Promise<void> {
    const session = this.slot !== null ? null : oidcConfigured ? await ensureOidcSession() : readOidcSession();
    if (!this.recovery.isCurrent(generation)) return;
    if (this.slot === null && session === null) {
      this.recovery.fail(generation, 'authentication_required', true);
      return;
    }
    const tokenKey = this.slot === null || !localProfilesEnabled ? null : worldTokenKey(this.host, this.database, this.slot);
    const saved = session?.idToken ?? (tokenKey === null ? null : localStorage.getItem(tokenKey)) ?? undefined;
    this.connection = DbConnection.builder().withUri(this.host).withDatabaseName(this.database).withToken(saved)
      .withCompression('none').withWSFn((args) => openCampSocket(args))
      .onConnect(async (connection, account, token) => {
        if (!this.recovery.isCurrent(generation)) { connection.disconnect(); return; }
        if (this.account !== null && !this.account.isEqual(account)) {
          this.recovery.fail(generation, 'authentication_identity_changed', true);
          return;
        }
        this.account = account;
        if (tokenKey !== null && saved === undefined) localStorage.setItem(tokenKey, token);
        rememberOwnConnection(connection.connectionId.toHexString());
        try {
          await connection.reducers.acknowledgeInventoryProtocol({ version: CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION });
        } catch (error) {
          const message = error instanceof Error ? error.message : 'inventory_client_update_required';
          this.recovery.fail(generation, message, recoveryTerminalFor(message));
          return;
        }
        if (!this.recovery.isCurrent(generation)) return;
        this.subscribe(connection, generation);
      })
      .onConnectError((_context, error) => {
        this.recovery.fail(generation, error.message, sdkConnectionFailureTerminal(error)
          ?? /^authentication_|^unauthorized$|membership_required/.test(error.message));
      })
      .onDisconnect((_context, error) => {
        this.recovery.fail(generation, error?.message ?? 'disconnected', sdkConnectionFailureTerminal(error) ?? false);
      }).build();
  }

  private subscribe(connection: DbConnection, generation: number): void {
    const { db } = connection;
    let applied = false, queued = false;
    const refresh = (): void => {
      if (!applied || queued) return;
      // One change arrives as a delete and an insert, so read the rows once both are in.
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (this.connection !== connection || !this.recovery.isCurrent(generation)) return;
        this.read(connection);
        this.onChanged();
      });
    };
    for (const table of [db.ownCharacters, db.ownCharacterAppearances, db.ownCharacterSheets, db.ownCharacterSkillTracks, db.ownConnectionNotices]) {
      table.onInsert(refresh); table.onDelete(refresh);
    }
    for (const table of [db.ownCharacterAppearances, db.ownCharacterSkillTracks, db.ownConnectionNotices]) table.onUpdate(refresh);
    connection.subscriptionBuilder().onApplied(() => {
      if (!this.recovery.isCurrent(generation)) return;
      applied = true;
      this.read(connection);
      this.error = null;
      this.recovery.ready(generation);
    }).onError(() => { this.recovery.fail(generation, 'camp_subscription_failed'); }).subscribe([
      tables.ownCharacters, tables.ownCharacterAppearances, tables.ownCharacterSheets, tables.ownCharacterSkillTracks,
      tables.ownConnectionNotices,
    ]);
  }

  private read(connection: DbConnection): void {
    const { db } = connection;
    this.rows = {
      characters: [...db.ownCharacters.iter()], appearances: [...db.ownCharacterAppearances.iter()],
      sheets: [...db.ownCharacterSheets.iter()], skillTracks: [...db.ownCharacterSkillTracks.iter()],
    };
    this.elsewhere = [...db.ownConnectionNotices.iter()].some((notice) => notice.kind !== CAMP_NOTICE
      && !notice.connectionId.isEqual(connection.connectionId) && !isOwnConnection(notice.connectionId.toHexString()));
  }

  /** A quiet camp sends nothing by itself, so a small call shows that the world still answers. */
  private heartbeat(): void {
    const connection = this.connection;
    if (connection === null || this.recovery.state !== 'ready' || document.hidden || Date.now() - this.lastHeartbeatAt < TRAFFIC_INTERVAL_MS) return;
    this.lastHeartbeatAt = Date.now();
    const generation = this.recovery.generation;
    void connection.reducers.heartbeat({ active: false }).then(() => this.recovery.observedTraffic(generation), () => undefined);
  }

  private release(): void {
    const connection = this.connection;
    this.connection = null;
    connection?.disconnect();
  }
}
