import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import * as sim from '@orchard/sim';

/** The real functions of the world module, on ground of 24 by 24 tiles with the way out in the top left corner. */
const source = ts.createSourceFile('index.ts', readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
const registry = sim.bootstrapContentRegistry(), FARM = sim.FIRST_HOMESTEAD_SPACE_ID, SIZE = 24, TILE = sim.TILE_SIZE_FIXED;
type Placed = { kind: string; tileX: number; tileY: number; open: boolean };
function farm(standing: readonly Placed[], person: { tileX: number; tileY: number }, seated = false, door?: { tileX: number; tileY: number }) {
  const code = ['canOpen', 'closesLastWayOut', 'requireWayOut'].map((name) =>
    source.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === name)!.getText(source)).join('\n');
  const deps: Record<string, unknown> = {
    ...sim, SenderError: Error, contentRegistry: () => registry, homesteadForSpace: () => ({ spaceId: FARM }), activeSpaceDefinition: () => ({ sizeTiles: SIZE }),
    homesteadPlotBounds: () => ({ minimumX: 1, minimumY: 1, maximumX: SIZE - 2, maximumY: SIZE - 2 }),
    collisionForSpace: () => ({ width: SIZE, height: SIZE, blocked: new Uint8Array(SIZE * SIZE),
      obstacles: sim.placedObjectObstacles(registry, standing.filter(({ kind }) => kind !== 'fence_gate')).flat() }),
  };
  const run = new Function(...Object.keys(deps), ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText + '\nreturn requireWayOut;')(...Object.values(deps)) as
    (ctx: unknown, spaceId: number, tileX: number, tileY: number, reference?: { kind: string }) => void;
  const ctx = { db: {
    player_position: { by_chunk: { filter: () => [{ identity: 1, x: (person.tileX + 0.5) * TILE, y: (person.tileY + 0.5) * TILE }] } },
    player_public: { identity: { find: () => ({ online: true }) } }, rail_rider: { identity: { find: () => null } }, player_seat: { identity: { find: () => (seated ? {} : null) } },
    space_portal: { by_from_space: { filter: () => [{ kind: 'homestead_exit:Maple', fromTileX: 2, fromTileY: 2 },
      ...(door === undefined ? [] : [{ kind: 'residence_enter:Maple', fromTileX: door.tileX, fromTileY: door.tileY }])] } }, world_placeable: { by_chunk: { filter: () => standing } },
  } };
  return (tileX: number, tileY: number, kind?: string, spaceId = FARM) => () => run(ctx, spaceId, tileX, tileY, kind === undefined ? undefined : { kind });
}
/** A pen from (8, 8) to (12, 12) of `kind`, without the tile in the middle of its south side. */
const pen = (gate = false): Placed[] => Array.from({ length: 25 }, (_, i) => ({ kind: 'wood_fence', tileX: 8 + i % 5, tileY: 8 + Math.floor(i / 5), open: false }))
  .filter(({ tileX, tileY }) => (tileX === 8 || tileX === 12 || tileY === 8 || tileY === 12) && !(tileX === 10 && tileY === 12))
  .map((piece) => (gate && piece.tileX === 10 && piece.tileY === 8 ? { ...piece, kind: 'fence_gate' } : piece));

describe('chests, fences and stations never close somebody’s last way out', () => {
  const inside = { tileX: 10, tileY: 10 }, outside = { tileX: 18, tileY: 18 };
  it.each([undefined, 'wood_fence', 'furnace'])('refuses the last gap around somebody: %s', (kind) => {
    expect(farm(pen(), inside)(10, 12, kind)).toThrow('closes_way_out');
    expect(farm(pen(), outside)(10, 12, kind)).not.toThrow();
    expect(farm(pen(), inside)(18, 4, kind)).not.toThrow();
  });
  it('lets a gate go anywhere, and counts a closed one as a way out', () => {
    expect(farm(pen(), inside)(10, 12, 'fence_gate')).not.toThrow();
    expect(farm(pen(true), inside)(10, 12, 'wood_fence')).not.toThrow();
    // Somebody who is shut in already is not kept from building, and who sits stands up elsewhere.
    expect(farm([...pen(), { kind: 'wood_fence', tileX: 10, tileY: 12, open: false }], inside)(9, 9, 'furnace')).not.toThrow();
    expect(farm(pen(), inside, true)(10, 12, 'wood_fence')).not.toThrow();
  });
  it('does not take the house door for a way out, and keeps one for whoever is in the house', () => {
    expect(farm(pen(), inside, false, { tileX: 10, tileY: 9 })(10, 12, 'wood_fence')).toThrow('closes_way_out');
    expect(farm(pen(), outside, false, { tileX: 10, tileY: 9 })(10, 12, 'wood_fence')).toThrow('closes_way_out');
    expect(farm(pen(true), outside, false, { tileX: 10, tileY: 9 })(10, 12, 'wood_fence')).not.toThrow();
    expect(farm(pen(), outside, false, { tileX: 18, tileY: 14 })(10, 12, 'wood_fence')).not.toThrow();
  });
  it('is a rule of the farms only', () => {
    expect(farm(pen(), inside)(10, 12, 'wood_fence', FARM - 1)).not.toThrow();
  });
  it('is asked for every chest and every object that is put down', () => {
    const body = (name: string) => source.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === name)!.getText(source);
    for (const name of ['requireChestPlacementTile', 'requirePlaceablePlacementTile', 'requireHomesteadBuildPlacement']) expect(body(name)).toContain('requireWayOut(ctx, position.spaceId, tileX, tileY');
  });
});
