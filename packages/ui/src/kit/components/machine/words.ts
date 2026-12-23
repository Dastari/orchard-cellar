/** Small helpers for the words and shares in a machine window. */
export const round = (value: number): string => String(Math.round(value * 10) / 10);
export const list = (words: readonly string[]): string => words.length < 2 ? words[0] ?? '' : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
export const share = (part: number, whole: number): number => whole > 0 ? Math.max(0, Math.min(1, part / whole)) : 0;
/** Names in a line; the same one twice is counted. */
export const named = (names: readonly string[]): string => list([...new Set(names)].map(name => { const count = names.filter(other => other === name).length; return count > 1 ? `${count} × ${name}` : name; }));
