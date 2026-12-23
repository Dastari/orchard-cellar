import type { MapPoint } from '@orchard/sim';
import type { PaintChange } from './session.js';

/** What Studio keeps of a visit beside the draft of the map itself (which the model keeps): the names of the changes, and where one was. */
export interface PaintDraftNotes { readonly base: number; readonly changes: readonly PaintChange[] }
export interface PaintPlaceNote { readonly at: MapPoint; readonly zoom: number }
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const CHANGES = 'orchard:studio:map-changes', PLACE = 'orchard:studio:map-place', KEPT = 200;

const point = (value: unknown): value is MapPoint => { const at = value as Partial<MapPoint> | null; return Number.isInteger(at?.tileX) && Number.isInteger(at?.tileY); };
const change = (value: unknown): value is PaintChange => { const entry = value as Partial<PaintChange> | null; return typeof entry?.name === 'string' && Number.isFinite(entry.tiles) && point(entry.at) && (entry.standing === undefined || Array.isArray(entry.standing) && entry.standing.every(place => point(place.at) && Array.isArray(place.tiles) && typeof place.words === 'string')); };
const read = (store: Store, key: string): unknown => { try { return JSON.parse(store.getItem(key) ?? 'null') as unknown; } catch { return null; } };
const write = (store: Store, key: string, value: unknown): void => { try { store.setItem(key, JSON.stringify(value)); } catch { /* Full or closed storage: the names are lost, the draft is not. */ } };

export function keepChanges(store: Store, base: number, changes: readonly PaintChange[]): void {
  if (changes.length === 0) { store.removeItem(CHANGES); return; }
  write(store, CHANGES, { base, changes: changes.slice(-KEPT).map(({ name, set, prefab, tiles, at, standing }) => ({ name, set, prefab, tiles, at, standing })) } satisfies PaintDraftNotes);
}
/** The names of the changes in a draft that was made on map `base`; one plain entry when they are not known. */
export function keptChanges(store: Store, base: number, at: MapPoint, tiles: number): readonly PaintChange[] {
  const notes = read(store, CHANGES) as Partial<PaintDraftNotes> | null;
  return notes?.base === base && Array.isArray(notes.changes) && notes.changes.length > 0 && notes.changes.every(change) ? notes.changes : [{ name: 'changes from before', tiles, at }];
}
export function keepPlace(store: Store, note: PaintPlaceNote): void { write(store, PLACE, note); }
export function keptPlace(store: Store): PaintPlaceNote | null { const note = read(store, PLACE) as Partial<PaintPlaceNote> | null; return point(note?.at) && Number.isFinite(note?.zoom) ? note as PaintPlaceNote : null; }

/** A few words for the list of maps, from the names of what was done: 'River, steps and 3 more'. */
export function changesInWords(changes: readonly { readonly name: string }[]): string {
  const names = [...new Set(changes.map(({ name }) => name))], shown = names.slice(0, 3), more = names.length - shown.length;
  const words = more > 0 ? `${shown.join(', ')} and ${more} more` : shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : shown[0] ?? '';
  return `${words.slice(0, 1).toUpperCase()}${words.slice(1)}`.slice(0, 120);
}
