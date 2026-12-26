import {
  DART_TICKS, insideTown, quietBalance, quietOutcome, townLawOf, venomCenti, weaponKindOf,
  type ContentRegistry, type Dart,
} from '@orchard/sim';
import { SenderError, table, t } from 'spacetimedb/server';
import { giveEnemyStatus } from './combat-status.js';
import type { WorldReducerContext as Context } from './index.js';
import { quietTarget, type QuietServices } from './quiet-tools.js';
import { putToSleep } from './sleep.js';

type Who = Context['sender'];
type Position = NonNullable<ReturnType<Context['db']['player_position']['identity']['find']>>;
const blades = new Set(['sword', 'great_sword', 'thin_sword', 'dagger', 'dagger_pair', 'axe', 'great_axe', 'spear', 'halberd']);
const fillings = new Map<string, Dart>([['vial_poison', 'poison'], ['vial_sleep', 'sleep'], ['vial_numbing', 'numbing']]);
export const isBladeFlask = (kind: string) => fillings.has(kind);
const isBlade = (registry: ContentRegistry, itemKind: string) =>
  blades.has(weaponKindOf(registry, itemKind)?.id.slice('weapon_kind:'.length) ?? '');

export const blade_coating = table({ name: 'blade_coating' }, {
  identity: t.identity().primaryKey(), item: t.string(), weapon: t.string(), left: t.u8(),
});

/** A two-second action, cancelled by moving. Keep the flask until it finishes. */
export function startCoating(ctx: Context, registry: ContentRegistry, position: Position, item: string, hotbar: readonly ({ readonly itemKind: string } | null)[], tick: bigint): void {
  const weapon = hotbar.find((stack) => stack && isBlade(registry, stack.itemKind))?.itemKind;
  if (!weapon || !isBladeFlask(item)) throw new SenderError('alchemy_need_blade');
  if (position.moving || ctx.db.quiet_work.identity.find(ctx.sender)) throw new SenderError('action_in_progress');
  if (ctx.db.blade_coating.identity.find(ctx.sender)) throw new SenderError('blade_still_coated');
  ctx.db.player_position.identity.update({ ...position, actionKind: 'quiet_coat', actionStartedTick: tick, authorityTick: tick });
  ctx.db.quiet_work.insert({ identity: ctx.sender, way: 'coat', item, npcId: 0n, dueTick: tick + 40n, x: position.x, y: position.y });
}

/** Only the first blade on the quick bar can be coated. Do not spend a flask if the hands are interrupted. */
export function finishCoating(ctx: Context, services: QuietServices, identity: Who, item: string, tick: bigint): void {
  const position = ctx.db.player_position.identity.find(identity);
  if (position?.actionKind !== 'quiet_coat') return;
  ctx.db.player_position.identity.update({ ...position, actionKind: 'none', actionStartedTick: tick, authorityTick: tick });
  const registry = services.registry(ctx);
  const weapon = services.blade?.(ctx, identity);
  if (!weapon || !isBlade(registry, weapon) || !isBladeFlask(item) || !services.has(ctx, identity, item) || ctx.db.blade_coating.identity.find(identity)) return;
  services.spend(ctx, identity, item);
  ctx.db.blade_coating.insert({ identity, item, weapon, left: 20 });
}

/** Judge calm before contact. Only a valid hit on a living wild enemy can spend a use. */
export function coatedBlow(ctx: Context, services: QuietServices, registry: ContentRegistry, position: Position, weapon: string, npcId: bigint, tick: bigint): (() => void) | null {
  const coating = ctx.db.blade_coating.identity.find(ctx.sender);
  if (!coating || coating.weapon !== weapon) return null;
  const kind = fillings.get(coating.item), npc = ctx.db.world_npc.id.find(npcId);
  if (!kind || !npc || npc.spaceId !== position.spaceId) return null;
  const law = townLawOf(registry);
  if (npc.spaceId === 0 && law && (insideTown(law, npc) || insideTown(law, position))) return null;
  const target = quietTarget(ctx, registry, npc, tick), authored = target?.authored;
  if (!target || !authored || target.what.nature === 'lifeless' || target.what.nature === 'guard') return null;
  const outcome = quietOutcome('pipe', kind, target.what);
  if (outcome === null) return null;
  return () => {
    if (coating.left <= 1) ctx.db.blade_coating.identity.delete(ctx.sender);
    else ctx.db.blade_coating.identity.update({ ...coating, left: coating.left - 1 });
    const current = ctx.db.world_npc.id.find(npcId);
    if (!current || current.health === 0) return;
    const by = { from: position, tick, owner: ctx.sender, blowCenti: 0 };
    if (outcome === 'sleeps') putToSleep(ctx, registry, current, ctx.sender, tick, false, (row) => services.write(ctx, row));
    else if (outcome === 'poisoned') {
      const amount = venomCenti(quietBalance(registry), services.intelligence(ctx, ctx.sender, tick));
      giveEnemyStatus(ctx, registry, current, authored, { kind: 'poisoned', ticks: DART_TICKS, amount }, by);
    } else if (outcome === 'slowed') {
      giveEnemyStatus(ctx, registry, current, authored, { kind: 'slowed', ticks: DART_TICKS, amount: target.what.might === 'boss' ? 20 : 40 }, by);
    }
  };
}
export function firstBlade(registry: ContentRegistry, items: readonly { readonly itemKind: string }[]): string | undefined {
  return items.find(({ itemKind }) => isBlade(registry, itemKind))?.itemKind;
}
