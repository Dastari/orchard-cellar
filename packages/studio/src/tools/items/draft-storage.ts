import type { StudioEnvironment } from '../../shell/session.js';
import type { ItemsDraftPersistenceAdapter } from './contracts.js';

export function browserItemsDraft(
  environment: StudioEnvironment, identity: string, warn: (message: string) => void,
): ItemsDraftPersistenceAdapter {
  const scoped = (key: string) => `${key}:${environment}:${identity}`;
  let previous: string | null | undefined;

  function update(key: string, value: string | null): void {
    try {
      const storageKey = scoped(key);
      if (localStorage.getItem(storageKey) !== previous) {
        warn('The saved draft changed elsewhere. Local changes are in memory only.');
        return;
      }
      if (value === null) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, value);
      previous = value;
    } catch {
      warn(value === null ? 'Could not remove the saved draft. It may return on refresh.'
        : 'Could not save the draft. Changes are in memory only.');
    }
  }

  return {
    load(key) {
      previous = localStorage.getItem(scoped(key));
      return previous;
    },
    save: update,
    remove: key => update(key, null),
  };
}
