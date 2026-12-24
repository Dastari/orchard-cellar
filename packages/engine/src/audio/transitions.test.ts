import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { compileSong } from './sequencer.js';
import { bridge, inKey, markers, planJoin, RecoveryMusic, withTension } from './transitions.js';

const music = new URL('../../../assets/music/', import.meta.url);
const cues = readdirSync(music).filter(n => n.endsWith('.song.json'))
  .map(n => compileSong(JSON.parse(readFileSync(new URL(n, music), 'utf8'))));

it('plans a bounded handoff between every pair of scores, including mixed meters', () => {
  for (const from of cues) for (const to of cues) {
    const step = from.lengthSteps * 0.423;
    const join = planJoin(from, to, step);
    const start = from.barSteps.findLast(b => b <= join.exit)!;
    if (!(join.wait >= 0 && join.exit <= from.lengthSteps && (join.exit - start) % from.beatAt(start) === 0
      && to.barSteps.includes(join.entry) && join.entry < to.lengthSteps)) throw new Error(from.source.name + ' → ' + to.source.name);
    const link = bridge(join, to);
    if (link?.channels.some(c => !c.sample)) throw new Error('Unsampled bridge');
    if (link && (!Number.isFinite(link.lengthSeconds) || link.notes.some(n => n.startSeconds + n.durationSeconds > link.lengthSeconds + 1e-7))) {
      throw new Error('Invalid bridge duration');
    }
  }
});

it('lands all endings on the incoming tonic and leaves a real gap on return', () => {
  for (const cue of cues.filter(c => markers(c).closingStep !== undefined)) {
    const close = markers(cue).closingStep!;
    for (let tonic = 0; tonic < 12; tonic++) {
      const final = compileSong(inKey(cue.source, tonic));
      expect(final.notes.at(-1)!.step).toBe(close);
      expect(final.notes.at(-1)!.midi % 12).toBe(tonic);
    }
    expect(cue.secondsAt(close)).toBeGreaterThanOrEqual(close === 20 ? 5 : 9);
    expect(cue.secondsAt(close)).toBeLessThan(close === 20 ? 6 : 12);
    expect(planJoin(cue, cues[0]!, cue.lengthSteps, 'calm').lead).toBeGreaterThanOrEqual(3);
  }
});

it('rotates laments, shortens repeated losses, and gives movement two continuous seconds', () => {
  const state = new RecoveryMusic();
  expect(state.choose(0, () => 0)).toBe('draft_empty');
  expect(state.choose(40)).toBe('draft_repeat');
  expect(state.choose(240, () => 0)).toBe('draft_grief');
  expect(state.interrupt(241, true, false)).toBe(false);
  expect(state.interrupt(242, false, false)).toBe(false);
  expect(state.interrupt(245, true, false)).toBe(false);
  expect(state.interrupt(247, true, false)).toBe(true);
  expect(state.interrupt(248, false, true)).toBe(true);
});

it('adds a quiet first layer on the original bar grid without rewriting an area melody', () => {
  const day = cues.find(c => c.source.name === 'audition_day')!;
  const arranged = withTension(day);
  expect(arranged.source.channels.at(-1)).toMatchObject({ patch: 'strings', sample: 'basses', layer: 1 });
  expect(arranged.notes.filter(note => note.channel < day.channels.length)).toEqual(day.notes);
  expect(arranged.notes.some(note => note.channel === day.channels.length)).toBe(true);
  expect(arranged.barSteps).toEqual(day.barSteps);
  expect(withTension(arranged)).toBe(arranged);
});
