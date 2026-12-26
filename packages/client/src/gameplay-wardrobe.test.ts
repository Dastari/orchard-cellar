import { bootstrapContentRegistry } from '@orchard/sim';
import { heldItemLook, LookHold, lookSheets, personLook, quiverItemLook, WardrobeArt, wornItemLook } from '@orchard/ui/wardrobe';
import { WEAPON_DESIGNS } from '@orchard/ui/wardrobe/weapon-looks';
import { localWardrobe, repositoryWardrobe } from '@orchard/ui/wardrobe/testing';
import { expect, it } from 'vitest';
import { villagers } from './gameplay-residents.js';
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
  expect(dressedAppearance(snapshot, 'peer', stored, 'turnip').wardrobe.held).toEqual({ thing: 'turnip' });
  expect(dressedAppearance(snapshot, 'peer', stored).wardrobe.held).toBeUndefined();
});
it('has a look for every item that is worn or used in the hand, with a drawing of its own action', async () => {
  const { wardrobe } = await localWardrobe(), registry = bootstrapContentRegistry(), blank: string[] = [];
  // A pack, a ring and a pendant are too small or hidden to be seen.
  const unseen = new Set(['back', 'ring', 'neck']);
  for (const item of registry.items.values()) {
    const equip = item.equip, kind = item.id.slice('item:'.length); if (!equip || unseen.has(equip.slot) || quiverItemLook(kind)) continue;
    const held = heldItemLook(kind), piece = wornItemLook(kind);
    if (held === undefined && (piece === undefined || wardrobe!.pieces[piece[1].piece]?.slot !== piece[0])) { blank.push(kind); continue; }
    if (held === undefined) continue;
    const design = wardrobe!.held[held.design]!, { groups } = wardrobe!.sheets.get(design.sheet)!;
    // A bow has frames of its own for the shot, and a sling is thrown.
    const action = equip.avatarAction === 'ranged_weapon' ? design.carry === 'sling' ? 'idle_cast' : 'idle_bow' : equip.avatarAction;
    // A weapon with a kind strikes the blows of that kind, each with a drawing of its own.
    const weapon = item.combat?.kind === undefined ? undefined : registry.weaponKinds.get(item.combat.kind)!, blows = wardrobe!.sheets.get(`${design.sheet}_blow`)?.groups;
    if (weapon?.blows && equip.avatarAction !== 'ranged_weapon') for (const blow of [weapon.blows.light, weapon.blows.second, weapon.blows.heavy, weapon.blows.special]) if (blow)
      for (const face of ['down', 'right', 'up']) expect(blows?.has(`blow_${blow.pose}${blow.back ? 'back' : ''}_${face}`), `${kind} blow_${blow.pose} ${face}`).toBe(true);
    // The newer weapons have no swing beside their blows.
    if (action && !(weapon && Object.hasOwn(WEAPON_DESIGNS, kind) && action.startsWith('swing_'))) for (const face of ['down', 'right', 'up']) expect(groups.has(`${action}_${face}`), `${kind} ${action}_${face}`).toBe(true);
  }
  expect(blank).toEqual([]);
});
it('uses every drawing of the wardrobe for some item or villager, except the few that have no use in the game yet', async () => {
  const { wardrobe } = await localWardrobe(), kinds = [...bootstrapContentRegistry().items.keys()].map(id => id.slice('item:'.length));
  const pieces = new Set(kinds.map(kind => wornItemLook(kind)?.[1].piece)), designs = new Set(kinds.map(kind => heldItemLook(kind)?.design));
  const looks = [...villagers.values()].flatMap(({ work, doing }) => [work, ...doing.values()]).map(({ figure }) => figure), ofVillagers = new Set(looks.flatMap(({ worn = {} }) => Object.values(worn).map(({ piece }) => piece)));
  // People of the roads and those who rob them wear what their row says.
  const registry = bootstrapContentRegistry(), ofPeople = new Set([...registry.npcs.values(), ...registry.enemies.values()].flatMap(row => 'outfit' in row && row.outfit ? Object.values(row.outfit.wears ?? {}).map(worn => worn?.piece) : []));
  ofPeople.add('cloak_bedroll'); // of everybody who sleeps outdoors (gameplay-people-life.ts)
  expect(Object.entries(wardrobe!.pieces).filter(([piece, { people }]) => people ? !ofVillagers.has(piece) || pieces.has(piece) : !pieces.has(piece) && !ofPeople.has(piece))).toEqual([]);
  expect(new Set(looks.flatMap(({ task }) => task ?? []))).toEqual(new Set(Object.keys(wardrobe!.tasks)));
  // The same for what they hold: their weapon, and the tool of their work.
  for (const row of [...registry.npcs.values(), ...registry.enemies.values()]) for (const thing of ['outfit' in row ? row.outfit?.holds : undefined, 'work' in row ? row.work?.tool : undefined]) if (thing) designs.add(thing.piece);
  expect(Object.keys(wardrobe!.held).filter(design => !designs.has(design)).sort()).toEqual(['bucket_milk', 'butterfly_net']);
  expect(Object.keys(wardrobe!.quivers).filter(quiver => !kinds.includes(quiver))).toEqual([]);
});
it('shows a quiver on the back, of the owner and of others', () => {
  expect(dressedAppearance(snapshot, 'peer', { ...stored, visibleGear: 'tricorn,quiver_hunter' }).wardrobe).toMatchObject({ worn: { head: { piece: 'head_tricorn' } }, quiver: { piece: 'quiver_hunter' } });
});
it('holds the previous complete look for world, other players, character book and portrait while new sheets load (BUG-226)', async () => {
  const source = await repositoryWardrobe();
  const index = (await source.index()) as { files: Record<string, [string, string]> };
  const gates = new Map<string, () => void>();
  const art = new WardrobeArt({
    index: () => Promise.resolve(index),
    picture: async file => {
      const sheet = Object.entries(index.files).find(([, pair]) => pair[0] === file)?.[0];
      if (sheet === 'hair_undercut' || sheet === 'start_shirt_farmer_blue') {
        await new Promise<void>(resolve => { gates.set(sheet, resolve); });
      }
      return source.picture(file);
    },
  });
  await art.load();
  const hold = new LookHold(art);
  const oldPeer = { hairKind: 'bob', hairColour: 'blonde', skin: 'light', eyes: 'natural', beard: 'none', shirtKind: 'farmer_green', pantsKind: 'farmer_black', shoesKind: 'blue' } as const;
  const newPeer = { ...oldPeer, hairKind: 'undercut', shirtKind: 'farmer_blue' } as const;
  await Promise.all(lookSheets(personLook(oldPeer), art.wardrobe!).map(sheet => art.request(sheet, 1)));

  // World renders oldPeer first; portrait and doll seed from world if not yet rendered separately.
  const worldBefore = dressedAppearance(snapshot, 'peer', oldPeer, 'empty', true, 'world', hold);
  expect(worldBefore.wardrobe.hair).toEqual({ style: 'bob', colour: 'blonde' });

  // Peer changes hair and shirt: world, doll and portrait all keep oldPeer until both new sheets load.
  const worldLoading = dressedAppearance(snapshot, 'peer', newPeer, 'empty', true, 'world', hold);
  const dollLoading = dressedAppearance(snapshot, 'peer', newPeer, 'empty', true, 'doll', hold);
  const portraitLoading = dressedAppearance(snapshot, 'peer', newPeer, 'empty', true, 'portrait', hold);
  expect(worldLoading.wardrobe.hair).toEqual({ style: 'bob', colour: 'blonde' });
  expect(worldLoading.wardrobe.shirt).toBe('farmer_green');
  expect(dollLoading.wardrobe.hair).toEqual({ style: 'bob', colour: 'blonde' });
  expect(portraitLoading.wardrobe.hair).toEqual({ style: 'bob', colour: 'blonde' });

  // Only hair arrives: shirt still missing, so oldPeer remains in all three views.
  gates.get('hair_undercut')!();
  await art.request('hair_undercut', 1);
  expect(dressedAppearance(snapshot, 'peer', newPeer, 'empty', true, 'world', hold).wardrobe.hair).toEqual({ style: 'bob', colour: 'blonde' });

  // Shirt arrives: world, doll and portrait all switch at once in one frame.
  gates.get('start_shirt_farmer_blue')!();
  await art.request('start_shirt_farmer_blue', 1);
  expect(dressedAppearance(snapshot, 'peer', newPeer, 'empty', true, 'world', hold).wardrobe).toMatchObject({ hair: { style: 'undercut', colour: 'blonde' }, shirt: 'farmer_blue' });
  expect(dressedAppearance(snapshot, 'peer', newPeer, 'empty', true, 'doll', hold).wardrobe).toMatchObject({ hair: { style: 'undercut', colour: 'blonde' }, shirt: 'farmer_blue' });
  expect(dressedAppearance(snapshot, 'peer', newPeer, 'empty', true, 'portrait', hold).wardrobe).toMatchObject({ hair: { style: 'undercut', colour: 'blonde' }, shirt: 'farmer_blue' });
});
