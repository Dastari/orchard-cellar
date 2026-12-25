/** Times as the pages of the book write them. */
/** How long something still lasts. */
export function lastsWords(seconds: number): string {
  const left = Math.max(0, Math.ceil(seconds)); if (left < 120) return `${left} s`;
  if (left < 3600) return `${Math.ceil(left / 60)} min`;
  const minutes = Math.floor(left % 3600 / 60); return minutes > 0 ? `${Math.floor(left / 3600)} h ${minutes} min` : `${Math.floor(left / 3600)} h`;
}
/** The same in as little room as possible. */
export const lastsShort = (seconds: number): string => { const left = Math.max(0, Math.ceil(seconds)); return left < 120 ? `${left}s` : left < 3600 ? `${Math.ceil(left / 60)}m` : `${Math.floor(left / 3600)}h`; };
/** How long ago something was. */
export function agoWords(seconds: number): string {
  const count = (value: number, unit: string) => `${value} ${unit}${value === 1 ? '' : 's'} ago`;
  if (seconds < 90) return 'just now'; if (seconds < 3600) return count(Math.round(seconds / 60), 'minute');
  if (seconds < 86_400) return count(Math.round(seconds / 3600), 'hour'); const days = Math.floor(seconds / 86_400);
  return days === 1 ? 'yesterday' : days < 60 ? count(days, 'day') : count(Math.floor(days / 30), 'month');
}
