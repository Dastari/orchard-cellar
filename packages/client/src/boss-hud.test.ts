import { createCanvas } from '@napi-rs/canvas';
import { bootstrapContentRegistry, TILE_SIZE_FIXED } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { uiTestArt } from '../../ui/src/kit/lab/testing/art.js';
import { BossHud, bossPlateOf, BOSS_PLATE_TILES } from './boss-hud.js';
import { bossPhase, bossPictureOf, enqueueBossBlows, patchPlaces } from './boss-view.js';

const registry = bootstrapContentRegistry(), at = { x: 100 * TILE_SIZE_FIXED, y: 100 * TILE_SIZE_FIXED };
const keyed = <T extends object>(rows: readonly T[], key: (row: T) => bigint) => Object.assign([...rows], { get: (id: bigint) => rows.find(row => key(row) === id) });
type Snapshot = Parameters<typeof bossPictureOf>[0] & Parameters<typeof bossPlateOf>[0];
const boss = (more: object = {}) => ({ id: 5n, kind: 'river_giant', displayName: 'River Giant', health: 900, wanderDirection: 'alert', authorityTick: 100n, moving: false, ...at, ...more });
const view = ({ npc = {}, fight, attack, tick = 100n }: { npc?: object; fight?: object; attack?: object; tick?: bigint } = {}): Snapshot => ({
  npcs: keyed([boss(npc)], row => row.id), outdoorEnemyProfiles: keyed([{ npcId: 5n, enemyKind: 'river_giant', maximumHealth: 1_100, spaceId: 0 }], row => row.npcId),
  enemyFights: keyed(fight === undefined ? [] : [{ npcId: 5n, phase: 0, phaseSince: 0n, cueUntil: 0n, openUntil: 0n, ...fight }], row => row.npcId),
  enemyAttacks: keyed(attack === undefined ? [] : [{ npcId: 5n, startedTick: 100n, tellTicks: 20, activeTicks: 4, recoveryTicks: 20, pattern: 'ability', ability: 'giant_slam', ...attack }], row => row.npcId),
  enemyPatches: [], clock: { authorityTick: tick }, content: { registry } }) as unknown as Snapshot;
const near = (tiles: number) => ({ x: at.x + tiles * TILE_SIZE_FIXED, y: at.y, spaceId: 0 });

describe('the plate of a boss', () => {
  it('comes when one stands near and stays a little longer when one walks off', () => {
    const between = (BOSS_PLATE_TILES.comes + BOSS_PLATE_TILES.goes) / 2;
    expect(bossPlateOf(view(), near(3), null)).toMatchObject({ name: 'River Giant', now: 900, full: 1_100, index: 0, changing: false, open: 0 });
    expect(bossPlateOf(view(), near(between), null)).toBeNull(); expect(bossPlateOf(view(), near(between), 5n)).not.toBeNull();
    expect(bossPlateOf(view(), near(BOSS_PLATE_TILES.goes + 1), 5n)).toBeNull();
  });
  it('is not there for one that sleeps, has fallen or stands in another place', () => {
    expect(bossPlateOf(view({ npc: { wanderDirection: 'dormant' } }), near(3), null)).toBeNull();
    expect(bossPlateOf(view({ npc: { health: 0 } }), near(3), null)).toBeNull();
    expect(bossPlateOf(view(), { ...near(3), spaceId: 4 }, null)).toBeNull();
  });
  it('names the phase, and says when it stands open or cannot be hurt', () => {
    const phases = registry.enemies.get('enemy:river_giant')!.phases!;
    expect(bossPlateOf(view({ fight: { phase: 1 } }), near(3), null)).toMatchObject({ phase: phases[1]!.name, index: 1, begins: phases.map(phase => phase.enter?.healthBelowPermille ?? 1_000) });
    expect(bossPlateOf(view({ fight: { openUntil: 130n } }), near(3), null)!.open).toBeGreaterThan(0);
    expect(bossPlateOf(view({ fight: { cueUntil: 130n } }), near(3), null)!.changing).toBe(true);
  });
  it('draws in every window it has room in, and shows pale what the last blow took', async () => {
    const hud = new BossHud(await uiTestArt()), canvas = createCanvas(640, 360), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
    const draw = (health: number, now: number, width = 640): Buffer => { context.clearRect(0, 0, 640, 360); hud.draw(context, bossPlateOf(view({ npc: { health } }), near(3), hud.shown), now, { width, height: 360, map: { x: width - 100, y: 0, width: 100, height: 100 }, effects: null }); return canvas.toBuffer('image/png'); };
    draw(900, 0); const struck = draw(700, 100), later = draw(700, 2_000);
    expect(struck.equals(later)).toBe(false); expect(hud.shown).toBe(5n);
    const pixels = context.getImageData(540, 0, 100, 100).data; expect(pixels.some(value => value !== 0)).toBe(false);
    expect(draw(700, 2_100, 360).equals(later)).toBe(false);
  });
});

describe('the picture of a boss in the world', () => {
  const shown = (snapshot: Snapshot) => bossPictureOf(snapshot, snapshot.npcs.get(5n)! as never, 'down', false, 0, Infinity)!.picture;
  it('waits in the first picture of its entrance, comes, and then stands', () => {
    expect(shown(view({ npc: { wanderDirection: 'dormant' } }))).toMatchObject({ clip: 'entrance', frame: 0 });
    expect(shown(view({ fight: { phaseSince: 100n, cueUntil: 140n }, tick: 120n })).clip).toBe('entrance');
    expect(shown(view({ tick: 120n })).clip).toBe('idle_down');
  });
  it('plays the pictures that its ability names, and lies open after it', () => {
    expect(shown(view({ attack: {}, tick: 105n })).clip).toMatch(/^slam_tell/u);
    expect(shown(view({ attack: { tellTicks: 0, activeTicks: 0 }, fight: { openUntil: 160n }, tick: 105n })).clip).toMatch(/^slam_open/u);
  });
  it('lets go of a stone before the stone comes down', () => {
    const { windUpTicks, activeTicks, recoveryTicks } = registry.combatAbilities.get('combat_ability:giant_throw')!, attack = { ability: 'giant_throw', tellTicks: windUpTicks, activeTicks, recoveryTicks };
    expect(shown(view({ attack, tick: 100n + BigInt(windUpTicks) - 2n })).clip).toMatch(/^throw_act/u);
  });
  it('is nothing for any other creature', () => { const snapshot = view(); expect(bossPictureOf(snapshot, { ...snapshot.npcs.get(5n)!, kind: 'cave_slime' } as never, 'down', false, 0, 0)).toBeNull(); expect(bossPhase(snapshot, 9n)).toBeNull(); });
});
it('leaves the stone of the giant standing where it fell, behind which one is safe from his wave', () => {
  const patch = { id: '5:100:0', ability: 'giant_throw', spaceId: 0, elevation: 0, ...at, radius: 1.6 * TILE_SIZE_FIXED, since: 100n, until: 600n }, items: { tie: string; depthPhase?: string }[] = [];
  const lies = (tick: bigint, ability = 'giant_throw') => { items.length = 0;
    enqueueBossBlows({ ...view({ tick }), enemyPatches: [{ ...patch, ability }] } as never, { context: null as never, cameraX: 0, cameraY: 0, scale: 1, spaceId: 0, tick, groundFootY: 9_999, projectionAt: () => 0, visible: () => true }, items as never);
    return items.filter(item => item.tie.startsWith('combat-ground:')).map(item => item.depthPhase); };
  expect(lies(101n)).toEqual([]); // it is still falling
  expect(lies(140n)).toEqual(['entity']);
  expect(registry.combatAbilities.get('combat_ability:giant_throw')!.patch).toMatchObject({ shelter: true });
  const wave = registry.combatAbilities.get('combat_ability:giant_wave')!; expect(wave.form).toBe('shot'); // which runs along the ground, so a stone keeps it off
});
it.each([20, 26, 40, 64, 96])('fills a circle of %i pixels with ground and does not reach over its edge by more than a little', radius => {
  const places = patchPlaces(radius); expect(places.length).toBeGreaterThan(0);
  for (const [x, y] of places) expect(Math.hypot(Math.max(0, Math.abs(x) - 0) + (radius > 26 ? 18 : 0), y)).toBeLessThanOrEqual(radius + 6);
});
