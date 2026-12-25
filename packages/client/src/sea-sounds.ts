import type { SeaSight } from '@orchard/engine/sea-life';
import type { WorldSound } from '@orchard/engine/audio/recorded';

/** One sound of the sea: what it is and where it comes from, in map tiles. */
export interface SeaSound { readonly event: WorldSound; readonly x: number; readonly y: number }
/** A ferry in sight. `lying` is true at a quay. */
export interface FerryHeard { readonly id: string; readonly x: number; readonly y: number; readonly lying: boolean }

/** Seconds between two strokes of one buoy, and between two cries of the gulls. */
const BUOY = 7, CRY = 5;
/** Frames in which something comes out of the water or falls back into it. */
const SPLASH: Readonly<Record<string, { readonly at: readonly number[]; readonly event: WorldSound }>> = {
  sea_whale: { at: [2], event: { action: 'detail', recording: 'steam', gain: .55, pitch: .62 } },
  sea_dolphin: { at: [1, 11], event: { action: 'detail', recording: 'splash', gain: .3, pitch: 1.25 } },
};

/**
 * Voices of the sea: a bell on every buoy, gulls, the breath of a whale, and the ferry bell on leaving and on coming in.
 * They follow what is on the screen, so one hears what one sees.
 */
export class SeaVoices {
  private strokes = new Map<string, number>(); private frames = new Map<string, number>(); private ferries = new Map<string, boolean>(); private cries = 0;
  constructor(private readonly random = Math.random) {}

  hear(seconds: number, { low, high, standing }: { readonly low: readonly SeaSight[]; readonly high: readonly SeaSight[]; readonly standing: readonly SeaSight[] }, ferries: readonly FerryHeard[]): readonly SeaSound[] {
    const sounds: SeaSound[] = [], strokes = new Map<string, number>(), frames = new Map<string, number>(), lying = new Map<string, boolean>();
    for (const { asset, group, x, y } of standing) if (asset === 'sea_buoy') {
      const key = `${x},${y}`, stroke = Math.floor(seconds / BUOY + (x * 7 + y * 3) % 10 / 10), before = this.strokes.get(key);
      strokes.set(key, stroke);
      // One side rings lower than the other, as one side is red and the other green.
      if (before !== undefined && stroke !== before) sounds.push({ x, y, event: { action: 'detail', recording: 'bell', gain: .22, pitch: group === 'red' ? .82 : 1.12 } });
    }
    for (const { asset, frame, x, y } of low) {
      const splash = SPLASH[asset]; if (splash === undefined) continue;
      const key = `${asset}:${x.toFixed(1)},${y.toFixed(1)}`, before = this.frames.get(key) ?? -1;
      frames.set(key, frame);
      if (splash.at.some(at => before < at && frame >= at && frame < at + 3)) sounds.push({ x, y, event: splash.event });
    }
    if (high.length > 0 && seconds >= this.cries) {
      const bird = high[Math.min(high.length - 1, Math.floor(this.random() * high.length))]!;
      if (this.cries > 0) sounds.push({ x: bird.x, y: bird.y, event: { action: 'detail', recording: 'gull', gain: .3, pitch: .92 + this.random() * .16 } });
      this.cries = seconds + CRY * (.6 + this.random());
    }
    for (const ferry of ferries) {
      const before = this.ferries.get(ferry.id); lying.set(ferry.id, ferry.lying);
      if (before !== undefined && before !== ferry.lying) for (const [stroke, delay] of [0, .55].entries()) sounds.push({ x: ferry.x, y: ferry.y, event: { action: 'arrival', recording: 'bell', gain: stroke === 0 ? .6 : .45, pitch: .7, delay } });
    }
    this.strokes = strokes; this.frames = frames; this.ferries = lying;
    return sounds;
  }
}
