import type { NpcContentDefinition } from './npc-definition.js';
import type { ContentRegistry } from './registry.js';

export interface NpcContentReference {
  readonly id?: bigint | string;
  readonly kind: string;
  readonly definitionId?: string;
}

interface NpcIndex {
  readonly fixed: ReadonlyMap<string, NpcContentDefinition>;
  readonly kinds: ReadonlyMap<string, NpcContentDefinition>;
}

const indexes = new WeakMap<ContentRegistry['npcs'], NpcIndex>();

function npcIndex(npcs: ContentRegistry['npcs']): NpcIndex {
  const cached = indexes.get(npcs);
  if (cached !== undefined) return cached;

  // Keep the first active match in catalogue order. Dynamic ids do not identify a single NPC.
  const fixed = new Map<string, NpcContentDefinition>();
  const kinds = new Map<string, NpcContentDefinition>();
  for (const entry of npcs.values()) {
    if (entry.retired === true) continue;
    if (entry.spawnPolicy !== 'dynamic' && !fixed.has(entry.runtimeId)) fixed.set(entry.runtimeId, entry);
    const kind = entry.runtimeKind ?? entry.id.slice('npc:'.length);
    if (!kinds.has(kind)) kinds.set(kind, entry);
  }
  const index = { fixed, kinds };
  // Registry snapshots use ImmutableMap. Even a frozen native Map can still be edited.
  if (Object.isFrozen(npcs) && !('set' in npcs)) indexes.set(npcs, index);
  return index;
}

/** Existing NPC rows retain their identity and kind. Authored unique runtime
 * kinds bind dynamic and pre-schema rows without copying or relocating them. */
export function runtimeNpcDefinition(
  registry: Pick<ContentRegistry, 'npcs'>,
  row: NpcContentReference | null | undefined,
): NpcContentDefinition | null {
  if (row == null) return null;
  const storedId = row.definitionId?.trim();
  if (storedId) {
    const exact = registry.npcs.get(storedId);
    return exact === undefined || exact.retired === true ? null : exact;
  }
  const { fixed, kinds } = npcIndex(registry.npcs);
  return (row.id === undefined ? undefined : fixed.get(row.id.toString())) ?? kinds.get(row.kind) ?? null;
}

export function runtimeNpcMount(
  registry: Pick<ContentRegistry, 'npcs'>,
  row: NpcContentReference | null | undefined,
): NonNullable<NpcContentDefinition['mount']> | null {
  return runtimeNpcDefinition(registry, row)?.mount ?? null;
}

/** Resolves the unique fixed authored horse from semantic mount and wildlife
 * capabilities. Definition ids, runtime kinds, species ids, and display names
 * remain authorable; ambiguous or retired registries fail closed. */
export function runtimeStarterHorseDefinition(
  registry: Pick<ContentRegistry, 'npcs'>,
): NpcContentDefinition | null {
  const definitions = [...registry.npcs.values()].filter((definition) => (
    definition.retired !== true
    && definition.spawnPolicy !== 'dynamic'
    && definition.mount?.adapter === 'horse'
    && definition.wildlifeProfile !== undefined
  ));
  return definitions.length === 1 ? definitions[0]! : null;
}
