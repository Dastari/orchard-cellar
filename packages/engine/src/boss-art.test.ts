import { describe, expect, it } from 'vitest';
import { BOSS_ART, BOSS_FACES, bossBounds, bossPicture, type BossArt } from './boss-art.js';

const clip = (frames: number, more = {}) => ({ frames: Array.from({ length: frames }, (_, index) => index), ...more });
const art: BossArt = { kind: 'test', sheets: ['boss_test'], cells: Array.from({ length: 12 }, () => [0, 0, 0, 40, 60, -10, -58] as const),
  clips: { idle_down: clip(4, { fps: 4, loop: true }), idle_right: clip(4, { fps: 4, loop: true }), idle_up: clip(4, { fps: 4, loop: true }), walk_right: clip(6, { fps: 6, loop: true }), stagger_down: clip(4, { fps: 4, loop: true }), idle3_down: clip(2, { fps: 4, loop: true }),
    hurt_down: clip(1), slam_tell: clip(4), slam_act: clip(2), slam_end: clip(3), slam_open: clip(4, { fps: 6, loop: true }), charge_act_right: clip(4, { fps: 10, loop: true }), entrance: clip(10), phase: clip(8), defeat: clip(12, { fps: 6 }) } };
const blow = (name: string, tellTicks = 20, activeTicks = 4, recoveryTicks = 12) => ({ startedTick: 100n, tellTicks, activeTicks, recoveryTicks, clip: name });
const shown = (tick: bigint, more: object, facing = 'down', activity = 'alert', moving = false) => bossPicture(art, activity, facing, moving, 0, { tick, ...more });

describe('the picture of a boss', () => {
  it('spreads each part of a blow over the ticks the server counts', () => {
    expect([100n, 105n, 119n, 120n, 123n, 124n, 135n].map(tick => { const { clip: name, frame } = shown(tick, { blow: blow('slam') }); return `${name}:${frame}`; }))
      .toEqual(['slam_tell:0', 'slam_tell:1', 'slam_tell:3', 'slam_act:0', 'slam_act:1', 'slam_end:0', 'slam_end:2']);
  });
  it('keeps the pace of the legs in a long charge, and turns the right side round for the left', () => {
    expect(shown(130n, { blow: blow('charge', 20, 40) }, 'left')).toEqual({ clip: 'charge_act_right', frame: 1, flip: true });
    expect(shown(130n, { blow: blow('charge', 20, 40) }, 'right').flip).toBe(false);
  });
  it('plays an entrance or a change of phase once over its whole time', () => {
    expect([100n, 120n, 139n].map(tick => shown(tick, { blow: blow('entrance', 40, 0, 0) }).frame)).toEqual([0, 5, 9]);
  });
  it('sways while it stands open, and looks as in its phase', () => {
    expect(shown(200n, { open: true }).clip).toBe('stagger_down');
    // The row of a blow that opened it is nothing but a rest: the opening is shown, not the end of the blow.
    expect(shown(130n, { open: true, openedBy: 'charge', blow: blow('slam', 0, 0, 60) }).clip).toBe('stagger_down');
    expect(shown(130n, { open: true, openedBy: 'slam', blow: blow('slam', 0, 0, 60) }).clip).toBe('slam_open');
    expect(shown(200n, { phase: 2 }).clip).toBe('idle_down');
    expect(shown(200n, { phase: 3 }).clip).toBe('idle3_down');
  });
  it('falls once and stays down', () => {
    expect(shown(1n, { sinceMs: 0 }, 'left', 'defeated')).toEqual({ clip: 'defeat', frame: 0, flip: false });
    expect(shown(1n, { sinceMs: 60_000 }, 'left', 'defeated').frame).toBe(11);
  });
  it('mirrors its bounds with the picture', () => {
    expect(bossBounds(art, { clip: 'idle_right', frame: 0, flip: false })).toEqual({ left: -10, top: -58, width: 40, height: 60 });
    expect(bossBounds(art, { clip: 'idle_right', frame: 0, flip: true }).left).toBe(-30);
  });
});

describe('the drawings of the bosses', () => {
  const sides = ['down', 'right', 'up'];
  it.each(Object.entries(BOSS_ART))('%s stands, walks and falls, and every picture lies in one of its sheets', (_kind, drawn) => {
    for (const side of sides) for (const move of ['idle', 'walk']) expect(drawn.clips[`${move}_${side}`], `${move}_${side}`).toBeDefined();
    expect(drawn.clips.defeat).toBeDefined();
    for (const [name, { frames }] of Object.entries(drawn.clips)) for (const frame of frames) expect(drawn.sheets[drawn.cells[frame]![0]], name).toBeDefined();
  });
  it.each(['rime_stag', 'parasol_queen', 'river_giant', 'walking_ruin', 'storm_bird', 'crystal_wyrm'])('%s has an entrance and a change between its phases', kind => {
    expect(BOSS_ART[kind]!.clips.entrance!.frames.length).toBeGreaterThanOrEqual(8);
    expect(BOSS_ART[kind]!.clips.phase!.frames.length).toBeGreaterThanOrEqual(6);
    expect(BOSS_FACES.clips[kind]).toBeDefined();
  });
});
