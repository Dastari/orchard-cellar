import { delveSealsLit, delveRoomNow, delveTrapState, DELVE_THEMES, generateDelveRoom, isDelveTrap, readDelveMarks, writeDelveMarks, type DelveMarks, type DelveRoomKind, type DelveTheme } from '@orchard/sim';
import type { WorldSound } from '@orchard/engine/audio/recorded';
import { describe, expect, it } from 'vitest';
import { DelveSounds } from './delve-sounds.js';

const roomAt = (kind: DelveRoomKind, theme: DelveTheme, seed: number, change: (marks: number[], room: ReturnType<typeof generateDelveRoom>) => DelveMarks = marks => marks) => {
  const roomNumber = kind === 'boss' ? 3 : 1, layout = generateDelveRoom(seed, roomNumber, kind, theme);
  return delveRoomNow({ seed, roomNumber, roomKind: kind, theme, marks: writeDelveMarks(layout, change([...readDelveMarks(layout, '')], layout)) })!;
};
const listen = (ears: DelveSounds, scene: Parameters<DelveSounds['hear']>[0]): WorldSound[] => { const heard: WorldSound[] = []; ears.hear(scene, sound => heard.push(sound)); return heard; };

describe('the sounds of a Delve', () => {
  it('lets one hear the traps close by, one sound for a whole row, and none from afar', () => {
    for (const theme of DELVE_THEMES) {
      const room = roomAt('trap', theme, 3), spikes = room.layout.fixtures.filter(isDelveTrap).find(fixture => fixture.kind === 'spikes')!;
      const count = (tileX: number, tileY: number): number => {
        const ears = new DelveSounds(); let sounds = 0;
        for (let tick = 0; tick < 72; tick += 1) sounds += listen(ears, { room, roomKey: 'a', tick, doorsOpen: true, tileX, tileY }).length;
        return sounds;
      };
      const strikes = new Set(room.layout.fixtures.filter(isDelveTrap).filter(trap => Math.hypot(trap.tileX - spikes.tileX, trap.tileY - spikes.tileY) <= 9)
        .flatMap(trap => Array.from({ length: 71 }, (_, tick) => tick + 1).filter(tick => delveTrapState(trap, tick).phase === 'strike' && delveTrapState(trap, tick - 1).phase !== 'strike').map(tick => `${trap.kind}:${tick}`)));
      expect(count(spikes.tileX, spikes.tileY), theme).toBe(strikes.size); expect(strikes.size).toBeGreaterThan(0);
      expect(count(-40, -40)).toBe(0);
    }
  });
  it('sounds once when something was moved, when the guardian wakes its hall and when the doors open', () => {
    const ears = new DelveSounds(), at = { roomKey: 'hall', tileX: -40, tileY: -40, doorsOpen: false }, asleep = roomAt('boss', 'ice', 5), awake = roomAt('boss', 'ice', 5, (marks, layout) => delveSealsLit(layout, marks, 1, 9n));
    expect(listen(ears, { ...at, room: asleep, tick: 1 })).toEqual([]);
    expect(listen(ears, { ...at, room: awake, tick: 2 }).map(sound => sound.recording)).toEqual(['thunder']);
    expect(listen(ears, { ...at, room: awake, tick: 3 })).toEqual([]);
    expect(listen(ears, { ...at, room: asleep, tick: 4 }).map(sound => sound.recording)).toEqual(['chime']);
    expect(listen(ears, { ...at, room: asleep, tick: 5, doorsOpen: true }).map(sound => sound.recording)).toEqual(['door_heavy']);
    const opened = roomAt('puzzle', 'cave', 5, (marks, layout) => { for (const fixture of layout.fixtures) if (fixture.kind === 'gate') marks[fixture.id] = 1; return marks; }), shut = roomAt('puzzle', 'cave', 5);
    if (shut.layout.puzzle !== 'water') { const others = new DelveSounds(); listen(others, { ...at, room: shut, tick: 1 }); expect(listen(others, { ...at, room: opened, tick: 2 })).toHaveLength(1); }
  });
  it('says nothing about what happened before one came in', () => {
    const ears = new DelveSounds(), scene = { room: roomAt('trap', 'cave', 3), tileX: 16, tileY: 16, doorsOpen: true };
    listen(ears, { ...scene, roomKey: 'a', tick: 10 });
    expect(listen(ears, { ...scene, roomKey: 'b', tick: 11 })).toEqual([]);
    expect(listen(ears, { ...scene, roomKey: 'b', tick: 400 })).toEqual([]);
  });
});
