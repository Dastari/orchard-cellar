/** The player's choice to see the item bar and a spell bar at the same time. Off, one bar shows and the arrows turn it. */
export const TWO_BARS_KEY = 'orchard.interface.two-bars';
interface StorageAccess { getItem(key: string): string | null; setItem(key: string, value: string): void }
let choice: boolean | undefined;
const local = (): StorageAccess | undefined => typeof localStorage === 'undefined' ? undefined : localStorage;
/** Asked for every picture, so storage is read once. */
export function readTwoBars(storage?: StorageAccess): boolean {
  if (storage === undefined && choice !== undefined) return choice;
  let saved = false;
  try { saved = (storage ?? local())?.getItem(TWO_BARS_KEY) === 'true'; } catch { /* Without storage the choice still works until the page closes. */ }
  if (storage === undefined) choice = saved;
  return saved;
}
export function changeTwoBars(value: boolean, storage?: StorageAccess): void {
  if (storage === undefined) choice = value;
  try { (storage ?? local())?.setItem(TWO_BARS_KEY, String(value)); } catch { /* as above */ }
}
