/** What is shown over the heads of people and animals. `bars`: a tiny health bar, and the name
 * only of whoever is pointed at or selected. `names`: the bars and every name. `off`: nothing. */
export const OVERHEAD_MODES = ['bars', 'names', 'off'] as const;
export type OverheadMode = typeof OVERHEAD_MODES[number];
export const DEFAULT_OVERHEAD: OverheadMode = 'bars';
export const OVERHEAD_LABELS: Readonly<Record<OverheadMode, string>> = { bars: 'Health bars', names: 'Bars and names', off: 'Nothing' };

export function overheadModeOf(value: unknown): OverheadMode {
  return OVERHEAD_MODES.find(mode => mode === value) ?? DEFAULT_OVERHEAD;
}
/** The N key goes round. */
export function nextOverheadMode(mode: OverheadMode): OverheadMode {
  return OVERHEAD_MODES[(OVERHEAD_MODES.indexOf(mode) + 1) % OVERHEAD_MODES.length]!;
}
