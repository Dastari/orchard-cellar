import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  TILE_SIZE_FIXED, activeHearthEncounterDefinitions, activeSurvivalLandmarks, bootstrapContentRegistry,
  parseMapDocumentV3, playerHitboxBounds,
} from '../packages/sim/src/index.js';
import { authoredMapObstacles } from '../packages/sim/src/authored-map-obstacles.js';

// ORCHARD_RELEASE_MAP points to the finished map. Set ORCHARD_RELEASE_SPACE for a separate land.
const file = process.env['ORCHARD_RELEASE_MAP'];
it.skipIf(!file)('keeps every camp home and summon clear of authored footprints (BUG-234)', () => {
  const registry = bootstrapContentRegistry(), space = Number(process.env['ORCHARD_RELEASE_SPACE'] ?? 0);
  const map = parseMapDocumentV3(readFileSync(file!, 'utf8'), activeSurvivalLandmarks(registry, space));
  const obstacles = authoredMapObstacles(map, 'ground', registry);
  const camps = activeHearthEncounterDefinitions(registry).filter(camp => camp.spaceId === space);
  const conflicts: string[] = [];
  let checked = 0;
  for (const camp of camps) {
    // Spawn and home coincide. A resting enemy sleeps at home. Searching and
    // returning use live movement checks, with no separate patrol posts.
    const places = [...camp.members, ...(camp.summons?.offsets ?? []).map(offset => ({
      tileX: camp.tileX + offset.tileX, tileY: camp.tileY + offset.tileY,
    }))];
    for (const { tileX, tileY } of places) {
      checked++;
      const box = playerHitboxBounds({ x: (tileX + .5) * TILE_SIZE_FIXED, y: (tileY + .5) * TILE_SIZE_FIXED });
      for (const { sourceId, obstacle: o } of obstacles) if (box.right + 1 >= o.left && box.left <= o.right + 1
        && box.bottom + 1 >= o.top && box.top <= o.bottom + 1) conflicts.push(`${camp.id} at ${tileX},${tileY} touches ${sourceId}`);
    }
  }
  expect(checked).toBeGreaterThan(0);
  expect(conflicts, `${camps.length} camps, ${checked} positions`).toEqual([]);
}, 90_000);
