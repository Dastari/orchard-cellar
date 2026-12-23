import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { sampleZone } from './sample-bank.js';
import { measurements } from './sample-measurements.js';
import { compileSong, humanizeNote } from './sequencer.js';

const root = new URL('../../../assets/music/', import.meta.url);

it('keeps measured attack and sustain points tied to their actual recordings', () => {
  for (const [file, meta] of Object.entries(measurements)) {
    const audio = readFileSync(new URL(file, root));
    expect(createHash('sha256').update(audio).digest('hex'), file).toBe(meta.sha256);
    if (meta.loop) {
      const [start, end] = meta.loop;
      expect(start).toBeGreaterThan(meta.edge);
      expect(end).toBeLessThan(meta.frames);
      expect(end - start).toBeGreaterThan(meta.rate / 2);
    }
  }
});

it('checks effective pitch, pedal, release, choke groups, looping and attacks in every cue', () => {
  const issues: string[] = [];
  for (const file of readdirSync(root).filter(name => name.endsWith('.song.json'))) {
    const song = compileSong(JSON.parse(readFileSync(new URL(file, root), 'utf8')));
    const groups = new Map<number, number>();
    for (const n of song.notes) {
      const channel = song.source.channels[n.channel]!;
      const name = channel.sample;
      if (!name) continue;
      const { file: zone, offset, root: pitch, instrument } = sampleZone(name, n.midi, n.velocity, n.take);
      const meta = measurements[zone]!;
      const where = file + ' step ' + n.step + ' ' + zone;
      const seconds = meta.frames / meta.rate;
      const cents = Math.max(0, n.effects?.slideCents ?? 0, n.effects?.bendCents ?? 0) + (n.effects?.vibratoCents ?? 0);
      const speed = 2 ** ((n.midi - pitch + cents / 100) / 12);
      const attack = (meta.edge / meta.rate - offset) / speed;
      const release = n.releaseSeconds ?? instrument.release;
      const hold = n.durationSeconds + (n.holdSeconds ?? 0);
      const length = (seconds - Math.max(offset, (n.effects?.legatoMs ?? 0) / 1000)) / speed;
      if (instrument.loop && (instrument.loop[0] >= instrument.loop[1] || instrument.loop[1] > seconds)) issues.push(where + ' loop');
      if (attack > 0.005) issues.push(where + ' late');
      if ((song.source.character === 'boss' || song.source.character === 'combat') && channel.articulation === 'oneShot'
        && humanizeNote(song, n, 0).offsetSeconds !== 0) issues.push(where + ' moved beat');
      if (channel.articulation) continue;
      if (!instrument.loop && length < hold + 0.05) issues.push(where + ' early sample end');
      if (release < 0.05) issues.push(where + ' abrupt release');
      if (channel.chokeGroup) {
        const start = n.startSeconds;
        if ((groups.get(channel.chokeGroup) ?? 0) > start + 0.001) issues.push(where + ' cuts previous note');
        groups.set(channel.chokeGroup, start + hold);
      }
    }
  }
  expect(issues).toEqual([]);
});

it('keeps the two hands together and leaves space for other parts on the shared pulse', () => {
  const issues = [];
  for (const file of readdirSync(root).filter(name => name.endsWith('.song.json'))) {
    const song = compileSong(JSON.parse(readFileSync(new URL(file, root), 'utf8')));
    if (!song.source.sharedPulse) continue;
    const rows = new Map<number, Set<number>>();
    const hands = new Map<number, number>();
    const piano = song.channels.filter(c => c.sample === 'grand');
    for (const channel of piano) {
      expect(channel.pan).toBe(0);
      expect(channel.sends).toEqual(piano[0]!.sends);
    }
    for (const note of song.notes) {
      if (note.effects?.grace) continue;
      const index = note.step;
      if (song.channels[note.channel]!.sample === 'grand') {
        const time = humanizeNote(song, note, 0).offsetSeconds;
        expect(hands.get(index) ?? time).toBe(time);
        hands.set(index, time);
        expect(Math.abs(note.startSeconds - song.secondsAt(index) + time)).toBeLessThan(0.031);
      }
      const parts = rows.get(index) ?? new Set<number>();
      parts.add(note.channel);
      rows.set(index, parts);
    }
    for (const [index, parts] of rows) {
      const next = rows.get((index + 1) % song.lengthSteps);
      if (next && [...next].some(a => [...parts].some(b => a !== b))) issues.push(file + ' step ' + index);
    }
  }
  expect(issues).toEqual([]);
});
