import { overheadModeOf, type OverheadMode } from '@orchard/ui';

type PreferenceStorage = Pick<Storage, 'getItem' | 'setItem'>;

const overheadKey = (identity: string): string => `orchard.ui.player.${identity}.overhead`;

/** What this player wants to see over heads. Each player of a browser has their own choice. */
export function readPlayerOverhead(identity: string, storage: PreferenceStorage): OverheadMode {
  try {
    return overheadModeOf(storage.getItem(overheadKey(identity)));
  } catch {
    return overheadModeOf(null);
  }
}

export function writePlayerOverhead(identity: string, mode: OverheadMode, storage: PreferenceStorage): void {
  try {
    storage.setItem(overheadKey(identity), mode);
  } catch {
    // The live choice still works when browser persistence is unavailable.
  }
}
