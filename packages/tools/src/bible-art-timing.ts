import { PLAYS_HITS } from '@orchard/engine/actor-tags';

export interface DrawingTiming {
  readonly frames: Readonly<Record<string, number>>;
  /** Pictures a second for the groups that differ from `fps`. */
  readonly animationFps?: Readonly<Record<string, number>>;
  /** `false` for a group that plays once. */
  readonly animationLoop?: Readonly<Record<string, boolean>>;
}

/** What the drawing says about the time of its groups. A drawing that says nothing adds nothing to the sprite. */
export function drawingTiming(name: string, drawing: DrawingTiming, tags: readonly string[] = []): {
  readonly animationFps?: Readonly<Record<string, number>>;
  readonly animationLoop?: Readonly<Record<string, boolean>>;
  readonly tags?: readonly string[];
} {
  const { frames, animationFps = {}, animationLoop = {} } = drawing;
  for (const group of [...Object.keys(animationFps), ...Object.keys(animationLoop)]) {
    if (frames[group] === undefined) throw new Error(`${name}: ${group} has a speed or a loop, but no pictures`);
  }
  for (const [group, fps] of Object.entries(animationFps)) {
    if (!Number.isFinite(fps) || fps <= 0) throw new Error(`${name}: ${group} needs a speed above 0, not ${fps}`);
  }
  // Whoever draws a hit that plays once wants to see it in the game.
  const hits = Object.entries(animationLoop).some(([group, loop]) => group.startsWith('hit_') && !loop);
  return {
    ...(Object.keys(animationFps).length === 0 ? {} : { animationFps }),
    ...(Object.keys(animationLoop).length === 0 ? {} : { animationLoop }),
    ...(hits && !tags.includes(PLAYS_HITS) ? { tags: [...tags, PLAYS_HITS] } : {}),
  };
}
