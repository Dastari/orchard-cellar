const once = (text: string, from: string, to: string): string => { if (text.split(from).length !== 2) throw new Error(`not found once: ${from.trim()}`); return text.replace(from, () => to); };
/** People drop what they are doing when more than one tick has passed since they were last looked at: the world stood still, they think. Here one step is
 * `stride` ticks, so more than one STEP is an interruption. And whoever may ask for a way first changes from step to step, not from tick to tick. */
export const patchPeople: Readonly<Record<string, (source: string, stride: number) => string>> = {
  'packages/world/src/residents.ts': (source, stride) => once(source, 'if (elapsed > 20 || (elapsed > 1 && !stable)) state.person.current = null;', `if (elapsed > 20 || (elapsed > ${stride} && !stable)) state.person.current = null;`),
  'packages/world/src/town-authority.ts': (source, stride) => once(once(source, 'if (elapsed > 1 && !stable) state.person.current = null;', `if (elapsed > ${stride} && !stable) state.person.current = null;`),
    'const first = Number(authority % BigInt(groups.length || 1));', `const first = Number(authority / ${stride}n % BigInt(groups.length || 1));`),
};
/** The module of the world with the levers of this rehearsal. Every place must be there exactly once, or it says which one is not. */
export function patchWorld(source: string, levers: string, owner: string): string {
  if (!/^[0-9a-f]{64}$/u.test(owner)) throw new Error('owner_identity_unexpected');
  const start = source.indexOf('export const stepWorld = spacetimedb.reducer('); if (start < 0) throw new Error('not found once: the step of the world');
  let head = source.slice(0, start), step = source.slice(start);
  head = once(head, 'const movement_timer = table(', "const rehearsal_report = table({ name: 'rehearsal_report', public: true }, { id: t.string().primaryKey(), json: t.string() });\n\nconst movement_timer = table(");
  head = once(head, '\n  movement_timer,\n', '\n  movement_timer,\n  rehearsal_report,\n');
  // The one who publishes this copy calls the levers without joining the world: no sign-in, no body, no belongings. Everybody else is asked as always.
  for (const door of ['Connected', 'Disconnected']) head = once(head, `spacetimedb.client${door}((ctx) => {\n`, `spacetimedb.client${door}((ctx) => {\n  if (ctx.sender.toHexString() === REHEARSAL_OWNER) return;\n`);
  step = once(step, 'worldTimers.closing((ctx) => {\n    if (!ctx.sender.isEqual(ctx.databaseIdentity)) throw', 'worldTimers.closing(rehearsalStep = (ctx: any) => {\n    if (!rehearsing && !ctx.sender.isEqual(ctx.databaseIdentity)) throw');
  step = once(step, 'const maintenanceAuthorityTick = clock.authorityTick + 1n;', 'const maintenanceAuthorityTick = clock.authorityTick + rehearsalStride;');
  step = once(step, 'const authorityTick = clock.authorityTick + 1n;', 'const authorityTick = clock.authorityTick + rehearsalStride;');
  step = once(step, 'if (activePresenceCount === 0n) {', 'if (activePresenceCount === 0n && !rehearsing) {');
  // Two million steps would write two million lines into the log.
  head = once(head, "console.info(JSON.stringify({\n      event: 'tick_telemetry_1hz',", "if (!rehearsing) console.info(JSON.stringify({\n      event: 'tick_telemetry_1hz',");
  head = once(head, 'function tickStageTiming(enabled: boolean, stage: string, ending = false): void {\n  if (!enabled) return;', 'function tickStageTiming(enabled: boolean, stage: string, ending = false): void {\n  if (!enabled || rehearsing) return;');
  return `${head}const REHEARSAL_OWNER = '${owner}'; let rehearsing = false, rehearsalStride = 1n, rehearsalStep: any;\n${step}\n${levers}`;
}
