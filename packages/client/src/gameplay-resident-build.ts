import type { Plugin } from 'vite';
import type { Sheet } from '@orchard/ui/resident-kit';

/** Emit only the poses used by the gameplay compositor. */
export function residentSheets(): Plugin {
  return {
    name: 'orchard-resident-sheets',
    enforce: 'pre',
    transform(source, id) {
      if (!id.endsWith('.sprite.json?resident')) return;
      const { frames, sourcePalette } = JSON.parse(source) as Sheet;
      for (const [pose, cells] of Object.entries(frames)) {
        if (
          pose !== 'idle' &&
          !/^(sitting|ranged_weapon|idle|walk|hold_idle|hold_walk|swing_sword|axe|swing_axe)_(down|up|right)$/.test(
            pose,
          )
        ) {
          delete frames[pose];
          continue;
        }
        // Transparent suffixes have no effect on native coordinates.
        frames[pose] = cells.map((rows) => rows.map((row) => row.replace(/\.+$/, '')));
      }
      return 'export default ' + JSON.stringify({ frames, sourcePalette });
    },
  };
}
