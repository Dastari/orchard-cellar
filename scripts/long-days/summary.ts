export type Tables = Readonly<Record<string, number>>;
export interface Count {
  readonly tick: number; readonly calendar: number; readonly day: number; readonly season: string; readonly dayMinutes: number; readonly hour: number;
  readonly bronze: number; readonly tills: Readonly<Record<string, number>>; readonly stores: Readonly<Record<string, number>>; readonly people: number; readonly urgent: number;
  readonly needs: Readonly<Record<string, { readonly lowest: number; readonly average: number; readonly below: number; readonly who: string }>>;
  readonly farms: number; readonly animals: number; readonly hungry: number; readonly care: number; readonly hay: number; readonly crops: number; readonly farmhands: number; readonly workshops: number;
}
export interface Run { readonly minutes: number; readonly days: number; readonly stride: number; readonly realMinutes: number }

/** Rows that come and go by themselves: who is connected, timers, what was just said, work for the next moment. */
const PASSING = /^(connection_|movement_timer$|entity_timer$|soil_decay_timer$|world_speech$|session_chat_notice$|client_error_report$|object_environment_|world_admin_audit$|enemy_alarm$|npc_doubt$|town_guard$|town_sought$|player_seat$|traversal_hazard_state$)/u;
export const fewer = (before: Tables, after: Tables): readonly { readonly table: string; readonly before: number; readonly after: number; readonly passing: boolean }[] =>
  Object.keys(before).filter(name => (after[name] ?? 0) < before[name]!).map(table => ({ table, before: before[table]!, after: after[table] ?? 0, passing: PASSING.test(table) }));

/** The longest time, in counts one after the other, in which this was so. */
export function longest(counts: readonly Count[], so: (count: Count) => boolean): number {
  let most = 0, now = 0; for (const count of counts) { now = so(count) ? now + 1 : 0; most = Math.max(most, now); } return most;
}

export function summary(counts: readonly Count[], before: Tables, after: Tables, run: Run): string {
  const first = counts[0]!, last = counts.at(-1)!, eachDay = (counts.length - 1) / run.days, lines: string[] = [], verdicts: string[] = [];
  const say = (good: boolean, text: string): void => { verdicts.push(`| ${good ? 'good' : '**LOOK**'} | ${text} |`); }, hours = (length: number): string => `${(length / eachDay * 24).toFixed(0)} hours of the game`;
  const lost = fewer(before, after), players = lost.filter(({ passing }) => !passing);
  say(players.length === 0, `Rows: ${players.length === 0 ? 'no table has fewer rows, but for those that come and go' : players.map(({ table, before: was, after: is }) => `\`${table}\` ${was} → ${is}`).join(', ')}`);
  const turned = (last.calendar - first.calendar) / 55_200;
  say(Math.abs(turned - run.days) < 0.01, `Calendar: ${turned.toFixed(2)} days have passed, ${run.days} were asked for`);
  say(last.bronze === first.bronze, `Money of the villages: ${first.bronze} bronze at the start, ${last.bronze} at the end`);
  // A household may have an empty purse until the next pay day. An empty till of a shop or an employer means that nobody there is paid.
  const empty = Object.keys(last.tills).filter(till => !till.startsWith('household/')).map(till => ({ till, long: longest(counts, count => (count.tills[till] ?? 0) <= 0) })).filter(({ long }) => long > eachDay);
  if (empty.length === 0) say(true, 'No till of a shop or an employer stood empty for longer than a day of the game');
  for (const { till, long } of empty) say(false, `Till \`${till}\` stood empty for ${hours(long)}`);
  for (const need of ['satiety', 'hydration', 'energy'] as const) {
    const low = longest(counts, count => (count.needs[need]?.below ?? 0) > 0);
    say(low <= eachDay / 2, `${{ satiety: 'Hunger', hydration: 'Thirst', energy: 'Sleep' }[need]}: the lowest anybody came was ${Math.min(...counts.map(count => count.needs[need]?.lowest ?? 1000))} of 1000; somebody was under 150 for at most ${hours(low)} in a row`);
  }
  say(last.animals === first.animals, `Farm animals: ${first.animals} at the start, ${last.animals} at the end; ${last.hungry} hungry; hay ${first.hay} → ${last.hay}`);
  lines.push(`# ${run.days} ${run.days === 1 ? 'day' : 'days'} of ${run.minutes} minutes`, '', `Steps of ${run.stride} ticks, ${counts.length} counts, ${run.realMinutes.toFixed(0)} minutes of computing.`, '', '| | |', '|---|---|', ...verdicts, '');
  if (lost.length > 0) lines.push('Tables that come and go, with fewer rows: ' + (lost.filter(({ passing }) => passing).map(({ table, before: was, after: is }) => `${table} ${was} → ${is}`).join(', ') || 'none'), '');
  lines.push('| Till | Start | Lowest | Highest | End |', '|---|---:|---:|---:|---:|');
  for (const till of Object.keys(last.tills)) { const all = counts.map(count => count.tills[till] ?? 0); lines.push(`| ${till} | ${all[0]} | ${Math.min(...all)} | ${Math.max(...all)} | ${all.at(-1)} |`); }
  lines.push('', '| Store | Start | Lowest | Highest | End |', '|---|---:|---:|---:|---:|');
  for (const store of Object.keys(last.stores)) { const all = counts.map(count => count.stores[store] ?? 0); lines.push(`| ${store} | ${all[0]} | ${Math.min(...all)} | ${Math.max(...all)} | ${all.at(-1)} |`); }
  lines.push('', '| Need, 0 bad to 1000 good | Average | Lowest | Whose, at the lowest |', '|---|---:|---:|---|');
  for (const need of Object.keys(last.needs)) {
    const all = counts.flatMap(count => count.needs[need] ?? []), worst = all.reduce((low, one) => one.lowest < low.lowest ? one : low);
    lines.push(`| ${need} | ${Math.round(all.reduce((sum, { average }) => sum + average, 0) / all.length)} | ${worst.lowest} | villager ${worst.who} |`);
  }
  return `${lines.join('\n')}\n`;
}
