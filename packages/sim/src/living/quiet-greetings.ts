/** First words that ask to be left alone. A small file of its own: the window of a talk needs them, and not the rest of the social rules. */
export const QUIET_GREETINGS = {
  curt: 'Not right now—please give me a little privacy.',
  busy: 'Excuse me, now is not a good moment.',
  brief: 'Not now.',
  withdrawn: 'I would rather keep to myself today.',
  distant: 'Please give me some space.',
} as const;
const quiet = new Set<string>(Object.values(QUIET_GREETINGS));
/** Whoever opens with such words does not welcome anybody in the same breath. */
export const wantsQuiet = (greeting: string | undefined): boolean => greeting !== undefined && quiet.has(greeting);
