import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, TILE_SIZE_FIXED } from '@orchard/sim';
import { marketStalls } from '@orchard/sim/market-stalls';
import { DoorAhead } from './door-ahead.js';
import { nearestInteractionCandidate } from './interaction-targeting.js';
import { marketInteractions } from './market-stalls.js';

describe('E at a door before the world has followed', () => {
  const door = 7, other = 8;
  it('goes through at once where the world sees the player at the door', () => {
    const go = vi.fn(), doors = new DoorAhead();
    doors.press(door, door, 0, go);
    expect(go).toHaveBeenCalledTimes(1);
    doors.follow(() => door, () => door, 16);
    expect(go).toHaveBeenCalledTimes(1);
  });
  it('waits for the world and then goes through once', () => {
    const go = vi.fn(), doors = new DoorAhead();
    doors.press(door, undefined, 0, go);
    doors.follow(() => undefined, () => door, 16);
    expect(go).not.toHaveBeenCalled();
    doors.follow(() => door, () => door, 300);
    doors.follow(() => door, () => door, 316);
    expect(go).toHaveBeenCalledTimes(1);
  });
  it('forgets the door when the player walks on, or to another door', () => {
    for (const now of [undefined, other]) {
      const go = vi.fn(), doors = new DoorAhead();
      doors.press(door, undefined, 0, go);
      doors.follow(() => undefined, () => now, 100);
      doors.follow(() => door, () => door, 200);
      doors.follow(() => undefined, () => door, 9_000);
      expect(go).not.toHaveBeenCalled();
    }
  });
  it('lets the world decide after a while', () => {
    const go = vi.fn(), doors = new DoorAhead();
    doors.press(door, undefined, 0, go);
    doors.follow(() => undefined, () => door, 1_499);
    expect(go).not.toHaveBeenCalled();
    doors.follow(() => undefined, () => door, 1_500);
    expect(go).toHaveBeenCalledTimes(1);
  });
  it('asks for no door while nobody waits', () => {
    const ask = vi.fn(() => door);
    new DoorAhead().follow(ask, ask, 0);
    expect(ask).not.toHaveBeenCalled();
  });
});

describe('a door beside a market stall (BUG-241)', () => {
  const registry = bootstrapContentRegistry(), spaceId = registry.spaces.get('space:island')!.spaceId, U = TILE_SIZE_FIXED;
  const source = ts.createSourceFile('overworld-main.ts', readFileSync(new URL('./overworld-main.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
  const text = ['targetPortal', 'portalAhead'].map((name) => source.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === name)!.getText(source)).join('\n');
  // The hatch on the green of Willowharbour, three tiles behind the Blue Stall.
  const hatch = { id: 1, kind: 'door', fromSpace: spaceId, fromTileX: 162, fromTileY: 396, toSpace: 65_499 };
  const at = (tileX: number, tileY: number) => ({ x: (tileX + .5) * U, y: (tileY + .5) * U });
  const offered = (world: { x: number; y: number }, screen: { x: number; y: number }) => {
    const scope = { network: { ownPosition: () => ({ spaceId, facing: 'up', ...world }) }, predicted: { position: screen, facing: 'up' }, TILE_SIZE_FIXED, worldCollision: {}, activeSpaceDefinition: { generator: 'island' },
      farmLandDoor: () => false, authoredSpacePortalPrompt: () => ({ authored: false, prompt: null }), runtimeSpaceDefinition: () => ({ generator: 'room_plan' }), runtimeHearthLobbyDefinition: () => null, cellarLadderPortal: () => false };
    const js = ts.transpileModule(`${text}\nreturn (snapshot) => targetPortal(snapshot) ?? portalAhead(snapshot);`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
    const portal = (new Function(...Object.keys(scope), js)(...Object.values(scope)) as (snapshot: unknown) => typeof hatch | null)({ portals: [hatch], content: { registry } });
    const stall = marketInteractions({ registry, spaceId, player: screen, me: null, nowMicros: 0n, stalls: [] }, () => undefined);
    return nearestInteractionCandidate(screen.x, screen.y, [...portal === null ? [] : [{ kind: 'portal', stableId: 'portal:1', ...at(hatch.fromTileX, hatch.fromTileY) }], ...stall])?.kind;
  };
  it('has the stall in reach at the doorstep, as in the town', () => {
    expect(marketStalls(registry)!.stalls.some(({ tileX, tileY }) => tileX === 162 && tileY === 399)).toBe(true);
    expect(marketInteractions({ registry, spaceId, player: at(162, 397), me: null, nowMicros: 0n, stalls: [] }, () => undefined)).toHaveLength(1);
  });
  it('offers the nearer door before and after the world has followed', () => {
    expect(offered(at(162, 398), at(162, 397))).toBe('portal');
    expect(offered(at(162, 397), at(162, 397))).toBe('portal');
  });
  it('still offers the stall to whoever stands at it', () => {
    expect(offered(at(162, 400), at(162, 400))).toBe('market-stall');
  });
});
