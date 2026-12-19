import { runtimeLandmarkCampfirePlans, type ContentRegistry } from '@orchard/sim';
import type { TownPackage } from '@orchard/sim/living/towns';
import type { WorldReducerContext } from './index.js';
import { residentRoster } from './residents.js';
import { activeTownRoster, type ActiveTown } from './town-activation.js';

type Context = WorldReducerContext;
type Actor = NonNullable<ReturnType<Context['db']['world_npc']['id']['find']>>;

// Even after a content change invalidates compilation, the retained snapshot
// identifies whose last movement and public activity need to be stopped.
function retainedIds(row: ActiveTown) {
  try {
    const pkg: TownPackage = JSON.parse(row.raw);
    if (pkg.towns.length === 1 && pkg.towns[0]?.id === row.town)
      return pkg.towns[0].residents.map((person) => BigInt(person.runtimeId));
  } catch {
    // A damaged snapshot must still be possible to deactivate.
  }
  return [];
}

export function townRuntime(ctx: Context, registry: ContentRegistry, row: ActiveTown | null) {
  const owned = new Set<bigint>();
  const actors: Actor[] = [];
  if (!row) return { compiled: undefined, owned, actors };
  const compiled = activeTownRoster(registry, row);
  const ids = compiled
    ? compiled.flatMap((c) => c.town.residents.map((person) => BigInt(person.runtimeId)))
    : retainedIds(row);
  const defaults = new Set(residentRoster(registry).map((p) => p.id));
  const definitions = new Map([...registry.npcs.values()].map((n) => [n.runtimeId, n]));
  const fire = runtimeLandmarkCampfirePlans(registry);
  for (const id of ids) {
    const def = definitions.get(String(id));
    if (
      !def ||
      def.retired ||
      def.spawnPolicy === 'dynamic' ||
      def.mount ||
      def.ai.kind !== 'stationary' ||
      defaults.has(id) ||
      fire.some((p) => p.automation?.actor === def.id)
    )
      continue;
    const npc = ctx.db.world_npc.id.find(id);
    if (
      !npc ||
      npc.kind !== (def.runtimeKind ?? def.id.slice(4)) ||
      npc.rider !== undefined ||
      ctx.db.world_wildlife_profile.npcId.find(id) ||
      ctx.db.outdoor_enemy_profile.npcId.find(id) ||
      ctx.db.rogue_enemy_profile.npcId.find(id)
    )
      continue;
    owned.add(id);
    actors.push(npc);
  }
  return { compiled: owned.size === ids.length ? compiled : undefined, owned, actors };
}

export function stopTown(actors: Actor[], authorityTick: bigint, write: (npc: Actor) => void) {
  for (const npc of actors) {
    if (!npc.moving && !npc.residentAction && !npc.residentMood && npc.wanderDirection === 'idle') continue;
    write({
      ...npc,
      moving: false,
      wanderDirection: 'idle',
      residentAction: '',
      residentMood: '',
      authorityTick,
      nextDecisionTick: authorityTick,
    });
  }
}
