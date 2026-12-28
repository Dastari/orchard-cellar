import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { drawHealthBars, HealthBars, isElite, shownNames, type HealthBarScene } from './health-bars.js';

const registry = bootstrapContentRegistry();
const enemy = (rank?: string): string => [...registry.enemies.values()].find(row => row.rank === rank && row.strong !== true && row.retired !== true && row.behavior.engine !== 'warden')!.runtimeKind;
interface Body { readonly health: number; readonly foe?: { readonly kind: string; readonly whole: number; readonly level?: number; readonly elite?: string }; readonly wide?: number; readonly height?: number; readonly hidden?: true; readonly hop?: number; readonly species?: string }

function scene(bodies: readonly Body[], now = 1_000): HealthBarScene {
  const npcs = new Map(bodies.map((body, n) => [BigInt(n), { id: BigInt(n), kind: 'somebody', health: body.health }]));
  return {
    now,
    snapshot: { content: { registry }, skillTracks: [], playerCells: { carried: () => [] }, npcs, rogueEnemyProfiles: new Map(),
      outdoorEnemyProfiles: new Map(bodies.flatMap((body, n) => body.foe === undefined ? [] : [[BigInt(n),
        { enemyKind: body.foe.kind, maximumHealth: body.foe.whole, level: body.foe.level ?? 1, elite: body.foe.elite ?? '' }]])) },
    entities: bodies.map((body, n) => ({ target: { kind: 'npc', id: BigInt(n) }, x: n * 100, y: 200, halfWidth: body.wide ?? 9, height: body.height ?? 24 })),
    feet: new Map(bodies.flatMap((body, n) => body.hidden ? [] : [[BigInt(n), { x: n * 100, y: 200, hop: body.hop ?? 0 }]])),
    speciesOf: (id: bigint) => bodies[Number(id)]?.species,
    huntedHealth: () => undefined,
    players: new Map(), looked: [],
  } as unknown as HealthBarScene;
}

describe('tiny health bars', () => {
  it('hang over every foe, and over a villager or an animal only while hurt', () => {
    const common = enemy();
    const bars = new HealthBars().show(scene([
      { health: 60, foe: { kind: common, whole: 60 } }, { health: 15, foe: { kind: common, whole: 60 } },
      { health: 100 }, { health: 40 }, { health: 0, foe: { kind: common, whole: 60 } },
    ]));
    expect(bars.map(({ id, part }) => [id, part])).toEqual([['npc:0', 1], ['npc:1', .25], ['npc:3', .4]]);
  });

  it('do not show whoever is under the floor one stands on', () => {
    expect(new HealthBars().show(scene([{ health: 5, hidden: true }]))).toEqual([]);
  });

  it('are wider over a large body, and stay still while a head bobs', () => {
    const bars = new HealthBars();
    const [wolf, giant] = bars.show(scene([{ health: 50 }, { health: 50, wide: 30, height: 60 }]));
    expect([wolf!.width, giant!.width]).toEqual([16, 32]);
    const [next] = bars.show(scene([{ health: 50, height: 22 }], 1_100));
    expect(wolf!.y - next!.y).toBeGreaterThan(-.5);
    const [higher] = bars.show(scene([{ health: 50, height: 28 }], 1_200));
    expect(higher!.y).toBe(200 - 28 - 2);
  });

  it('do not jump with somebody who is hit', () => {
    const still = new HealthBars().show(scene([{ health: 50 }]))[0]!, hit = new HealthBars().show(scene([{ health: 50, height: 27, hop: 3 }]))[0]!;
    expect(hit.y).toBe(still.y);
  });

  it('carry a star for an elite and a skull for a foe far above the own level', () => {
    const bars = new HealthBars().show(scene([
      { health: 9, foe: { kind: enemy('elite'), whole: 9 } }, { health: 9, foe: { kind: enemy(), whole: 9, elite: 'elite_swift' } },
      { health: 9, foe: { kind: enemy(), whole: 9 } }, { health: 9, foe: { kind: enemy(), whole: 9, level: 60 } },
    ]));
    expect(bars.map(({ star, skull }) => [star, skull])).toEqual([[true, false], [true, false], [false, false], [false, true]]);
    expect(isElite(scene([{ health: 9 }]).snapshot, 0n)).toBe(false);
  });

  it('leave another player alone who lacks nothing, until somebody points at or selects them', () => {
    const at = (healthStep: number, manaStep: number, looked: HealthBarScene['looked'] = []) =>
      new HealthBars().show({ ...scene([]), looked, players: new Map([['ab', { x: 5, y: 100, healthStep, manaStep }]]) }).length;
    expect([at(16, 16), at(15, 16), at(16, 15), at(0, 16)]).toEqual([0, 1, 1, 0]);
    expect([at(16, 16, [null, { kind: 'player', id: 'ab' }]), at(16, 16, [{ kind: 'player', id: 'cd' }, null]), at(0, 16, [{ kind: 'player', id: 'ab' }, null])]).toEqual([1, 0, 0]);
  });
  it('show Health and Mana of another player, in the steps the world tells', () => {
    const bars = new HealthBars().show({ ...scene([]), players: new Map([['ab', { x: 5, y: 100, healthStep: 8, manaStep: 16 }], ['cd', { x: 50, y: 100, healthStep: 0, manaStep: 4 }]]) });
    expect(bars).toEqual([{ id: 'player:ab', x: 5, y: 71, width: 16, part: .5, mana: 1, star: false, skull: false }]);
  });

  it('leave a sliver of red as long as somebody lives', () => {
    const rects: [string, number][] = [];
    const context = { save: vi.fn(), restore: vi.fn(), fillStyle: '', fillRect(_x: number, _y: number, width: number) { rects.push([this.fillStyle, width]); } };
    drawHealthBars(context as unknown as CanvasRenderingContext2D, [{ id: 'npc:1', x: 10, y: 10, width: 16, part: .001, star: false, skull: false }], 0, 0, 3);
    expect(rects).toContainEqual(['#c62a37', 2]);
    expect(rects).toContainEqual(['#4a1c22', 48]);
  });
});

describe('names over heads', () => {
  const entities = scene([{ health: 1 }, { health: 1 }]).entities;
  const names = [{ id: 'npc:0', x: 0, y: 200, name: 'One' }, { id: 'npc:1', x: 100, y: 200, name: 'Two' }, { id: 'player:ab', x: 0, y: 0, name: 'Friend' },
    { id: 'station:4', x: 5, y: 100, name: 'Kiln' }];

  it('name only whoever is pointed at or selected; a machine keeps its line', () => {
    const shown = shownNames(names, false, [{ kind: 'npc', id: 1n }, { kind: 'player', id: 'ab' }], entities, []);
    expect(shown.map(({ name, small }) => [name, small])).toEqual([['Two', true], ['Friend', true], ['Kiln', false]]);
    expect(shownNames(names, false, [null, null], entities, []).map(({ name }) => name)).toEqual(['Kiln']);
  });

  it('name everybody when names are on, and stand over the bar', () => {
    const bar = { id: 'npc:0', x: 0, y: 150, width: 16, part: 1, star: false, skull: false };
    const shown = shownNames(names, true, [], entities, [bar]);
    expect(shown).toHaveLength(4);
    expect(shown[0]!.bottom).toBeLessThan(150 - 4);
    expect(shown[1]!.bottom).toBeLessThan(200 - 24);
  });
});
