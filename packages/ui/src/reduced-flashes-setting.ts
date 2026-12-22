/** The player's own switch beside the device's "reduce motion": no hard flashes and no flicker, everything else moves on. */
export const REDUCED_FLASHES_KEY = 'orchard.accessibility.reduced-flashes';
interface StorageAccess { getItem(key: string): string | null; setItem(key: string, value: string): void }
let choice: boolean | undefined;
const local = (): StorageAccess | undefined => typeof localStorage === 'undefined' ? undefined : localStorage;
/** Asked for every picture, so storage is read once. */
export function readReducedFlashes(storage?: StorageAccess): boolean {
  if (storage === undefined && choice !== undefined) return choice;
  let saved = false;
  try { saved = (storage ?? local())?.getItem(REDUCED_FLASHES_KEY) === 'true'; } catch { /* Without storage the switch still works until the page closes. */ }
  if (storage === undefined) choice = saved;
  return saved;
}
export function changeReducedFlashes(value: boolean, storage?: StorageAccess): void {
  choice = value;
  try { (storage ?? local())?.setItem(REDUCED_FLASHES_KEY, String(value)); } catch { /* as above */ }
}
