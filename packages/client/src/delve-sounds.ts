import type { WorldSound } from '@orchard/engine/audio/recorded';
import { delveFixtureTile, delveTrapState, isDelveTrap, type DelveFixtureKind, type DelveRoomNow, type DelveTheme } from '@orchard/sim';

const cue = (recording: NonNullable<WorldSound['recording']>, gain: number, pitch = 1, action: WorldSound['action'] = 'swing'): WorldSound => ({ action, recording, gain, pitch });
/** What breaks out of the floor sounds like the ground it comes from. */
const RISING: Readonly<Record<DelveTheme, WorldSound>> = {
  cave: cue('stone', 0.42, 0.86), roots: cue('wood_cracking', 0.36, 1.12), ice: cue('blade', 0.3, 1.3), drowned: cue('splash', 0.42, 0.9), volcanic: cue('steam', 0.36, 1.1), dungeon: cue('metal_hit', 0.34, 0.9), caps: cue('steam', 0.34, 1.35), sands: cue('stone', 0.38, 1.25),
};
const STONE_FALLS = cue('stone', 0.5, 0.62), DART_FLIES = cue('sweep', 0.34, 1.5), SEAL_WAKES = cue('thunder', 0.4, 0.8), SEAL_SLEEPS = cue('chime', 0.36, 0.7), DOORS_OPEN = cue('door_heavy', 0.5, 0.92, 'open'), BATS = cue('leaves', 0.3, 1.45);
/** What one hears when something in the room was moved. */
const MOVED: Partial<Readonly<Record<DelveFixtureKind, WorldSound>>> = {
  lever: cue('click', 0.5, 0.74), valve: cue('rope_drive', 0.42, 0.84), mirror: cue('latch', 0.42, 0.9), block: cue('stone', 0.42, 0.7), lamp: cue('coals', 0.34, 1.2), gate: cue('door_heavy', 0.6, 0.8, 'open'), chest: { action: 'open', kind: 'chest', gain: 0.6 }, vein: cue('hammer', 0.5),
};
/** How far one hears a trap, in tiles, and how many sounds may begin in one picture. */
const EARSHOT = 9, AT_ONCE = 3;

export interface DelveSoundScene {
  readonly room: DelveRoomNow; readonly roomKey: string; readonly tick: number; readonly doorsOpen: boolean;
  /** Where the listener stands, in tiles. */
  readonly tileX: number; readonly tileY: number;
}

/** Listens to a room of the Delve: what somebody moved, and the traps close by. A trap one hears is a trap one can learn. */
export class DelveSounds {
  private last: DelveSoundScene | null = null;

  hear(scene: DelveSoundScene, play: (sound: WorldSound, tileX: number, tileY: number) => void): void {
    const { room: { layout, marks }, tick } = scene, before = this.last;
    this.last = scene;
    // Whoever has just come in hears nothing of what was before.
    if (before === null || before.roomKey !== scene.roomKey || tick <= before.tick || tick - before.tick > 20) return;
    const heard: { readonly sound: WorldSound; readonly tileX: number; readonly tileY: number; readonly away: number }[] = [], struck = new Map<string, number>();
    const add = (sound: WorldSound, tileX: number, tileY: number, first = false): void => { heard.push({ sound, tileX, tileY, away: first ? -1 : Math.hypot(tileX - scene.tileX, tileY - scene.tileY) }); };
    for (const fixture of layout.fixtures) {
      if (isDelveTrap(fixture)) {
        const away = Math.hypot(fixture.tileX - scene.tileX, fixture.tileY - scene.tileY);
        if (away > EARSHOT || delveTrapState(fixture, tick, marks).phase !== 'strike' || delveTrapState(fixture, before.tick, before.room.marks).phase === 'strike') continue;
        // A whole row that strikes together is one sound: the nearest of it.
        const known = struck.get(fixture.kind), at = heard.length;
        if (known !== undefined && heard[known]!.away <= away) continue;
        add(fixture.kind === 'spikes' ? RISING[layout.theme] : fixture.kind === 'stones' ? STONE_FALLS : DART_FLIES, fixture.tileX, fixture.tileY);
        if (known !== undefined) heard[known] = heard.pop()!; else struck.set(fixture.kind, at);
        continue;
      }
      const mark = marks[fixture.id]!, old = before.room.marks[fixture.id];
      if (old === undefined || old === mark) continue;
      const tile = delveFixtureTile(fixture, marks);
      if (fixture.kind === 'seal') { if ((old === 0) !== (mark === 0)) add(mark === 0 ? SEAL_SLEEPS : SEAL_WAKES, tile.tileX, tile.tileY, true); }
      // Three tiles hold one gate.
      else if (fixture.kind === 'gate') { if (!heard.some(({ sound }) => sound === MOVED.gate)) add(MOVED.gate!, tile.tileX, tile.tileY, true); }
      else if (MOVED[fixture.kind] !== undefined) add(MOVED[fixture.kind]!, tile.tileX, tile.tileY, true);
    }
    if (scene.doorsOpen && !before.doorsOpen) { const { tileX, tileY } = layout.doorTiles.north; add(DOORS_OPEN, tileX, tileY, true); }
    for (const { kind, tileX, tileY } of layout.decor) if (kind === 'bats') {
      const near = (from: DelveSoundScene): boolean => Math.hypot(from.tileX - tileX, from.tileY - tileY) < 4;
      if (near(scene) && !near(before) && !this.flown.has(`${scene.roomKey}:${tileX}:${tileY}`)) { this.flown.add(`${scene.roomKey}:${tileX}:${tileY}`); add(BATS, tileX, tileY); }
    }
    for (const { sound, tileX, tileY } of heard.sort((a, b) => a.away - b.away).slice(0, AT_ONCE)) play(sound, tileX, tileY);
  }
  private readonly flown = new Set<string>();
}
