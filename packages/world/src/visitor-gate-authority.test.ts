import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import * as sim from '@orchard/sim';

const sourceText = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
const source = ts.createSourceFile('index.ts', sourceText, ts.ScriptTarget.Latest, true);
const registry = sim.bootstrapContentRegistry();
const FARM = sim.FIRST_HOMESTEAD_SPACE_ID;
const SIZE = 24;
const TILE = sim.TILE_SIZE_FIXED;

type Placed = {
  readonly id: bigint;
  readonly spaceId: number;
  readonly kind: string;
  readonly definitionId: string;
  readonly tileX: number;
  readonly tileY: number;
  readonly open: boolean;
  readonly stateJson: string;
  readonly carriedBy?: unknown;
};

const placed = (id: number, kind: string, tileX: number, tileY: number, open = false): Placed => ({
  id: BigInt(id),
  spaceId: FARM,
  kind,
  definitionId: `object:${kind}`,
  tileX,
  tileY,
  open,
  stateJson: JSON.stringify(sim.openedGate(registry, { kind, tileX, tileY, open }) !== null ? { open } : {}),
});

function buildAuthority(options: {
  readonly standing: readonly Placed[];
  readonly role?: string | null;
  readonly landmarkIds?: ReadonlySet<bigint>;
  readonly buildAllowed?: boolean;
}) {
  const code = ['requireWorldModificationReady', 'visitorMayUseGate', 'requireWorldModificationAuthorized'].map((name) =>
    source.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === name)!.getText(source)).join('\n');
  const deps: Record<string, unknown> = {
    ...sim,
    SenderError: Error,
    TOPSIDE_SPACE_ID: 0,
    contentRegistry: () => registry,
    requireCombatActionReady: () => {},
    effectiveSpaceAdminBoolean: () => options.buildAllowed,
    homesteadForSpace: (_ctx: unknown, spaceId: number) => (spaceId === FARM ? { spaceId: FARM } : null),
    homesteadRoleFor: () => options.role ?? null,
    homesteadRoleAtLeast: (role: string | null) => role === 'worker' || role === 'builder' || role === 'owner',
    isAuthoredLandmarkPlaceable: (_ctx: unknown, id: bigint) => options.landmarkIds?.has(id) === true,
    isFarmLand: () => false,
    activeSpaceDefinition: () => ({ sizeTiles: SIZE }),
    homesteadPlotBounds: () => ({ minimumX: 1, minimumY: 1, maximumX: SIZE - 2, maximumY: SIZE - 2 }),
    farmTilesBeyond: () => [],
    farmEdgeWalls: () => [],
    collisionForSpace: (
      _ctx: unknown,
      _spaceId: number,
      _a?: unknown,
      _b?: unknown,
      _c?: unknown,
      _d?: unknown,
      _e?: unknown,
      _f?: unknown,
      _g?: unknown,
      gatesOpen: boolean | 'omit' = false,
    ) => {
      const rows = options.standing.filter((row) => row.carriedBy === undefined);
      const obstacles = sim.placedObjectObstacles(registry, rows.map((row) => (gatesOpen === true ? sim.openedGate(registry, row) ?? row : row)))
        .flatMap((boxes, index) => (gatesOpen === 'omit' && sim.openedGate(registry, rows[index]!) !== null ? [] : boxes));
      return { width: SIZE, height: SIZE, blocked: new Uint8Array(SIZE * SIZE), obstacles };
    },
  };
  const requireAuth = new Function(
    ...Object.keys(deps),
    `${ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText}\nreturn requireWorldModificationAuthorized;`,
  )(...Object.values(deps)) as (ctx: unknown, position: { spaceId: number; identity: number; x: number; y: number }, visitorGate?: Placed) => void;

  const ctx = {
    db: {
      world_clock: { id: { find: () => ({ authorityTick: 100n }) } },
      world_placeable: { by_chunk: { filter: () => options.standing } },
      space_portal: { by_from_space: { filter: () => [{ kind: 'homestead_exit:Maple', fromTileX: 2, fromTileY: 2 }] } },
    },
  };
  const at = (tileX: number, tileY: number) => ({
    spaceId: FARM,
    identity: 99,
    x: (tileX + 0.5) * TILE,
    y: (tileY + 0.5) * TILE,
  });
  return {
    authorize: (tileX: number, tileY: number, gate?: Placed) => () => requireAuth(ctx, at(tileX, tileY), gate),
  };
}

function closedRing(gate: Placed, wallKind = 'fence'): Placed[] {
  const rows: Placed[] = [];
  let nextId = 1;
  for (let y = 6; y <= 12; y += 1) {
    for (let x = 5; x <= 15; x += 1) {
      if (x !== 5 && x !== 15 && y !== 6 && y !== 12) continue;
      if (y === 12 && x === 10) {
        rows.push(gate);
      } else if (gate.kind === 'garden_gate' && y === 12 && Math.abs(x - 10) <= 2) {
        continue;
      } else {
        rows.push(placed(nextId++, wallKind, x, y));
      }
    }
  }
  return rows;
}

describe('visitor gate authorization on farms (BUG-213)', () => {
  it.each([
    ['fence_gate', 'fence', false],
    ['fence_gate', 'fence', true],
    ['garden_gate', 'garden_wall', false],
    ['garden_gate', 'garden_wall', true],
  ] as const)('allows a visitor without a role to open/shut %s (open=%s) from inside and refuses from outside', (gateKind, wallKind, open) => {
    const gate = placed(500, gateKind, 10, 12, open);
    const { authorize } = buildAuthority({ standing: closedRing(gate, wallKind), role: null });
    expect(authorize(10, 10, gate)).not.toThrow();
    expect(authorize(10, 14, gate)).toThrow('homestead_owner_required');
  });

  it('refuses a visitor for every other farm action, non-gate placeables, landmark gates, and disabled build spaces', () => {
    const gate = placed(501, 'fence_gate', 10, 12, false);
    const campfire = placed(502, 'campfire', 10, 9, false);
    const chest = placed(503, 'chest', 9, 9, false);
    const standing = [...closedRing(gate), campfire, chest];

    const visitor = buildAuthority({ standing, role: null });
    // Nothing else on the farm becomes possible for a visitor standing inside the ring
    expect(visitor.authorize(10, 10)).toThrow('homestead_owner_required');
    expect(visitor.authorize(10, 10, campfire)).toThrow('homestead_owner_required');
    expect(visitor.authorize(10, 10, chest)).toThrow('homestead_owner_required');

    // Landmark gates are never player-built gates
    const landmark = buildAuthority({ standing, role: null, landmarkIds: new Set([gate.id]) });
    expect(landmark.authorize(10, 10, gate)).toThrow('homestead_owner_required');

    // Admin space_build_disabled still blocks visitors
    const disabled = buildAuthority({ standing, role: null, buildAllowed: false });
    expect(disabled.authorize(10, 10, gate)).toThrow('space_build_disabled');
  });

  it('lets a visitor use a gate in a wall that closes nothing in, from either side', () => {
    const gate = placed(504, 'fence_gate', 10, 10, false);
    const standing = [placed(1, 'fence', 8, 10), placed(2, 'fence', 9, 10), gate, placed(3, 'fence', 11, 10), placed(4, 'fence', 12, 10)];
    const { authorize } = buildAuthority({ standing, role: null });
    expect(authorize(10, 9, gate)).not.toThrow();
    expect(authorize(10, 11, gate)).not.toThrow();
  });

  it('wires visitorGate in worldBehaviourEffectWriter only for toggling open and its paired setCollision', () => {
    const writerStart = sourceText.indexOf('function worldBehaviourEffectWriter(');
    const writerEnd = sourceText.indexOf('function applyWorldBehaviourEffects(', writerStart);
    const writer = sourceText.slice(writerStart, writerEnd);

    const toggleBlock = writer.slice(writer.indexOf("if (kind === 'toggleState')"), writer.indexOf("if (kind === 'setState')"));
    expect(toggleBlock).toContain("effect.toggleState === 'open'");
    expect(toggleBlock).toContain('openedGate(contentRegistry(ctx), row) !== null');
    expect(toggleBlock).toContain('!isAuthoredLandmarkPlaceable(ctx, row.id)');
    expect(toggleBlock).toContain('authorizeTargetMutation(visitorGate)');

    const setCollisionBlock = writer.slice(writer.indexOf("if (kind === 'setCollision')"), writer.indexOf("if (kind === 'scheduleTimer')"));
    expect(setCollisionBlock).toContain('authorizedVisitorGates.has(row.id)');
    expect(setCollisionBlock).toContain('authorizeTargetMutation(visitorGate)');

    const setStateBlock = writer.slice(writer.indexOf("if (kind === 'setState')"), writer.indexOf("if (kind === 'setLight')"));
    // Never for a visitor's gate. Only a wheel that the place itself put there is everybody's.
    expect(setStateBlock.match(/authorizeTargetMutation\([^;]*;/gu)).toEqual([
      'authorizeTargetMutation(undefined, sluiceOfWheel(contentRegistry(ctx), row) !== undefined && isAuthoredLandmarkPlaceable(ctx, row.id));',
    ]);
    expect(writer.match(/authorizeTargetMutation\(undefined/gu)).toHaveLength(1);
    const setLightBlock = writer.slice(writer.indexOf("if (kind === 'setLight')"), writer.indexOf("if (kind === 'setCollision')"));
    expect(setLightBlock).toContain('authorizeTargetMutation()');
  });
});
