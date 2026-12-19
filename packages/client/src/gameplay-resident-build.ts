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
      // Icons supply colours for hand props. Profession heads sample just
      // the first idle frame, including the traders' undirected idle.
      const name = id.slice(id.lastIndexOf('/') + 1);
      if (name.startsWith('icon_')) return 'export default ' + JSON.stringify({ frames: {}, sourcePalette });
      const head = name.startsWith('npc_cf_');
      const allowed = head
        ? /^idle(_(down|up|right))?$/
        : /^(sitting|ranged_weapon|idle|walk|hold_idle|hold_walk|swing_sword|axe|swing_axe)_(down|up|right)$/;
      const cells = new Map<string, number>();
      const poses: string[] = [];
      for (const [pose, timeline] of Object.entries(frames)) {
        if (!allowed.test(pose)) continue;
        // The compositor reads these rows without mutating them. Emit one
        // array per distinct cell while preserving the full animation order.
        const refs = (head ? timeline.slice(0, 1) : timeline).map((rows) => {
          const cell = JSON.stringify(rows.map((row) => row.replace(/\.+$/, '')));
          const index = cells.get(cell) ?? cells.size;
          cells.set(cell, index);
          return `cells[${index}]`;
        });
        poses.push(JSON.stringify(pose) + ':[' + refs.join(',') + ']');
      }
      return `const cells=[${[...cells.keys()].join(',')}];export default {frames:{${poses.join(',')}},sourcePalette:${JSON.stringify(sourcePalette)}}`;
    },
  };
}
