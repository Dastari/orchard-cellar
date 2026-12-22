import { bootstrapContentRegistry } from '@orchard/sim';
import { heldItemLook, wornItemLook } from '@orchard/ui/wardrobe';
import { localWardrobe } from '@orchard/ui/wardrobe/testing';
import { expect, it } from 'vitest';
import { dressedAppearance } from './gameplay-wardrobe.js';

const stored = { hairKind: 'hair_4_ginger', shirtKind: 'farmer_red', shoesKind: 'brown', pantsKind: 'farmer_blue' };
const equipment = ['head', 'body', 'legs', 'feet', 'hands'].map((slot, i) => ({ index: [1, 9, 7, 8, 6][i], itemKind: `hearth_rare_${slot}`, quantity: 1 }));
const snapshot = { identityHex: 'me', playerCells: { container: () => equipment }, appearances: new Map() } as unknown as Parameters<typeof dressedAppearance>[0];
const armour = Object.fromEntries(['head', 'body', 'legs', 'feet', 'hands'].map(slot => [slot, { piece: `${slot}_hearth_rare` }]));

it('dresses the owner from their own equipment and others only from what the world shows of them', () => {
  expect(dressedAppearance(snapshot, 'me', stored).wardrobe.worn).toEqual(armour);
  expect(dressedAppearance(snapshot, 'peer', stored).wardrobe.worn).toEqual({});
  const closed = { ...snapshot, playerCells: { container: () => { throw new Error('private'); } } } as unknown as typeof snapshot;
  const visibleGear = equipment.map(cell => cell.itemKind).join(',');
  expect(dressedAppearance(closed, 'peer', { ...stored, visibleGear }).wardrobe.worn).toEqual(armour);
  expect(dressedAppearance(closed, 'peer', { ...stored, visibleGear: 'hearth_rare_neck,not_a_helm' }).wardrobe.worn).toEqual({});
  expect(dressedAppearance(closed, 'peer', { ...stored, visibleGear: 'hearth_epic_shield' }).wardrobe.worn).toEqual({ shield: { piece: 'shield_hearth_epic' } });
});
it('shows the thing in the hand, and whether a light burns', () => {
  expect(dressedAppearance(snapshot, 'peer', stored, 'lantern', false).wardrobe.held).toEqual({ design: 'lantern_barn', lit: false });
  expect(dressedAppearance(snapshot, 'peer', stored, 'silver_axe').wardrobe.held).toEqual({ design: 'axe_felling', way: 'metal.silver/wood.ash/-/-', lit: true });
  expect(dressedAppearance(snapshot, 'peer', stored, 'turnip').wardrobe.held).toBeUndefined();
});
it('has a look for every item that is worn or used in the hand, with a drawing of its own action', async () => {
  const { wardrobe } = await localWardrobe(), registry = bootstrapContentRegistry(), blank: string[] = [];
  // A pack, a ring and a pendant are too small or hidden to be seen.
  const unseen = new Set(['back', 'ring', 'neck']);
  for (const item of registry.items.values()) {
    const equip = item.equip, kind = item.id.slice('item:'.length); if (!equip || unseen.has(equip.slot)) continue;
    const held = heldItemLook(kind), piece = wornItemLook(kind);
    if (held === undefined && (piece === undefined || wardrobe!.pieces[piece[1].piece]?.slot !== piece[0])) { blank.push(kind); continue; }
    if (held === undefined) continue;
    const groups = wardrobe!.sheets.get(wardrobe!.held[held.design]!.sheet)!.groups;
    if (equip.avatarAction) for (const face of ['down', 'right', 'up']) expect(groups.has(`${equip.avatarAction}_${face}`), `${kind} ${equip.avatarAction}_${face}`).toBe(true);
  }
  expect(blank).toEqual([]);
});
