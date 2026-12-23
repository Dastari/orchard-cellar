import { describe, expect, it } from 'vitest';
import { changesInWords, keepChanges, keepPlace, keptChanges, keptPlace } from './drafts.js';

const store = () => { const values = new Map<string, string>(); return { values, getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } }; };
const at = { tileX: 3, tileY: 4 };
describe('what a new visit goes on with', () => {
  it('knows the changes of a draft by their names, on the map they were made on', () => {
    const kept = store(); keepChanges(kept, 5, [{ name: 'river', set: 'river', tiles: 12, at }]);
    expect(keptChanges(kept, 5, at, 1)).toEqual([{ name: 'river', set: 'river', tiles: 12, at }]); expect(keptChanges(kept, 6, at, 1)).toEqual([{ name: 'changes from before', tiles: 1, at }]);
    keepChanges(kept, 5, []); expect(kept.values.size).toBe(0);
  });
  it('is not upset by what it cannot read', () => {
    const kept = store(); for (const value of ['{', '[]', '{"base":5,"changes":[{"name":4}]}']) { kept.setItem('orchard:studio:map-changes', value); expect(keptChanges(kept, 5, at, 1)[0]!.name).toBe('changes from before'); }
    kept.setItem('orchard:studio:map-place', '{"at":{"tileX":1.5}}'); expect(keptPlace(kept)).toBeNull(); keepPlace(kept, { at, zoom: 2 }); expect(keptPlace(kept)).toEqual({ at, zoom: 2 });
  });
  it('makes a name for the list of maps', () => {
    const names = (...all: string[]) => changesInWords(all.map(name => ({ name })));
    expect(names('river')).toBe('River'); expect(names('river', 'steps')).toBe('River and steps'); expect(names('river', 'river', 'steps', 'raise', 'barrel', 'lamp')).toBe('River, steps, raise and 2 more');
  });
});
