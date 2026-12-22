import { ConnectionId, Identity } from 'spacetimedb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CAMP_NOTICE, waitsAtCamp } from '@orchard/sim';
import { rememberOwnConnection } from '../camp-session.js';
import { CampConnection, openCampSocket } from './camp-connection.js';

const mocked = vi.hoisted(() => ({ build: vi.fn(), ensure: vi.fn() }));
vi.mock('@orchard/world-bindings', async original => ({ ...await original<object>(), DbConnection: { builder: () => mocked.build() } }));
vi.mock('@orchard/auth', () => ({ oidcConfigured: true, localProfilesEnabled: true, readOidcSession: () => null, ensureOidcSession: mocked.ensure }));

type Callback = (...args: never[]) => void;
class Table {
  rows: object[] = []; readonly heard: Callback[] = [];
  iter() { return this.rows; }
  onInsert(callback: Callback) { this.heard.push(callback); } onDelete(callback: Callback) { this.heard.push(callback); } onUpdate(callback: Callback) { this.heard.push(callback); }
  set(rows: object[]) { this.rows = rows; for (const callback of this.heard) callback(); }
}
const OWN = new ConnectionId(1n), OTHER = new ConnectionId(2n), account = new Identity(0xc200n << 240n | 7n);
function connection() {
  const tables = new Map<string, Table>(), on: Record<string, (...args: unknown[]) => unknown> = {}, subscription = { applied: () => undefined as void, failed: () => undefined as void };
  const table = (name: string) => tables.get(name) ?? tables.set(name, new Table()).get(name)!, reducer = () => vi.fn(async (args: object) => { void args; });
  const self = {
    token: undefined as string | undefined, table, on, subscription, connectionId: OWN, isSocketClosed: false, disconnect: vi.fn(), db: new Proxy({}, { get: (_, name) => table(String(name)) }),
    reducers: { acknowledgeInventoryProtocol: reducer(), enterAsCharacter: reducer(), deleteCharacter: reducer(), restoreCharacter: reducer(), renameCharacter: reducer(), setCharacterAppearance: reducer(), createCharacter: reducer(), heartbeat: reducer() },
    subscriptionBuilder: () => { const builder = { onApplied: (callback: () => void) => { subscription.applied = callback; return builder; }, onError: (callback: () => void) => { subscription.failed = callback; return builder; }, subscribe: vi.fn() }; return builder; },
    async open(identity = account) { await on['connect']!(self, identity, 'new-token'); await Promise.resolve(); subscription.applied(); },
  };
  const builder: Record<string, unknown> = { build: () => self, onConnect: (run: never) => { on['connect'] = run; return builder; }, onConnectError: (run: never) => { on['refused'] = run; return builder; }, onDisconnect: (run: never) => { on['lost'] = run; return builder; },
    withToken: (token: string | undefined) => { self.token = token; return builder; }, withWSFn: () => builder, withUri: () => builder, withDatabaseName: () => builder, withCompression: () => builder };
  mocked.build.mockReturnValueOnce(builder);
  return self;
}
const settle = async () => { for (let n = 0; n < 5; n += 1) await Promise.resolve(); };
let camps: CampConnection[] = [];
async function camp(slot: string | null = null) {
  const world = connection(), changed = vi.fn(), session = new CampConnection(slot, changed, 'ws://test', 'camp'); camps.push(session); expect(changed).not.toHaveBeenCalled(); session.start(); await settle(); return { world, changed, session };
}
beforeEach(() => {
  vi.useFakeTimers(); const values = new Map<string, string>(), storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } };
  vi.stubGlobal('sessionStorage', storage); vi.stubGlobal('localStorage', storage); vi.stubGlobal('navigator', { onLine: true }); vi.stubGlobal('document', { hidden: false });
  mocked.build.mockReset(); mocked.ensure.mockReset().mockResolvedValue({ subject: 'wren', idToken: 'account-token' });
});
afterEach(() => { for (const session of camps) session.dispose(); camps = []; vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('the camp\'s connection', () => {
  it('shows the characters without entering the world, after it has said which inventory it speaks', async () => {
    const { world, session, changed } = await camp(); expect(world.token).toBe('account-token');
    world.table('ownCharacters').rows = [{ number: 0, displayName: 'Wren' }]; await world.open();
    expect(session.state).toBe('ready'); expect(session.rows.characters).toHaveLength(1); expect(changed).toHaveBeenCalled();
    expect(world.reducers.acknowledgeInventoryProtocol).toHaveBeenCalledOnce(); expect(world.reducers.enterAsCharacter).not.toHaveBeenCalled();
    await session.enter(2); expect(world.reducers.enterAsCharacter).toHaveBeenCalledExactlyOnceWith({ number: 2 });
  });
  it('reads changed rows once for one change, and passes every wish on by number', async () => {
    const { world, session, changed } = await camp(); await world.open(); changed.mockClear();
    world.table('ownCharacters').set([{ number: 0, deletedAt: 5n }]); await settle(); expect(changed).toHaveBeenCalledOnce(); expect(session.rows.characters).toEqual([{ number: 0, deletedAt: 5n }]);
    const looks = { hairKind: 'a', shirtKind: 'b', pantsKind: 'c', shoesKind: 'd', hairColour: 'e', skin: 'f', eyes: 'g', beard: 'h' };
    await session.remove(1, 'Tam'); await session.restore(1); await session.rename(1, 'Ash'); await session.dress(1, looks); await session.create('Mara', looks);
    expect(world.reducers.deleteCharacter).toHaveBeenCalledWith({ number: 1, typedName: 'Tam' }); expect(world.reducers.restoreCharacter).toHaveBeenCalledWith({ number: 1 });
    expect(world.reducers.renameCharacter).toHaveBeenCalledWith({ number: 1, displayName: 'Ash' }); expect(world.reducers.setCharacterAppearance).toHaveBeenCalledWith({ number: 1, ...looks });
    expect(world.reducers.createCharacter).toHaveBeenCalledWith({ displayName: 'Mara', ...looks });
  });
  it('knows another device from this tab\'s own last connection and from other camps', async () => {
    const { world, session } = await camp(); await world.open(); const notices = world.table('ownConnectionNotices');
    notices.set([{ connectionId: OWN, kind: CAMP_NOTICE }, { connectionId: OTHER, kind: CAMP_NOTICE }]); await settle(); expect(session.elsewhere).toBe(false);
    notices.set([{ connectionId: OTHER, kind: 'motd' }]); await settle(); expect(session.elsewhere).toBe(true);
    rememberOwnConnection(OTHER.toHexString()); notices.set([{ connectionId: OTHER, kind: 'motd' }]); await settle(); expect(session.elsewhere).toBe(false);
  });
  it('tries again after a lost connection, and says how long it waits', async () => {
    const { world, session } = await camp(); await world.open(); const next = connection(); next.table('ownCharacters').rows = [{ number: 0 }];
    world.on['lost']!({}, new Error('gone')); expect(session.state).toBe('reconnecting'); expect(session.waiting!.until - session.waiting!.from).toBe(500);
    await expect(session.enter(0)).rejects.toThrow('disconnected');
    await vi.advanceTimersByTimeAsync(600); await next.open(); expect(session.state).toBe('ready'); expect(session.waiting).toBeNull(); expect(world.disconnect).toHaveBeenCalled();
  });
  it('asks to sign in again, or for a new version, and never tries those by itself', async () => {
    mocked.ensure.mockResolvedValueOnce(null); const signedOut = await camp(); expect(signedOut.session.state).toBe('sign-in-required');
    mocked.build.mockReset(); const old = await camp(); old.world.reducers.acknowledgeInventoryProtocol.mockRejectedValueOnce(new Error('inventory_client_update_required')); await old.world.open();
    expect(old.session.state).toBe('update-required'); await vi.advanceTimersByTimeAsync(60_000); expect(mocked.build).toHaveBeenCalledOnce();
  });
  it('keeps a local profile\'s own sign-in', async () => {
    const { world } = await camp('Mara'); expect(world.token).toBeUndefined(); expect(mocked.ensure).not.toHaveBeenCalled(); await world.open();
    const again = await camp('Mara'); expect(again.world.token).toBe('new-token');
  });
  it('opens its socket under a number that waits at the camp', async () => {
    const opened: string[] = []; vi.stubGlobal('WebSocket', class { constructor(address: URL) { opened.push(address.toString()); } });
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ token: 'short' }) })));
    await openCampSocket({ url: new URL('wss://test/'), nameOrAddress: 'camp', authToken: 'long', wsProtocol: 'v2.bsatn.spacetimedb', compression: 'none', lightMode: false } as never, () => 9n);
    const address = new URL(opened[0]!); expect(address.pathname).toBe('/v1/database/camp/subscribe'); expect(address.searchParams.get('token')).toBe('short');
    expect(waitsAtCamp(BigInt(`0x${address.searchParams.get('connection_id')}`))).toBe(true); expect(opened[0]).not.toContain('long');
  });
});
