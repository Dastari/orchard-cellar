/**
 * Definitions that a release takes out of the world on purpose. The release of the content (`content-head-release.ts`) deletes exactly these
 * and keeps or refuses everything else that this checkout does not have; the start of a rehearsal (`release-map/start.ts`) leaves out exactly
 * these and stops at every other one. A name stays here after its release: an older candidate is still read with it.
 */
export const GONE_ON_PURPOSE: ReadonlyMap<string, string> = new Map([
  ['combat_ability:elite_bound', 'an elite of 0.111 that held its friends together; since 0.112 elites have a stone shield, frost, mirrors, rage or a call for help, and nothing names this one'],
  ['combat_ability:elite_rally', 'an elite of 0.111 that drove its friends on; replaced in 0.112 like elite_bound'],
  ['combat_ability:elite_shell', 'an elite of 0.111 with a shell; since 0.112 elite_stone_shield does this'],
]);

/** Whether a definition that this checkout does not have was meant to go. */
export const goneOnPurpose = (id: string): boolean => GONE_ON_PURPOSE.has(id);

/** The rows of a world that this checkout does not have and that nobody has put on the list. */
export function lostRows<Row extends { readonly id: string }>(world: readonly Row[], ours: ReadonlySet<string>): readonly Row[] {
  return world.filter(({ id }) => !ours.has(id) && !goneOnPurpose(id));
}
