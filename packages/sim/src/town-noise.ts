import type { TownLawDefinition } from './content/town-law-definition.js';
import type { LureTurn } from './lure.js';
import { LOUD_TILES } from './noises.js';
import { TILE_SIZE_FIXED } from './state.js';
import { onWatch } from './town-law.js';

/** How a town listens (wiki: Roadmap/Stealth and Thievery/Noise and Force). A noise is never a crime. It only brings eyes, and what counts is what they then see. */
export type NoiseWhere =
  /** A street by day, or a house where everybody may be. */ | 'open'
  /** A shop that is shut or a private room, or hands at a thing that is not theirs. */ | 'shut'
  /** A street by night. */ | 'night';
export interface TownAnswer {
  /** What those who are awake in the same room do. */ readonly people: 'nothing' | 'turn' | 'wonder';
  /** What the guards on duty do: those who hear it turn round, or one of them comes and looks. */ readonly guard: 'nothing' | 'turn' | 'come';
  /** Whether it is loud enough to wake somebody who hears it asleep. */ readonly wakes: boolean;
}
/** `reach` is that of the noise itself, in fixed units, as on a dry day. */
export function townAnswer(where: NoiseWhere, reach: number): TownAnswer {
  const loud = reach >= LOUD_TILES * TILE_SIZE_FIXED;
  return {
    people: where === 'shut' ? 'wonder' : loud ? 'turn' : 'nothing',
    guard: loud ? 'come' : where === 'night' ? 'turn' : 'nothing',
    wakes: loud,
  };
}
/** Something thrown on purpose clacks as loud everywhere. The first draws the guard who hears it, the ones after only turn heads. It never says anything about who threw it. */
export const lureAnswer = (turn: LureTurn): TownAnswer => ({ people: 'turn', guard: turn === 1 ? 'come' : 'turn', wakes: false });
export const isNight = (law: TownLawDefinition, hour: number): boolean => onWatch(hour, { fromHour: law.noise.nightFromHour, untilHour: law.noise.nightUntilHour });
