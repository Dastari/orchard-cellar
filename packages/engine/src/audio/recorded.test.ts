import { readFileSync } from 'node:fs';
import { machines, spellSounds, spellAccent, spellPhases, toolVoice } from './sound-palette.js';
import { expect, it, vi } from 'vitest';
import { contactWindow, RecordedSounds, soundRandom, chooseTake, soundFor, soundMix, takes, type SoundAction } from './recorded.js';

const assets = new URL('../../../assets/', import.meta.url);
it('lists every item, animal, enemy and machine with a missing recording', () => {
  const manifest = JSON.parse(readFileSync(new URL('sfx/recordings/rights.json', assets), 'utf8')) as { file: string }[];
  const available = new Set(manifest.map(r => r.file));
  const missing = new Set<string>();
  const checks: Record<string, SoundAction[]> = {
    items: ['swing', 'strike'], machines: ['machine'], creatures: ['idle', 'alert', 'hurt', 'fall'],
    enemies: ['idle', 'alert', 'hurt', 'fall'], npcs: ['idle', 'alert', 'hurt', 'fall'],
  };
  for (const [table, actions] of Object.entries(checks)) {
    const rows = JSON.parse(readFileSync(new URL('content/' + table + '.json', assets), 'utf8')) as { id: string; material?: string }[];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) for (const action of actions) {
      const clip = soundFor({ kind: row.id, action, material: row.material ?? '' });
      if (!takes[clip] || !available.has(clip + '_1.mp3')) missing.add(row.id + '/' + action);
    }
  }
  for (const [clip, count] of Object.entries(takes)) {
    for (let i = 1; i <= count; i++) if (!available.has(clip + '_' + i + '.mp3')) missing.add(clip + '/' + i);
  }
  expect([...missing]).toEqual([]);
});

it('uses material and action fallbacks and does not repeat a take', () => {
  expect(soundFor({ action: 'strike', kind: 'unknown', material: 'wood' })).toBe('wood_hit');
  expect(soundFor({ action: 'step', kind: 'black_beach' })).toBe('step_black_sand');
  expect(soundFor({ action: 'swing', kind: 'item:silver_sword' })).toBe('blade');
  expect(soundFor({ action: 'strike', kind: 'copper_ore' })).toBe('metal_hit');
  expect(soundFor({ action: 'machine', kind: 'steam_engine' })).toBe('steam');
  for (const count of Object.values(takes)) for (let last = 1; last <= count; last++) {
    for (const value of [0, 0.3, 0.5, 0.999]) {
      const take = chooseTake(count, last, value);
      expect(take).toBeGreaterThanOrEqual(1);
      expect(take).toBeLessThanOrEqual(count);
      if (count > 1) expect(take).not.toBe(last);
    }
  }
});

it('separates the sliders and makes distant or obstructed sounds quieter', () => {
  const near = soundMix({ action: 'step' });
  const far = soundMix({ action: 'step', x: -8 });
  const hidden = soundMix({ action: 'step', x: -8, occluded: true });
  expect(far.pan).toBeLessThan(0);
  expect(far.gain).toBeLessThan(near.gain);
  expect(hidden.gain).toBeLessThan(far.gain);
  expect(hidden.cutoff).toBeLessThan(far.cutoff);
  expect(soundMix({ action: 'step', y: 18 }).gain).toBe(0);
  expect(soundMix({ action: 'button' }).bus).toBe('interface');
  expect(soundMix({ action: 'idle' }).bus).toBe('ambience');
  expect(soundMix({ action: 'block' }).priority).toBeGreaterThan(near.priority);
});

it('requires explicit coverage before shipping a tool, machine or spell', () => {
  const rows = (table: string) => JSON.parse(readFileSync(new URL('content/' + table + '.json', assets), 'utf8')) as
    { id: string; tool?: unknown; effect: string }[];
  const missing = [
    ...rows('items').filter(row => row.tool && !toolVoice(row.id)),
    ...rows('machines').filter(row => !Object.hasOwn(machines, row.id.replace(/^machine:/u, ''))),
    ...rows('spells').filter(row => !Object.hasOwn(spellSounds, row.id.replace(/^spell:/u, '')) || !Object.hasOwn(spellSounds, row.effect)),
  ].map(row => row.id);
  expect(missing).toEqual([]);
  for (const id of Object.keys(spellSounds)) {
    for (const phase of spellPhases) expect(takes[soundFor(spellAccent(id, phase))]).toBeGreaterThan(0);
    for (const material of ['soil', 'wood', 'stone', 'water', 'body']) {
      expect(takes[soundFor(spellAccent(id, 'impact', material))]).toBeGreaterThan(0);
    }
  }
});

it('replays the same variations with the same seed', () => {
  const sequence = (seed: number) => Array.from({ length: 40 }, soundRandom(seed));
  expect(sequence(42)).toEqual(sequence(42));
  expect(sequence(42)).not.toEqual(sequence(43));
  expect(new Set(sequence(0)).size).toBe(40);
  expect(sequence(42).every(value => value >= 0 && value < 1)).toBe(true);
});

it('retires delayed voices, discards late decodes and lets the next space play immediately', async () => {
  const { start, stop, sounds } = recordingRig();
  vi.stubGlobal('fetch', async () => new Response(new Uint8Array(8)));
  try {
    await sounds.play({ action: 'detail', recording: 'thunder', delay: 1.7 });
    const late = (['rain', 'river', 'gust', 'birds', 'town', 'shore'] as const)
      .map(recording => sounds.play({ action: 'detail', recording }));
    sounds.stop();
    expect(stop).toHaveBeenCalledWith(1.07);
    await sounds.play({ action: 'detail', recording: 'river' });
    await Promise.all(late);
    expect(start.mock.calls).toEqual([[2.7, 0, 8], [1, 0, 8]]);
  } finally { vi.unstubAllGlobals(); }
});

it('keeps one hoof or leaf contact per step without cutting the wind in the trees', () => {
  for (let take = 1; take <= 4; take++) {
    const hoof = contactWindow('step', 'hooves', take, 2.4);
    const leaf = contactWindow('step', 'leaves', take, 1.4);
    expect(hoof.offset + hoof.length).toBeLessThan(0.21);
    expect(leaf.length).toBeLessThan(0.32);
    expect(contactWindow('detail', 'leaves', take, 1.4)).toEqual({ offset: 0, length: 1.4 });
  }
});

it('crossfades repeated weather and fire instead of accumulating whole recordings', async () => {
  const { context, stop, ramp, sounds } = recordingRig();
  vi.stubGlobal('fetch', async () => new Response(new Uint8Array(8)));
  try {
    for (const at of [1, 7]) {
      context.currentTime = at;
      for (const recording of ['rain', 'coals', 'roof_rain'] as const) await sounds.play({ action: 'detail', recording });
    }
    expect(stop.mock.calls).toEqual([[7.55], [7.55], [7.55]]);
    expect(ramp).toHaveBeenCalledWith(0, 7.5);
    expect(ramp).toHaveBeenCalledWith(1, 1.22);
    expect(ramp).toHaveBeenCalledWith(0, 9);
  } finally { vi.unstubAllGlobals(); }
});

function recordingRig(random = 0.5) {
  const start = vi.fn(), stop = vi.fn(), ramp = vi.fn();
  const node = { connect: () => node, start, stop, playbackRate: { value: 1 }, frequency: { value: 0 }, pan: { value: 0 },
    gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: ramp, cancelScheduledValues: vi.fn(), setTargetAtTime: vi.fn() } };
  const context = { state: 'running', currentTime: 1, sampleRate: 44100, decodeAudioData: async () => ({ duration: 8 }),
    createGain: () => node, createStereoPanner: () => node, createBiquadFilter: () => node, createBufferSource: () => node };
  const bus = node as unknown as GainNode;
  const sounds = new RecordedSounds(context as unknown as AudioContext, { sfx: bus, interface: bus, ambience: bus }, bus, () => random);
  return { context, sounds, start, stop, ramp, node };
}

it('strikes the large bell always in one pitch and lets it ring out, while every other sound varies', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })));
  try {
    const { sounds, start, stop, node, context } = recordingRig(0.9);
    await sounds.play({ action: 'detail', recording: 'bell' }); expect(node.playbackRate.value).toBeCloseTo(1.024);
    for (let stroke = 0; stroke < 3; stroke++) { context.currentTime += 1.8; await sounds.play({ action: 'detail', recording: 'town_bell' }); expect(node.playbackRate.value).toBe(1); }
    // The alarm is two pitches of the same bell, and as loud as it says.
    for (const recording of ['town_bell_ding', 'town_bell_dong'] as const) { context.currentTime += .55; node.gain.value = .5; await sounds.play({ action: 'detail', recording, take: 2, gain: .6, delay: .25 }); expect([node.playbackRate.value, node.gain.value]).toEqual([1, soundMix({ action: 'detail', recording, gain: .6 }).gain]); expect(start).toHaveBeenLastCalledWith(context.currentTime + .25, 0, 8); }
    expect(start).toHaveBeenCalledTimes(6); expect(start).toHaveBeenLastCalledWith(expect.any(Number), 0, 8); expect(stop).not.toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); }
});

it('matches the ground or moving object before falling back to foliage or metal', () => {
  expect(['desert', 'blacksand', 'stone_bridge', 'oak_bridge', 'boardwalk', 'snow', 'bogmoss', 'leaffloor']
    .map(kind => soundFor({ action: 'step', kind }))).toEqual(['sand', 'step_black_sand', 'step_slab', 'step_oak', 'step_board', 'snow', 'step_moss', 'leaves']);
  expect(soundFor({ action: 'machine', kind: 'bread_oven' })).toBe('coals');
  expect(soundFor({ action: 'idle', kind: 'butterfly' })).toBe('leaves');
});

it('routes the new physical sounds independently from panels and chests', () => {
  for (const action of ['open', 'close'] as const) {
    expect(soundMix({ action, kind: 'garden_gate' })).toMatchObject({ bus: 'sfx', clip: 'latch' });
    expect(soundMix({ action, kind: 'door' })).toMatchObject({ bus: 'sfx', clip: 'door_heavy' });
    expect(soundFor({ action, kind: 'chest' })).toBe(action === 'open' ? 'door' : 'shut');
    expect(soundMix({ action, kind: 'inventory' }).bus).toBe('interface');
  }
  expect(soundFor({ action: 'step', kind: 'meadow' })).toBe('step_grass');
  expect(soundFor({ action: 'machine', kind: 'machine:rope_drive' })).toBe('rope_drive');
  expect(soundFor({ action: 'machine', kind: 'bucket_lift' })).toBe('bucket_lift');
  expect(contactWindow('swing', 'spyglass', 1, 0.68).offset).toBe(0.36);
  expect(contactWindow('swing', 'rope_pull', 2, 0.74)).toEqual({ offset: 0.23, length: 0.51 });
});
