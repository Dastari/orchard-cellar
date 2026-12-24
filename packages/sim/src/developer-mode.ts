import { parseSpaceFlagsJson } from './chunk-authority-mode.js';

/** Stored on space zero, alongside chunk authority. Only an explicit boolean enables entry. */
export const DEVELOPER_FLAG = 'developerMode';
export const developerModeEnabled = (json: string | null | undefined): boolean =>
  parseSpaceFlagsJson(json)[DEVELOPER_FLAG] === true;
export const EDITOR_CAMP = 'developer-mode:';

// Keep drafts and inspection available until the release includes the full
// repaint path for sea, painted lands and forest. Applies only to game visits.
export const DEVELOPER_MAP_PUBLISHING = false;
