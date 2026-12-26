import { parseSpaceFlagsJson } from './chunk-authority-mode.js';

/** Stored on space zero, alongside chunk authority. Only an explicit boolean enables entry. */
export const DEVELOPER_FLAG = 'developerMode';
export const developerModeEnabled = (json: string | null | undefined): boolean =>
  parseSpaceFlagsJson(json)[DEVELOPER_FLAG] === true;
export const EDITOR_CAMP = 'developer-mode:';

// Developer Mode may publish the map, name it and bring a former one back. With false, drafts and
// inspection stay, the frame says "Draft only" and the world refuses. Applies only to game visits.
export const DEVELOPER_MAP_PUBLISHING = true;
