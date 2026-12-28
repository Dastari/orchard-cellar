import { VITAL_STEPS, vitalStep } from '@orchard/sim/vital-steps';
import { t } from 'spacetimedb/server';
import type { WorldReducerContext } from './index.js';

/** Added to where somebody stands, so that only whoever sees them is told (wiki: Decisions/UI-D9). */
export const SHOWN_VITALS = {
  healthStep: t.u8().default(VITAL_STEPS),
  manaStep: t.u8().default(VITAL_STEPS),
};
export const WHOLE_VITALS = { healthStep: VITAL_STEPS, manaStep: VITAL_STEPS };

type Context = Pick<WorldReducerContext, 'db'>;
interface Vitals { readonly healthCenti: number; readonly maxHealthCenti: number; readonly manaCenti: number; readonly maxManaCenti: number }
/** Says how somebody is doing where a step has changed. Most of the time nothing has, and nothing is written. */
export function showVitals(ctx: Context, identities: Iterable<WorldReducerContext['sender']>, vitalsOf: (identity: WorldReducerContext['sender']) => Vitals | null): void {
  for (const identity of identities) {
    const position = ctx.db.player_position.identity.find(identity), vitals = position === null ? null : vitalsOf(identity);
    if (position === null || vitals === null) continue;
    const healthStep = vitalStep(vitals.healthCenti, vitals.maxHealthCenti), manaStep = vitalStep(vitals.manaCenti, vitals.maxManaCenti);
    if (position.healthStep !== healthStep || position.manaStep !== manaStep) ctx.db.player_position.identity.update({ ...position, healthStep, manaStep });
  }
}
