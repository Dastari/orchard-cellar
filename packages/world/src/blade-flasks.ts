import {
  weaponKindOf,
  type ContentRegistry, type Dart,
} from '@orchard/sim';
import { SenderError, table, t } from 'spacetimedb/server';
import type { WorldReducerContext as Context } from './index.js';
import type { QuietServices } from './quiet-tools.js';

type Who = Context['sender'];
type Position = NonNullable<ReturnType<Context['db']['player_position']['identity']['find']>>;
const blades = new Set(['sword', 'great_sword', 'thin_sword', 'dagger', 'dagger_pair', 'axe', 'great_axe', 'spear', 'halberd']);
const fillings = new Map<string, Dart>([['vial_poison', 'poison'], ['vial_sleep', 'sleep'], ['vial_numbing', 'numbing']]);
export const bladeFilling = (item: string) => fillings.get(item);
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

export function firstBlade(registry: ContentRegistry, items: readonly { readonly itemKind: string }[]): string | undefined {
  return items.find(({ itemKind }) => isBlade(registry, itemKind))?.itemKind;
}
