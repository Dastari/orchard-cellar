import { describe, expect, it } from 'vitest';
import { UI_MACHINE_SAMPLES } from '../../lab/machine-samples.js';
import { UI_LAB_WORKS } from '../../lab/machine-works.js';
import type { UiMachineModel } from './model.js';
import { uiPoweredMachineModel } from './powered.js';
import { uiStationModel } from './stations.js';

/** UI-D6: how long something still takes is for whoever has a watch or a clock. That it works, and how far it is, is
 * for everybody. */
const stations = Object.entries(UI_MACHINE_SAMPLES).flatMap(([machine, states]) => Object.entries(states)
  .flatMap(([state, sample]) => { const { facts } = sample(); return facts ? [[`${machine}/${state}`, uiStationModel(facts), uiStationModel({ ...facts, clock: false })] as const] : []; }));
const powered = Object.entries(UI_LAB_WORKS).flatMap(([machine, states]) => Object.entries(states)
  .map(([state, facts]) => [`${machine}/${state}`, uiPoweredMachineModel(facts()), uiPoweredMachineModel({ ...facts(), clock: false })] as const));

/** Every line of a window that may say how long something still takes. */
const lines = ({ status, cards }: UiMachineModel) => [status.time ?? '', status.title, status.text ?? '', ...cards.flatMap(card => card.parts.flatMap(part =>
  part.kind === 'fuel' ? [part.head, part.line] : part.kind === 'supply' ? [part.value] : part.kind === 'pair' && /in$/u.test(part.name) ? [part.value] : []))];
const TIME = /\d+ (?:s|min|h|days)\b/u;

describe('time left in the machine windows', () => {
  it.each([...stations, ...powered])('%s says no time without a watch or a clock', (_, __, blind) => {
    // A barrel that is ready to seal names how long one batch takes: that is its recipe, not a time that runs.
    expect(lines(blind).filter(line => TIME.test(line) && !/No peeking/u.test(line))).toEqual([]);
  });
  it.each([...stations, ...powered])('%s keeps its words, its bar and its buttons', (_, model, blind) => {
    const { time: _time, ...status } = model.status, { time: _none, ...left } = blind.status;
    expect(left).toEqual(status);
    expect(blind.controls).toEqual(model.controls);
    expect({ ...blind, status: null, cards: null }).toEqual({ ...model, status: null, cards: null });
  });
  it('tells it to whoever can tell the time', () => {
    const said = (name: string) => lines(stations.find(([id]) => id === name)![1]).filter(line => TIME.test(line));
    expect(said('furnace/working')).toEqual(['2 min', 'Burns 7 min more', '27 min']);
    expect(said('barrel/curing').length).toBe(2);
  });
  it('says why a line has no time', () => {
    const [, , blind] = stations.find(([id]) => id === 'barrel/curing')!;
    expect(blind.cards[1]!.parts).toContainEqual({ kind: 'pair', name: 'Ready in', value: 'no clock', tone: 'text' });
    const [, , fire] = stations.find(([id]) => id === 'furnace/working')!;
    expect(fire.cards[0]!.parts[0]).toMatchObject({ head: 'Burning', left: expect.any(Number) });
  });
});
