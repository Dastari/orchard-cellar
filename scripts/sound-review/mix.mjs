/* global OfflineAudioContext, fetch */
import { DEFAULT_AUDIO_SETTINGS } from '../../packages/engine/src/audio/audio-bus.ts';
import { RecordedSounds, takes } from '../../packages/engine/src/audio/recorded.ts';
import { GameAudioEvents } from '../../packages/client/src/game-audio.ts';
import { dayProgressAtClockTime, TILE_SIZE_FIXED } from '@orchard/sim';
import { compare, groups, random, reel, scenes } from './reels.mjs';

// Run the real ambient scheduler on a walk with two pauses. Only the study
// replaces recordings. No additional sources or beds behind the game mix.
function walk([name, biome, hour, oldDetail, detail], seed) {
  const cave = biome === 'cave', events = [];
  const scene = { biome, space: 1, day: dayProgressAtClockTime(hour), cave, indoor: false, raining: false,
    mount: null, window: null, balance: 0n, npcs: [], machines: [], walls: [] };
  let time = 0, x = 0;
  const audio = new GameAudioEvents(event => {
    const recording = event.action === 'step' ? (cave ? 'slab' : biome === 'beach' ? 'blacksand' : 'grass')
      : event.recording === oldDetail ? detail : event.recording;
    events.push([time, { ...event, recording }]);
  }, random(seed));
  for (let frame = 0; frame < 800; frame++) {
    time = frame / 20;
    if (time > 4 && time < 8 || time > 21 && time < 25) x += 0.1 * TILE_SIZE_FIXED;
    audio.observe(frame * 50, { x, y: 0 }, scene);
  }
  return { name, events, seconds: 40 };
}

async function render({ name, events, seconds }) {
  const rate = 44100, ctx = new OfflineAudioContext(2, seconds * rate, rate);
  const master = ctx.createGain(), limiter = ctx.createDynamicsCompressor();
  master.gain.value = DEFAULT_AUDIO_SETTINGS.master;
  for (const [key, value] of Object.entries({ threshold: -6, knee: 8, ratio: 10, attack: .004, release: .18 }))
    limiter[key].value = value;
  master.connect(limiter).connect(ctx.destination);
  const buses = {};
  for (const id of ['sfx', 'ambience', 'interface']) {
    const bus = ctx.createGain();
    bus.gain.value = DEFAULT_AUDIO_SETTINGS[id];
    bus.connect(master);
    buses[id] = bus;
  }
  // Suspend the clock at each event so decoding takes no game time. Only the
  // transport state differs from a running AudioContext.
  const transport = new Proxy(ctx, { get(target, key) {
    if (key === 'state') return 'running';
    const value = target[key];
    return typeof value === 'function' ? value.bind(target) : value;
  } });
  const sounds = new RecordedSounds(transport, buses, ctx.createGain(), random(8157));
  const frames = new Map();
  for (const [time, event] of events) {
    if (!frames.has(time)) frames.set(time, []);
    frames.get(time).push(event);
  }
  const pauses = [...frames].map(([time, frame]) => [ctx.suspend(time), frame]);
  const result = ctx.startRendering();
  for (const [paused, frame] of pauses) {
    await paused;
    await Promise.all(frame.map(event => sounds.play(event)));
    await ctx.resume();
  }
  const buffer = await result, pcm = new Float32Array(buffer.length * 2);
  for (let c = 0; c < 2; c++) {
    const samples = buffer.getChannelData(c);
    for (let i = 0; i < samples.length; i++) pcm[2 * i + c] = samples[i];
  }
  await fetch('/mix/' + name, { method: 'POST', body: pcm });
  return { name, seconds, events };
}

export async function listen(available) {
  const reels = groups.flatMap(group => compare(reel(group), available));
  for (const scene of scenes) {
    // Pick a quiet end between calls, with both the featured detail and another local sound.
    let choice;
    for (let seed = 11000; seed < 14000; ++seed) {
      const candidate = walk(scene, seed);
      const details = candidate.events.filter(([, e]) => e.action === 'detail');
      const kinds = new Set(details.map(([, e]) => e.recording));
      if (details.filter(([, e]) => e.recording === scene[4]).length >= 2 && kinds.size > 1 && details.at(-1)[0] < 30) {
        choice = { ...candidate, seed };
        break;
      }
    }
    if (!choice) throw new Error('No complete ambience run for ' + scene[0]);
    reels.push(...compare(choice, available, scene[4]));
  }
  for (const job of reels) for (const [, { recording }] of job.events) takes[recording] ??= 2;
  const log = [];
  for (const job of reels) log.push({ ...await render(job), seed: job.seed });
  return log;
}
