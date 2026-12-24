/** How the steps on slants and curves of Hearth letters are softened: none, light or full. Upright and level strokes
 * stay sharp in all three. Kept on the device; starts on Full. */
export const SMOOTH_LETTERS_KEY = 'orchard.interface.smooth-letters';
export const SMOOTH_LETTERS_MODES = ['off', 'light', 'full'] as const;
export type SmoothLetters = typeof SMOOTH_LETTERS_MODES[number];
export const DEFAULT_SMOOTH_LETTERS: SmoothLetters = 'full';

interface StorageAccess { getItem(key: string): string | null; setItem(key: string, value: string): void }
const local = (): StorageAccess | undefined => typeof localStorage === 'undefined' ? undefined : localStorage;

function parsed(saved: string | null | undefined): SmoothLetters {
  return saved === 'off' || saved === 'light' || saved === 'full' ? saved : DEFAULT_SMOOTH_LETTERS;
}

const listeners = new Set<() => void>();
let choice: SmoothLetters | undefined;

/** Asked for every drawn line, so storage is read once. */
export function readSmoothLetters(storage?: StorageAccess): SmoothLetters {
  if (storage === undefined && choice !== undefined) return choice;
  let saved: SmoothLetters = DEFAULT_SMOOTH_LETTERS;
  try { saved = parsed((storage ?? local())?.getItem(SMOOTH_LETTERS_KEY)); } catch { /* Without storage the choice holds until the page closes. */ }
  if (storage === undefined) choice = saved;
  return saved;
}

export function changeSmoothLetters(value: SmoothLetters, storage?: StorageAccess): void {
  const next = parsed(value), before = choice;
  choice = next;
  try { (storage ?? local())?.setItem(SMOOTH_LETTERS_KEY, next); } catch { /* as above */ }
  if (next !== before) for (const listener of [...listeners]) listener();
}

/** Surfaces that do not draw every frame repaint when letter smoothing changes. Answers how to stop. */
export function onSmoothLetters(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
