import { afterEach, describe, expect, it, vi } from 'vitest';
import { BinaryWriter } from 'spacetimedb';
import { DbConnection } from '@orchard/world-bindings';
import { SDK_INVALID_SERVER_MESSAGE, sdkConnectionFailureTerminal } from './connection-recovery.js';

/**
 * Pins Orchard's reconnect classification to the installed SpacetimeDB SDK (2.19.0), not a mock: the real
 * `DbConnection` runs over an in-memory socket supplied through the public `withWSFn` builder hook.
 */
const V2_PROTOCOL = 'v2.bsatn.spacetimedb';
const V3_PROTOCOL = 'v3.bsatn.spacetimedb';

class MemorySocket {
  protocol = '';
  readyState = 0;
  readonly unbound = (): void => undefined;
  onopen: () => void = this.unbound;
  onmessage: (message: { data: Uint8Array }) => void = () => undefined;
  onclose: (event: CloseEvent) => void = () => undefined;
  onerror: (event: ErrorEvent) => void = () => undefined;
  send(): void { /* client messages are not inspected here */ }
  close(): void { this.readyState = 3; }
  open(protocol: string): void { this.protocol = protocol; this.readyState = 1; this.onopen(); }
  receive(bytes: Uint8Array): void { this.onmessage({ data: bytes }); }
  drop(code: number): void { this.readyState = 3; this.onclose({ code, reason: '' } as CloseEvent); }
}

/** A v2 `ServerMessage::InitialConnection` (variant 0: identity u256, connection id u128, token string). */
function initialConnection(): Uint8Array {
  const writer = new BinaryWriter(64);
  writer.writeU8(0);
  writer.writeU256(1n);
  writer.writeU128(2n);
  writer.writeString('issued-token');
  return writer.getBuffer();
}

/** No `ServerMessage` variant has tag 255, so neither protocol can decode this frame. */
const UNDECODABLE = new Uint8Array([255, 1, 2, 3]);

function connect() {
  const socket = new MemorySocket();
  const events = {
    connected: vi.fn(),
    connectErrors: [] as Error[],
    disconnects: [] as (Error | undefined)[],
  };
  DbConnection.builder()
    .withUri('ws://world.test')
    .withDatabaseName('world')
    .withWSFn(async () => socket)
    .onConnect(events.connected)
    .onConnectError((_context, error) => { events.connectErrors.push(error); })
    .onDisconnect((_context, error) => { events.disconnects.push(error); })
    .build();
  return { socket, events };
}

async function opened(socket: MemorySocket): Promise<void> {
  await vi.waitFor(() => expect(socket.onopen).not.toBe(socket.unbound));
}

describe('SpacetimeDB SDK protocol failures', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it.each([V2_PROTOCOL, V3_PROTOCOL])('reports an undecodable handshake message (%s) as update-required', async (protocol) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { socket, events } = connect();
    await opened(socket);
    socket.open(protocol);
    socket.receive(UNDECODABLE);
    expect(events.connected).not.toHaveBeenCalled();
    expect(events.connectErrors).toHaveLength(1);
    expect(events.connectErrors[0]!.message).toBe(SDK_INVALID_SERVER_MESSAGE);
    expect(sdkConnectionFailureTerminal(events.connectErrors[0])).toBe('update-required');
  });

  it('reports an undecodable message on an established session through onDisconnect as update-required', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { socket, events } = connect();
    await opened(socket);
    socket.open(V2_PROTOCOL);
    socket.receive(initialConnection());
    expect(events.connected).toHaveBeenCalledOnce();
    socket.receive(UNDECODABLE);
    expect(events.connectErrors).toHaveLength(0);
    expect(events.disconnects).toHaveLength(1);
    expect(events.disconnects[0]?.message).toBe(SDK_INVALID_SERVER_MESSAGE);
    expect(sdkConnectionFailureTerminal(events.disconnects[0])).toBe('update-required');
  });

  it('keeps an ordinary socket loss retryable', async () => {
    const { socket, events } = connect();
    await opened(socket);
    socket.open(V2_PROTOCOL);
    socket.receive(initialConnection());
    socket.drop(1006);
    expect(events.disconnects).toHaveLength(1);
    expect(sdkConnectionFailureTerminal(events.disconnects[0])).toBeNull();
    expect(sdkConnectionFailureTerminal(undefined)).toBeNull();
    expect(sdkConnectionFailureTerminal(new Error('connection_stalled'))).toBeNull();
  });
});
