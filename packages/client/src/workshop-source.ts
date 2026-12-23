import type { CollisionObstacle } from '@orchard/sim';
import {
  STEP_TICKS, WORKSHOP_ROLES, machineObstacles, readShared, type MachineCatalogue, type WorkshopRole, type Works,
} from '@orchard/sim/automation';

/** What the world sends about the workshop where the player is, their own or somebody else's. */
export interface WorkshopRows {
  readonly workshop?: {
    readonly spaceId: number; readonly revision: number; readonly automated: boolean; readonly role: string; readonly layoutJson: string;
  } | undefined;
  readonly machines?: Iterable<{ readonly spaceId: number; readonly id: number; readonly stateJson: string }>;
}
export interface WorkshopNow {
  readonly works: Works;
  readonly automated: boolean;
  readonly role: WorkshopRole;
}
const NOTHING: { readonly key: string; readonly obstacles: readonly CollisionObstacle[] } = { key: '', obstacles: [] };

/** Turns what is sent about a workshop into the one the game draws, opens windows for and walks around. */
export class WorkshopSource {
  private last: {
    readonly owner: string; readonly revision: number; readonly layoutJson: string; readonly catalogue: MachineCatalogue;
    readonly states: ReadonlyMap<number, string>; readonly at: (tick: number) => Works; step: number; works: Works;
  } | undefined;
  private stood: { readonly works: Works; readonly key: string; readonly obstacles: readonly CollisionObstacle[] } | undefined;

  /** `owner` is the account the land belongs to, and `tick` the authority's tick now. */
  read(rows: WorkshopRows, owner: string, catalogue: MachineCatalogue, tick: number): WorkshopNow | null {
    const { workshop } = rows;
    if (!workshop) return null;
    const states = this.states(rows.machines ?? [], workshop.spaceId), step = Math.floor(tick / STEP_TICKS), last = this.last;
    if (!last || last.owner !== owner || last.revision !== workshop.revision || last.layoutJson !== workshop.layoutJson || last.catalogue !== catalogue || last.states !== states) {
      const at = readShared({ owner, spaceId: workshop.spaceId, revision: workshop.revision, layoutJson: workshop.layoutJson, states }, catalogue);
      this.last = { owner, revision: workshop.revision, layoutJson: workshop.layoutJson, catalogue, states, at, step, works: at(tick) };
    } else if (last.step !== step) {
      last.step = step;
      last.works = last.at(tick);
    }
    return { works: this.last!.works, automated: workshop.automated, role: WORKSHOP_ROLES.find((known) => known === workshop.role) ?? 'visitor' };
  }
  /** The lines of the machines; the same map as long as none of them changed. */
  private states(rows: Iterable<{ readonly spaceId: number; readonly id: number; readonly stateJson: string }>, spaceId: number): ReadonlyMap<number, string> {
    const known = this.last?.states, next = new Map<number, string>();
    let same = known !== undefined;
    for (const row of rows) {
      if (row.spaceId !== spaceId) continue;
      next.set(row.id, row.stateJson);
      if (known?.get(row.id) !== row.stateJson) same = false;
    }
    return known && same && known.size === next.size ? known : next;
  }
  /** What the machines block, by the rule the server moves players with. The key changes when a machine comes or goes. */
  standing(now: WorkshopNow | null, catalogue: MachineCatalogue) {
    if (now === null) return NOTHING;
    if (this.stood?.works === now.works) return this.stood;
    const key = now.works.machines.map(({ spaceId, kind, tileX, tileY, direction }) => `${spaceId}/${kind}/${tileX}/${tileY}/${direction}`).join();
    const obstacles = this.stood?.key === key ? this.stood.obstacles : machineObstacles(now.works.machines, catalogue);
    return this.stood = { works: now.works, key, obstacles };
  }
}
