/**
 * Browser half of `npm run music:render`. Renders one tracker song through the
 * exact runtime synth (MusicMixer + Sequencer + game bus levels and limiter) with
 * an OfflineAudioContext, then posts 16-bit PCM and level statistics back to the
 * Node driver. Runs only inside headless Chrome; never shipped with the game.
 */
import { DEFAULT_AUDIO_SETTINGS } from '@orchard/engine/audio/audio-bus';
import { MusicMixer } from '@orchard/engine/audio/music-synth';
import { arrangeForDevice, compileSong, Sequencer } from '@orchard/engine/audio/sequencer';
import { planJoin, bridge, inKey, markers, type ExitKind } from '@orchard/engine/audio/transitions';
import type { CompiledSong } from '@orchard/engine/audio/sequencer';
import type { SongSource } from '@orchard/engine/audio/types';
import { previewZones, type PreviewRecording } from './render-music-preview.js';

declare global {
  interface Window {
    renderSong(song: SongSource, sampleRate: number, passes: number, report: string, light: boolean, preview: boolean): Promise<void>;
  }
}

function levelStats(left: Float32Array, right: Float32Array, sampleRate: number): Record<string, number> {
  let peak = 0;
  let sum = 0;
  let clipped = 0;
  const window = Math.floor(sampleRate * 0.4);
  let loudestWindow = 0;
  // Compare successive 30 ms RMS windows, once per 5 ms. A sample peak at
  // a zero crossing is not a useful way to detect an audible discontinuity.
  const hop = Math.round(sampleRate * 0.005);
  let block = 0;
  const sums = [0];
  let drops = 0;
  let lastDrop = -Infinity;
  let firstDrop = -1;
  let windowSum = 0;
  for (let index = 0; index < left.length; index += 1) {
    const l = left[index] ?? 0;
    const r = right[index] ?? 0;
    const square = (l * l + r * r) / 2;
    peak = Math.max(peak, Math.abs(l), Math.abs(r));
    if (Math.abs(l) >= 0.999 || Math.abs(r) >= 0.999) clipped += 1;
    block += square;
    if ((index + 1) % hop === 0) {
      const n = sums.length;
      sums.push(sums[n - 1]! + block);
      block = 0;
      if (n >= 12) {
        const before = (sums[n - 6]! - sums[n - 12]!) / (hop * 6);
        const after = (sums[n]! - sums[n - 6]!) / (hop * 6);
        if (before > 1e-5 && after < before / 100 && n > lastDrop + 12) {
          if (drops++ === 0) firstDrop = Math.round(1000 * (n - 6) * hop / sampleRate);
          lastDrop = n;
        }
      }
    }
    sum += square;
    windowSum += square;
    if (index >= window) {
      const old = ((left[index - window] ?? 0) ** 2 + (right[index - window] ?? 0) ** 2) / 2;
      windowSum -= old;
    }
    if (index >= window) loudestWindow = Math.max(loudestWindow, windowSum / window);
  }
  const db = (value: number): number => Math.round(10 * Math.log10(Math.max(1e-12, value)) * 10) / 10;
  return {
    peakDbfs: Math.round(20 * Math.log10(Math.max(1e-9, peak)) * 10) / 10,
    rmsDbfs: db(sum / left.length),
    loudest400msDbfs: db(loudestWindow),
    clippedSamples: clipped, drops, firstDrop,
  };
}

window.renderSong = async (song, sampleRate, passes, report, light, preview) => {
  const recordings: PreviewRecording[] | undefined = preview
    ? await (await fetch('/output/music-preview/samples.json')).json()
    : undefined;
  // Listening walks use exactly the same tempo map, joins and decks as gameplay.
  const walk = (song as SongSource & { journey?: { song: string; step?: number; until?: number; kind?: ExitKind }[] }).journey;
  const parts: { cue: CompiledSong; at: number; step: number; stop: number; fade: boolean }[] = [];
  let end = 0;
  if (walk) {
    const cues = await Promise.all(walk.map(async item => {
      if (!/^[a-z0-9_]+$/u.test(item.song)) throw new Error('Invalid walk cue');
      return (await fetch('/packages/assets/music/' + item.song + '.song.json')).json() as Promise<SongSource>;
    }));
    for (const [i, item] of walk.entries()) {
      const previous = parts.at(-1);
      const cue = compileSong(previous && item.kind === 'death' ? inKey(cues[i]!, markers(previous.cue).tonic) : cues[i]!);
      let step = item.step ?? 0;
      if (previous) {
        const join = planJoin(previous.cue, cue, walk[i - 1]!.until ?? previous.cue.lengthSteps, item.kind);
        previous.stop = previous.at + previous.cue.secondsAt(join.exit) - previous.cue.secondsAt(previous.step);
        previous.fade = join.strategy !== 'silence';
        const link = bridge(join, cue);
        if (link) parts.push({ cue: link, at: previous.stop, step: 0, stop: previous.stop + link.lengthSeconds, fade: false });
        end = previous.stop + join.lead;
        step = item.step ?? join.entry;
      }
      parts.push({ cue, at: end, step, stop: end + cue.lengthSeconds - cue.secondsAt(step), fade: false });
      end = parts.at(-1)!.stop;
    }
  } else {
    const cue = compileSong(light ? arrangeForDevice(song, 4) : song);
    end = cue.lengthSeconds * passes;
    parts.push({ cue, at: 0, step: 0, stop: end, fade: false });
  }
  const seconds = end + 4;
  const context = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
  // Mirror the game bus: music volume → master volume → soft limiter.
  const music = context.createGain();
  music.gain.value = DEFAULT_AUDIO_SETTINGS.music;
  const master = context.createGain();
  master.gain.value = DEFAULT_AUDIO_SETTINGS.master;
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -6;
  limiter.knee.value = 8;
  limiter.ratio.value = 10;
  limiter.attack.value = 0.004;
  limiter.release.value = 0.18;
  music.connect(master).connect(limiter).connect(context.destination);
  const mixer = new MusicMixer(context, music);
  let voices = 0;
  const timelines: { sequencer: Sequencer; stop: number }[] = [];
  for (const { cue, at, step, stop, fade } of parts) {
    await mixer.samples.prepare(context, cue, '/packages/assets/music/', recordings && previewZones(cue, recordings));
    const deck = mixer.createDeck(cue);
    deck.fadeTo(1, 0.001, at, 1);
    if (fade) deck.fadeTo(0, 0.12, stop, 1);
    const sequencer = new Sequencer({
      currentTime: () => 0,
      setIntensity: (level, time, beat) => deck.setIntensity(level, time, beat),
      playVoice: (voice) => { voices += 1; deck.playVoice(voice); },
      setInterval: () => null,
      clearInterval: () => undefined,
    }, 0);
    sequencer.start(cue, { at, fromStep: step, loop: !walk && passes > 1 });
    timelines.push({ sequencer, stop });
  }
  // Bound scheduled nodes even for dense orchestrations. Suspend on the audio
  // clock, never wall time. Keep a full second in hand for negative humanisation.
  const schedule = (horizon: number) => {
    for (const { sequencer, stop } of timelines) sequencer.tick(Math.min(horizon, stop));
  };
  const started = performance.now();
  schedule(5);
  const pauses: Promise<void>[] = [];
  for (let at = 4; at + 1 < seconds; at += 4) {
    pauses.push(context.suspend(at).then(async () => {
      schedule(at + 5);
      await context.resume();
    }));
  }
  const [buffer] = await Promise.all([context.startRendering(), ...pauses]);
  for (const { sequencer } of timelines) sequencer.stop();
  const renderMs = performance.now() - started;
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  const pcm = new Int16Array(left.length * 2);
  for (let index = 0; index < left.length; index += 1) {
    pcm[index * 2] = Math.max(-32768, Math.min(32767, Math.round((left[index] ?? 0) * 32767)));
    pcm[index * 2 + 1] = Math.max(-32768, Math.min(32767, Math.round((right[index] ?? 0) * 32767)));
  }
  const stats = {
    song: song.name,
    seconds: Math.round(seconds * 10) / 10,
    voices,
    peakVoices: mixer.samples.peakVoices,
    steals: mixer.samples.steals,
    dropped: mixer.samples.dropped,
    decodedBytes: mixer.samples.decodedBytes,
    renderSpeed: Math.round(seconds * 1000 / renderMs * 10) / 10,
    ...levelStats(left, right, sampleRate),
  };
  await fetch(`${report}?stats=${encodeURIComponent(JSON.stringify(stats))}`, { method: 'POST', body: pcm.buffer });
};
