/** Every kind of ground a Delve can lie in. The first three are the oldest ones. A file of its own, so that content rows can name them without the rooms. */
export const DELVE_THEMES = ['cave', 'volcanic', 'dungeon', 'roots', 'ice', 'drowned', 'caps', 'sands'] as const;
export type DelveTheme = typeof DELVE_THEMES[number];
export const isDelveTheme = (value: unknown): value is DelveTheme => (DELVE_THEMES as readonly unknown[]).includes(value);
