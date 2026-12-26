import { describe, expect, it } from 'vitest';
import { nearestInteractionCandidate, type InteractionCandidate } from './interaction-targeting.js';

describe('E-key interaction targeting', () => {
  it('selects the closest interaction point regardless of entity type or candidate order', () => {
    const merchant = { kind: 'merchant', x: 32, y: 0, stableId: 'npc:1' } as const;
    const chest = { kind: 'chest', x: 12, y: 0, stableId: 'chest:4' } as const;
    expect(nearestInteractionCandidate(0, 0, [merchant, chest])).toBe(chest);
    expect(nearestInteractionCandidate(0, 0, [chest, merchant])).toBe(chest);
  });

  it('lets a friend who stands closer not turn the way at a lodestone into a trade', () => {
    const friend = { kind: 'player', x: 2, y: 0, stableId: 'player:a' } as const, stone = { kind: 'lodestone', x: 30, y: 0, stableId: 'lodestone:moss' } as const, berry = { kind: 'gatherable', x: 9, y: 0, stableId: 'berry' } as const;
    expect(nearestInteractionCandidate(0, 0, [friend, stone])).toBe(stone); expect(nearestInteractionCandidate(0, 0, [friend, stone, berry])).toBe(berry); expect(nearestInteractionCandidate(0, 0, [friend, berry])).toBe(friend);
  });

  it('offers the free place on a bench before a trade with whoever sits there, and the trade when no place is free', () => {
    const friend = { kind: 'player', x: 2, y: 0, stableId: 'player:a' } as const, bench = { kind: 'placeable', x: 9, y: 0, stableId: 'placeable:1' } as const;
    expect(nearestInteractionCandidate(0, 0, [friend, { ...bench, beforePeople: true }])).toMatchObject(bench);
    expect(nearestInteractionCandidate(0, 0, [friend, bench])).toBe(friend);
  });

  it('uses deterministic kind and stable-id ordering only for exact distance ties', () => {
    const candidates: InteractionCandidate[] = [
      { kind: 'merchant', x: 8, y: 0, stableId: 'npc:1' },
      { kind: 'chest', x: 0, y: 8, stableId: 'chest:9' },
      { kind: 'chest', x: -8, y: 0, stableId: 'chest:2' },
    ];
    expect(nearestInteractionCandidate(0, 0, candidates)).toEqual(candidates[2]);
  });

  it('includes embedded target arrows in the shared nearest-E path', () => {
    const arrow = { kind: 'embedded_arrow', x: 4, y: 0, stableId: 'arrow:8' } as const;
    const item = { kind: 'world_item', x: 9, y: 0, stableId: 'item:2' } as const;
    expect(nearestInteractionCandidate(0, 0, [item, arrow])).toBe(arrow);
  });

  it('includes mature crops in the shared nearest-E path', () => {
    const crop = { kind: 'crop', x: 4, y: 0, stableId: 'crop:8' } as const;
    const item = { kind: 'world_item', x: 9, y: 0, stableId: 'item:2' } as const;
    expect(nearestInteractionCandidate(0, 0, [item, crop])).toBe(crop);
  });

  it('prefers doorsteps, ferries, chests, NPCs, and free benches over two closer players in reach (BUG-216)', () => {
    const playerA = { kind: 'player', x: 1, y: 0, stableId: 'player:a' } as const;
    const playerB = { kind: 'player', x: 2, y: 0, stableId: 'player:b' } as const;
    const targets: readonly InteractionCandidate[] = [
      { kind: 'portal', x: 24, y: 0, stableId: 'portal:1' },
      { kind: 'rogue_door', x: 24, y: 0, stableId: 'rogue-door:1' },
      { kind: 'rogue_entrance', x: 24, y: 0, stableId: 'run-entrance:1' },
      { kind: 'ferry', x: 24, y: 0, stableId: 'ferry:willowharbour' },
      { kind: 'chest', x: 24, y: 0, stableId: 'chest:1' },
      { kind: 'hearth_stash', x: 24, y: 0, stableId: 'hearth:personal-stash' },
      { kind: 'hearth_supply_cache', x: 24, y: 0, stableId: 'hearth:supply-cache:1' },
      { kind: 'merchant', x: 24, y: 0, stableId: 'merchant:1' },
      { kind: 'own-shown', x: 24, y: 0, stableId: 'own:1' },
      { kind: 'placeable', x: 24, y: 0, stableId: 'placeable:bench', beforePeople: true },
    ];
    for (const target of targets) {
      expect(nearestInteractionCandidate(0, 0, [playerA, playerB, target]), target.kind).toBe(target);
    }
    // With only two players in reach (or a full bench with no room), the closer player wins deterministically.
    expect(nearestInteractionCandidate(0, 0, [playerB, playerA])).toBe(playerA);
    expect(nearestInteractionCandidate(0, 0, [playerB, playerA, { kind: 'placeable', x: 24, y: 0, stableId: 'placeable:full-bench' }])).toBe(playerA);
  });
});
