/** For players who read slowly: a question in a scene waits for as long as they like. */
export const UNHURRIED_ANSWERS_KEY = 'orchard.accessibility.unhurried-answers';
interface StorageAccess { getItem(key: string): string | null; setItem(key: string, value: string): void }
let choice: boolean | undefined;
const local = (): StorageAccess | undefined => typeof localStorage === 'undefined' ? undefined : localStorage;
export function readUnhurriedAnswers(storage?: StorageAccess): boolean {
  if (storage === undefined && choice !== undefined) return choice;
  let saved = false;
  try { saved = (storage ?? local())?.getItem(UNHURRIED_ANSWERS_KEY) === 'true'; } catch { /* Without storage the switch still works until the page closes. */ }
  if (storage === undefined) choice = saved;
  return saved;
}
export function changeUnhurriedAnswers(value: boolean, storage?: StorageAccess): void {
  if (storage === undefined) choice = value;
  try { (storage ?? local())?.setItem(UNHURRIED_ANSWERS_KEY, String(value)); } catch { /* as above */ }
}
