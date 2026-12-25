import { SenderError, table, t } from 'spacetimedb/server';
import { DYE_STATION, DYEABLE_SLOTS, EQUIPMENT_SLOTS, isDyePart, PLAIN, takeGoods, withDye, type CarriedContainers, type ContentRegistry } from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';

/**
 * Dyed clothes (wiki: Roadmap/Mix and Match Wardrobe, W9). A character's colours for a kind of clothes, one row per kind that is not
 * as it was made. The rules are in the simulation; others see the colours through `player_appearance.visibleGear`.
 */
export const clothes_dye = table(
  { name: 'clothes_dye', indexes: [{ accessor: 'by_owner', algorithm: 'btree', columns: ['owner'] }] },
  { /** `character:itemKind` */ id: t.string().primaryKey(), owner: t.identity(), itemKind: t.string(), /** Four words, see `dyeing.ts` in the simulation. */ dyes: t.string() },
);
type Identity = Context['sender'];
const rowId = (owner: Identity, itemKind: string): string => `${owner.toHexString()}:${itemKind}`;
export const dyesOf = (ctx: { readonly db: Pick<Context['db'], 'clothes_dye'> }, owner: Identity) => (itemKind: string): string | undefined => ctx.db.clothes_dye.id.find(rowId(owner, itemKind))?.dyes;

/** What the world lends to this file. */
export interface DyeServices {
  readonly registry: (ctx: Context) => ContentRegistry;
  readonly stationNear: (ctx: Context, station: string) => boolean;
  /** The kind that is worn in a slot of the equipment, if any. */
  readonly worn: (ctx: Context, slot: number) => string | undefined;
  readonly carry: (ctx: Context, change: (carried: CarriedContainers) => CarriedContainers) => void;
  /** Tells everybody what is worn. */
  readonly show: (ctx: Context) => void;
}
/** One bath: one part of one worn piece takes a colour. `dye` is the name of the colour, or `-` to wash the part back to what it was, which costs nothing. */
export function dyeClothes(services: DyeServices, ctx: Context, { slot, part, dye }: { slot: string; part: string; dye: string }): void {
  if (!services.stationNear(ctx, DYE_STATION.slice('station.'.length))) throw new SenderError('dye_vats_required');
  if (!(DYEABLE_SLOTS as readonly string[]).includes(slot) || !isDyePart(part)) throw new SenderError('dye_part_unknown');
  const itemKind = services.worn(ctx, EQUIPMENT_SLOTS.find(({ id }) => id === slot)!.index);
  if (itemKind === undefined) throw new SenderError('dye_nothing_worn');
  const bath = dye === PLAIN ? null : services.registry(ctx).dyes.get(`dye:${dye}`);
  if (bath === undefined || bath?.retired === true) throw new SenderError('dye_unknown');
  const id = rowId(ctx.sender, itemKind), row = ctx.db.clothes_dye.id.find(id), before = row?.dyes ?? '', after = withDye(before, part, dye);
  if (after === before) throw new SenderError('dye_same_colour');
  if (bath !== null) services.carry(ctx, carried => {
    const left = takeGoods(carried, { kind: 'shapeless', recipeId: bath.id, inputs: Object.fromEntries(bath.cost.map(({ item, count }) => [item.slice('item:'.length), count])), output: { itemKind: itemKind, quantity: 1 } });
    if (left === null) throw new SenderError('dye_goods_missing'); return left;
  });
  if (after === '') ctx.db.clothes_dye.id.delete(id);
  else if (row === null) ctx.db.clothes_dye.insert({ id, owner: ctx.sender, itemKind, dyes: after });
  else ctx.db.clothes_dye.id.update({ ...row, dyes: after });
  services.show(ctx);
}
