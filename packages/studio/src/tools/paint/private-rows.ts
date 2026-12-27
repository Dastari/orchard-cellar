import { standingRules, parsePrivateAreaDefinition, type MapPoint, type PrivateAreaDefinition, type SupportedContentDefinition } from '@orchard/sim';
import type { StudioFrameApp } from './app.js';
import { definitionName, freshWord, plainName, type ContentSession } from './content-session.js';
import { placeName } from './people-session.js';
import type { PrivatePanelHost } from './private-panel.js';

type Definitions = ReadonlyMap<string, SupportedContentDefinition>;
/** What people of the game can remember about somebody: whatever a quest or a talk writes down. An invitation is one of these. */
const remembered = new WeakMap<Definitions, readonly string[]>();
export function privateMemories(definitions: Definitions): readonly string[] {
  let known = remembered.get(definitions); if (known) return known; const keys = new Set<string>();
  const look = (value: unknown): void => { if (Array.isArray(value)) { value.forEach(look); return; } if (value === null || typeof value !== 'object') return; const entry = value as Record<string, unknown>; if (entry['kind'] === 'remember' && typeof entry['key'] === 'string') keys.add(entry['key']); Object.values(entry).forEach(look); };
  for (const entry of definitions.values()) if (entry.kind === 'quest' || entry.kind === 'dialogue') look(entry); known = [...keys].sort(); remembered.set(definitions, known); return known;
}
export const isPrivateArea = (entry: SupportedContentDefinition): entry is PrivateAreaDefinition => entry.kind === 'private_area' && entry.retired !== true;
export const privateRowsOf = (session: ContentSession | null): readonly PrivateAreaDefinition[] => [...session?.definitions.values() ?? []].filter(isPrivateArea);
/** A new row with good answers in it: a yellow line, nobody else, and its owners call the guard. */
export function freshPrivateRow(definitions: Definitions, name: string, places: PrivateAreaDefinition['places'], belongs: PrivateAreaDefinition['belongs']): PrivateAreaDefinition {
  return { id: freshWord(name.replace(/^the /iu, ''), word => definitions.has(`private_area:${word}`), 'private_area:') as PrivateAreaDefinition['id'], kind: 'private_area', schemaVersion: 1, name, places, open: [], belongs, minds: belongs.length > 0 ? 'own' : 'guards', answer: 'guard', allow: [], block: [] };
}
/** The lists one chooses from, the same for the map and for the rooms. */
export function privateChoices(app: StudioFrameApp, session: ContentSession | null): Pick<PrivatePanelHost, 'standings' | 'guilds' | 'quests' | 'memories' | 'people'> {
  const definitions: Definitions = session?.definitions ?? new Map(), of = (kind: 'quest' | 'npc') => [...definitions.values()].filter(entry => entry.kind === kind && (entry as { retired?: boolean }).retired !== true).map(entry => ({ id: entry.id, name: definitionName(entry, entry.id) })).sort((a, b) => a.name.localeCompare(b.name));
  return { standings: () => app.registry ? standingRules(app.registry).map(({ holder, name }) => ({ id: holder, name })) : [], guilds: () => [...app.registry?.guilds.values() ?? []].map(({ id, displayName, ranks }) => ({ id, name: displayName, ranks: ranks.map(rank => ({ id: rank.id, name: rank.name })) })), quests: () => of('quest'), memories: () => privateMemories(definitions).map(key => ({ id: key, name: plainName(`x.${key}`) })), people: () => of('npc').map(person => { const npc = definitions.get(person.id); return { ...person, words: app.registry && npc?.kind === 'npc' ? placeName(app.registry, npc.home.spaceId) : '' }; }) };
}
/** The tiles of rows as a list. */
export const tilesOfRows = (rows: readonly (readonly number[])[]): readonly MapPoint[] => rows.flatMap(([tileY, ...spans]) => spans.flatMap((from, at) => at % 2 === 1 ? [] : Array.from({ length: spans[at + 1]! - from + 1 }, (_, step) => ({ tileX: from + step, tileY: tileY! }))));
/** Puts a rule into the draft, with the rooms whose plan holds its tiles: one step for both. A rule without a place is no rule, so it leaves the draft with its last tile. */
export function keepPrivateRow(session: ContentSession, name: string, row: PrivateAreaDefinition, more = false, spaces: readonly SupportedContentDefinition[] = []): boolean {
  if (row.places.length === 0) return session.definitions.has(row.id) ? session.change(name, spaces, { removed: [row.id] }) : true;
  try { return session.change(name, [parsePrivateAreaDefinition(row), ...spaces], { more }); } catch (error: unknown) { session.error = error instanceof Error ? error.message : String(error); return false; }
}
/** Who comes in when nobody else is let in. */
export const onlyWho = ({ belongs }: Pick<PrivateAreaDefinition, 'belongs'>): string => belongs.length > 0 ? 'Only who lives here' : 'Only the guards';
export function privateInShort({ open, allow, belongs }: Pick<PrivateAreaDefinition, 'open' | 'allow' | 'belongs'>): string { const hours = open.map(({ from, to }) => from === 0 && to === 24 ? 'all day' : `${from} to ${to}`).join(' and '); return [...(hours ? [`Everybody, ${hours}`] : []), ...(allow.length > 0 ? ['Some at any hour'] : [])].join('. ') || onlyWho({ belongs }); }
