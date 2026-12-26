import { afterEach, describe, expect, it, vi } from 'vitest';
import { uiTestArt } from '../../ui/src/kit/lab/testing/art.js';
import { delveTestModel, delveTestRecord } from '../../ui/src/kit/lab/testing/delve.js';
import { DelveGate, delveClearRoom, type DelveGateModel, type DelveGateOptions } from './delve-gate.js';

const window = { cssWidth: 1280, cssHeight: 720, dpr: 1, uiWidth: 640, uiHeight: 360 }, away: DelveGateModel = { ...delveTestModel, run: null, offers: [], owned: [], near: false };
const open: DelveGate[] = [];
afterEach(() => { for (const gate of open.splice(0)) gate.dispose(); vi.useRealTimers(); });
async function made(more: Partial<DelveGateOptions> = {}) {
  const kit = await import('@orchard/ui/delve'), load = vi.fn(() => Promise.resolve(kit)), nothing = async (): Promise<void> => undefined, missing = vi.fn(), kept = new Map<string, string>();
  const gate = new DelveGate({ art: await uiTestArt(), open: () => true, free: () => true, missing, touch: () => false, still: () => true, load, storage: { getItem: key => kept.get(key) ?? null, setItem: (key, value) => { kept.set(key, value); } },
    pictures: new kit.DelvePictures(() => new Promise(() => undefined)), choose: nothing, leaveTrader: nothing, start: nothing, climb: nothing, enterDoor: () => undefined, face: () => undefined, figures: { item: () => undefined, player: () => undefined }, ...more });
  open.push(gate); return { gate, load, missing, kept };
}
const settled = async (): Promise<void> => { for (let turn = 0; turn < 4; turn += 1) await Promise.resolve(); };

describe('the gate of the Delve', () => {
  it('fetches nothing until a player comes near a way down', async () => {
    const { gate, load } = await made();
    gate.update(null, window, null); gate.update(away, window, 'a'); gate.update({ ...away, record: delveTestRecord, recent: false }, window, 'a'); expect(load).not.toHaveBeenCalled();
    gate.update({ ...away, near: true }, window, 'a'); gate.update({ ...away, near: true }, window, 'a'); expect(load).toHaveBeenCalledOnce();
  });
  it('opens the entrance as soon as it is here when the player asked before', async () => {
    const { gate, load } = await made();
    gate.update(away, window, 'a'); gate.open('entrance'); expect(gate.blocking).toBe(false); expect(load).toHaveBeenCalledOnce();
    await settled(); gate.update(away, window, 'a'); expect(gate.talking).toBe(true); expect(gate.choosing).toBe(false);
    gate.close(); expect(gate.talking).toBe(false);
  });
  it('says so when it cannot be fetched, and tries again later', async () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    const load = vi.fn(() => Promise.reject(new Error('gone'))), { gate, missing } = await made({ load });
    gate.update(away, window, 'a'); gate.open('entrance'); await settled(); expect(missing).toHaveBeenCalledOnce();
    gate.open('entrance'); expect(load).toHaveBeenCalledOnce(); vi.advanceTimersByTime(5_000); gate.open('entrance'); expect(load).toHaveBeenCalledTimes(2);
  });
  it('blocks the game for a choice at once and for the rest only where no other window is open', async () => {
    let free = true; const { gate } = await made({ free: () => free }), hosts = Object.fromEntries(gate.hosts().map(host => [host.id, host]));
    const model: DelveGateModel = { ...delveTestModel, near: false };
    gate.update(model, window, 'a'); await settled(); gate.update(model, window, 'a'); free = false;
    expect([hosts['delve-rewards']!.active(), hosts['delve-confirmation']!.active(), hosts['delve-run']!.active()]).toEqual([true, false, false]);
    const fight: DelveGateModel = { ...model, offers: [], run: { ...model.run!, phase: 'combat' } };
    gate.update(fight, window, 'a'); expect(hosts['delve-run']!.active()).toBe(false); free = true; expect(hosts['delve-run']!.active()).toBe(true); expect(hosts['delve-run']!.blocking()).toBe(false);
    gate.open('leave'); expect(gate.talking).toBe(true); expect(hosts['delve-run']!.active()).toBe(false); free = false; expect(gate.blocking).toBe(false);
  });
  it('remembers for each character which ending was put away', async () => {
    const { gate, kept } = await made(), ended: DelveGateModel = { ...away, record: delveTestRecord, recent: true };
    gate.update(ended, window, 'a'); await settled(); gate.update(ended, window, 'a'); expect(gate.talking).toBe(true); gate.close();
    gate.update(ended, window, 'a'); expect(gate.talking).toBe(false); expect([...kept]).toEqual([['orchard.delve-ending:a', '7']]);
  });
});

it('keeps the plate, the signs and the boons off the effects, the map and the bars', () => {
  const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
  const places = { map: at(510, 4, 126, 112), effects: null, bars: at(172, 293, 68, 25), target: null, rest: [at(171, 325, 297, 27)] };
  expect(delveClearRoom(places, 640, 360, [at(1, 2, 3, 4)])).toEqual({ ribbonRight: 130, ribbonBottom: 0, mapLeft: 510, mapBottom: 116, bars: { x: 172, y: 293, w: 68, h: 25 }, taken: [{ x: 171, y: 325, w: 297, h: 27 }, { x: 1, y: 2, w: 3, h: 4 }] });
  expect(delveClearRoom({ ...places, effects: at(4, 4, 80, 20), target: at(400, 290, 68, 25) }, 640, 360, [])).toMatchObject({ ribbonBottom: 24, taken: expect.arrayContaining([{ x: 400, y: 290, w: 68, h: 25 }]) });
  expect(delveClearRoom(null, 640, 360, [])).toMatchObject({ ribbonRight: 0, mapLeft: 640 });
});
