import { AUTHORITY_HZ } from './net-timing.js';

/**
 * The alarm of the bell of Willowharbour. The world writes it down as one line of public speech, and every screen makes strokes and a swinging bell of it.
 * It says that something is wrong in the town, never who did it and never where.
 */
export const TOWN_ALARM = {
  /** The kind of its line of speech. */ speech: 'bell',
  /** The number of a space that nobody can be in. The line lies there, so that street and houses hear one bell and nobody is asked where they are. */ spaceId: 0xffff,
  words: 'The watch rings the bell.',
  /** From one alarm to the next at least three real minutes. */ quietTicks: 180 * AUTHORITY_HZ,
} as const;
