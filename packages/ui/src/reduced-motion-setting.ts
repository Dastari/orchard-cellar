/** The player's own switch for less motion: turns off screen shaking, flashing, sudden camera sweeps and wipes. */
export const REDUCED_MOTION_KEY = 'orchard.accessibility.reduced-motion';
interface StorageAccess { getItem(key: string): string | null; setItem(key: string, value: string): void }
let choice: boolean | undefined;
const local = (): StorageAccess | undefined => typeof localStorage === 'undefined' ? undefined : localStorage;
/** Asked for every picture, so storage is read once. */
export function readReducedMotion(storage?: StorageAccess): boolean {
  if (storage === undefined && choice !== undefined) return choice;
  let saved = false;
  try { saved = (storage ?? local())?.getItem(REDUCED_MOTION_KEY) === 'true'; } catch { /* Without storage the switch still works until the page closes. */ }
  if (storage === undefined) choice = saved;
  return saved;
}
export function changeReducedMotion(value: boolean, storage?: StorageAccess): void {
  choice = value;
  try { (storage ?? local())?.setItem(REDUCED_MOTION_KEY, String(value)); } catch { /* as above */ }
}
