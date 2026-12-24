/** The player's own switch for the new steering of ships (Ship-D1). Off until its trial is over; read when a player boards a ship. */
export const SHIP_STEERING_KEY = 'orchard.gameplay.ship-steering';
interface StorageAccess { getItem(key: string): string | null; setItem(key: string, value: string): void }
let choice: boolean | undefined;
const local = (): StorageAccess | undefined => typeof localStorage === 'undefined' ? undefined : localStorage;
export function readShipSteering(storage?: StorageAccess): boolean {
  if (storage === undefined && choice !== undefined) return choice;
  let saved = false;
  try { saved = (storage ?? local())?.getItem(SHIP_STEERING_KEY) === 'true'; } catch { /* Without storage the switch still works until the page closes. */ }
  if (storage === undefined) choice = saved;
  return saved;
}
export function changeShipSteering(value: boolean, storage?: StorageAccess): void {
  choice = value;
  try { (storage ?? local())?.setItem(SHIP_STEERING_KEY, String(value)); } catch { /* as above */ }
}
