import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { activeSurvivalLandmarks, bootstrapContentRows, buildContentRegistry, parseMapDocumentV3, TILE_SIZE_FIXED, TOPSIDE_SPACE_ID, type ContentDefinitionRow, type MapDocumentV3 } from '@orchard/sim';
import { git, privateFolder } from '../quest-letters.js';
import { MAIN_PLACE, inMainIsland, key } from '../main-island/ground.js';
import { closeAsPainted, FIRST_WOODS } from '../main-island/woods.js';
import { makeMapChange } from '../map-change-make.js';
import type { RowTables } from '../map-change-rows.js';

type Plan = { tiles: [number, number][]; landmarks: string[] };

export async function forestPlan(folder = process.env['FOREST_PATHS']): Promise<Plan> {
  if (!folder) throw new Error('Set FOREST_PATHS to the private plan folder before making hidden forest paths.');
  try {
    const at = await privateFolder(folder);
    if ((await git(at, 'status', '--porcelain', '--', '.')).trim() || (await git(at, 'diff', '--name-only', '@{upstream}', 'HEAD', '--', '.')).trim()) throw new Error();
    const prefix = (await git(at, 'rev-parse', '--show-prefix')).trim();
    const plan = JSON.parse(await git(at, 'show', 'HEAD:' + prefix + 'first.json')) as Plan;
    if (!plan.tiles.length || !plan.landmarks.length || !plan.tiles.every(([x, y]) => Number.isInteger(x) && Number.isInteger(y) && inMainIsland(x, y))) throw new Error();
    return plan;
  } catch { throw new Error('The private plan for hidden forest paths is missing, invalid or has unpublished changes.'); }
}

export function layForestPath(map: MapDocumentV3, { tiles, landmarks }: Plan, tables: RowTables): MapDocumentV3 {
  const cells = { ...map.cells }, path = new Set(tiles.map(([x, y]) => key(x, y)));
  for (const name of landmarks) {
    const rock = map.objects.find(o => o.enabled && o.id === name);
    if (!rock || path.has(key(rock.tileX, rock.tileY)) || !tiles.some(([x, y]) => Math.hypot(x - rock.tileX, y - rock.tileY) <= 4)) throw new Error('A forest landmark has changed.');
  }
  for (const [x, y] of tiles) {
    const at = key(x, y), cell = cells[at], parts = cell?.parts;
    if (!parts?.some(p => p.slot === 'forest' && p.family !== 'under') || cell?.collision && cell.collisionReason !== 'forest') throw new Error('The forest no longer fits the plan.');
    cells[at] = { ...cell, parts: parts.map(p => p.slot === 'forest' ? { ...p, family: 'covered' } : p) };
  }
  for (const row of tables.world_npc ?? tables.worldNpc ?? []) {
    if (Number(row.spaceId ?? row.space_id ?? 0) !== TOPSIDE_SPACE_ID) continue;
    for (const [x, y] of [[row.x, row.y], [row.homeX ?? row.home_x, row.homeY ?? row.home_y]]) {
      if (path.has(key(Math.floor(Number(x) / TILE_SIZE_FIXED), Math.floor(Number(y) / TILE_SIZE_FIXED)))) throw new Error('A forest path must be free of creatures.');
    }
  }
  return { ...map, cells };
}

async function main(words: string[]) {
  const plan = await forestPlan(), directory = words[0]!;
  const state = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as { mapRow: { documentJson: string }; contentRows: ContentDefinitionRow[] | null };
  const { tables } = JSON.parse(readFileSync(words[words.indexOf('--rows') + 1]!, 'utf8')) as { tables: RowTables };
  const registry = buildContentRegistry(state.contentRows ?? bootstrapContentRows()).registry;
  const map = parseMapDocumentV3(state.mapRow.documentJson, activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID));
  const target = await closeAsPainted(layForestPath(map, plan, tables), state.contentRows, directory, {
    ...FIRST_WOODS, woods: [{ name: 'forest', kinds: [], outline: plan.tiles }],
  });
  makeMapChange(words, { island: MAIN_PLACE, survey: MAIN_PLACE, change: () => target, reaches: plan.tiles,
    says: () => 'The hidden forest paths are walkable.' });
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
