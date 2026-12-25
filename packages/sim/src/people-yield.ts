/** What a blow does to somebody who gives up in time. */
export interface FinishingBlow {
  /** Health it takes. Whoever gives up is out of the fight, so the blow counts for all they had left. */
  readonly applied: number;
  readonly gaveUp: boolean;
}
export const GIVES_UP = 'gives_up';

/** `staggers`: a blow out of nowhere on somebody strong. They stay on their feet after it, so they do not give up either. */
export function finishingBlow(health: number, maximumHealth: number, blow: number, givesUpBelowPermille?: number, staggers = false): FinishingBlow {
  const taken = Math.min(health, blow), left = health - taken;
  if (givesUpBelowPermille === undefined || staggers && left > 0 || left * 1_000 >= maximumHealth * givesUpBelowPermille) return { applied: taken, gaveUp: false };
  return { applied: health, gaveUp: true };
}
