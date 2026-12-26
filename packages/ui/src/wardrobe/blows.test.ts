import { expect, it } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { localWardrobe } from './testing.js';
import { blowSheets, carriedLook, figureLayers, lookSheets, LookHold, prefetchBlows, sheetCell, wornItemLook, type WardrobeLook } from './index.js';
import { SHIELD_DESIGNS, WEAPON_DESIGNS, WEAPON_TRAILS } from './weapon-looks.js';

const art = await localWardrobe(256 * 1024 * 1024), wardrobe = art.wardrobe!;
const look = (weapon: string, ...worn: string[]): WardrobeLook => ({ skin: 'tan', hair: null, beard: null, shirt: wardrobe.starters.shirt[0]!, pants: wardrobe.starters.pants[0]!, shoes: wardrobe.starters.shoes[0]!,
  worn: Object.fromEntries(worn.map(kind => wornItemLook(kind)!)), held: carriedLook(weapon)! }) as unknown as WardrobeLook;

it('has a drawing in the hand or on the arm for every new weapon and shield', () => {
  const items = bootstrapContentRegistry().items;
  for (const [kind, design] of Object.entries(WEAPON_DESIGNS)) { expect(items.has(`item:${kind}`), kind).toBe(true); expect(wardrobe.held[design], design).toBeDefined(); expect(wardrobe.sheets.has(`${wardrobe.held[design]!.sheet}_blow`) || items.get(`item:${kind}`)!.ranged !== undefined, design).toBe(true); }
  for (const [kind, drawing] of Object.entries(SHIELD_DESIGNS)) { expect(items.has(`item:${kind}`), kind).toBe(true); expect(wardrobe.pieces[`shield_${drawing}`]?.slot).toBe('shield'); }
});
it('colours the air behind every weapon of legend and of the four sets, and behind no plain one', () => {
  const registry = bootstrapContentRegistry();
  for (const kind of Object.keys(WEAPON_DESIGNS)) {
    const item = registry.items.get(`item:${kind}`)!, strikes = registry.weaponKinds.get(item.combat!.kind!)?.blows !== undefined, great = item.quality === 'legendary' || item.quality === 'epic';
    expect(WEAPON_TRAILS[kind] !== undefined, kind).toBe(strikes && great);
  }
});
it('strikes with the blow drawings of body, clothes and weapon together, and never fetches them for what nobody strikes with', async () => {
  const armed = look('broadsword', 'hearth_rare_shield'); expect(blowSheets(armed, wardrobe).length).toBeGreaterThan(4); expect(blowSheets(look('watering_can'), wardrobe)).toEqual([]);
  await Promise.all(lookSheets(armed, wardrobe).map(sheet => art.request(sheet))); prefetchBlows(armed, art);
  await Promise.all(blowSheets(armed, wardrobe).map(sheet => art.request(sheet)));
  // The legs stand still during a blow; everything that moves with the arms has a drawing of its own.
  const layers = figureLayers(armed, 'blow_slash_right', 2, wardrobe, sheet => art.has(sheet))!; expect(layers.length).toBeGreaterThan(5); expect(layers.filter(({ sheet }) => !sheet.endsWith('_blow')).map(({ part }) => part).sort()).toEqual(['pants', 'shoes']);
});
it('levers in both hands with sleeves moving and the shield on the back', () => {
  const tool = look('pry_bar', 'hearth_rare_shield', 'hearth_rare_body', 'hearth_rare_hands');
  for (const face of ['up', 'down', 'right']) {
    const group = `blow_pry_${face}`, layers = figureLayers(tool, group, 3, wardrobe, () => true)!;
    for (const part of ['held', 'base', 'body', 'gloves']) expect(layers.find(layer => layer.part === part)?.sheet).toMatch(/_pry$/u);
    const shield = wardrobe.sheets.get(layers.find(layer => layer.part === 'shield')!.sheet)!;
    expect(sheetCell(shield, group, 3)).toBeDefined();
    expect(sheetCell(shield, group, 3)).toBe(sheetCell(shield, `idle_two_${face}`, 0));
  }
});
it('stands still with the weapon in sight until the picture of its blow is here, and never strikes with an empty hand', () => {
  for (const weapon of ['broadsword', 'double_axe', 'halberd']) for (const face of ['down', 'right', 'up']) {
    const armed = look(weapon), own = `${wardrobe.held[carriedLook(weapon)!.design!]!.sheet}_blow`, group = [...wardrobe.sheets.get(own)!.groups.keys()].find(name => name.endsWith(`_${face}`))!;
    const early = figureLayers(armed, group, 1, wardrobe, sheet => sheet !== own)!; expect(early.some(({ part, sheet }) => part === 'held' && !sheet.endsWith('_blow')), `${weapon} ${group}`).toBe(true); expect(early.some(({ sheet }) => sheet.endsWith('_blow'))).toBe(false);
    expect(figureLayers(armed, group, 1, wardrobe, () => true)!.some(({ part, sheet }) => part === 'held' && sheet === own)).toBe(true);
  }
  // While the new weapon is on its way the last one is still shown: an axe has no thrust, and the hand is not empty either.
  const other = figureLayers(look('double_axe'), 'blow_thrust_right', 1, wardrobe, () => true)!;
  expect(other.some(({ part, sheet }) => part === 'held' && !sheet.endsWith('_blow'))).toBe(true); expect(other.some(({ sheet }) => sheet.endsWith('_blow'))).toBe(false);
});
it('asks for the blows as soon as somebody takes a weapon in the hand', async () => {
  const fresh = await localWardrobe(), asked: string[] = [], fine: string[] = [], request = fresh.request.bind(fresh); fresh.request = (name, density) => { asked.push(name); if (density === 2) fine.push(name); return request(name, density); };
  const hold = new LookHold(fresh), armed = look('broadsword'); hold.resolve('me', armed); await Promise.all(lookSheets(armed, fresh.wardrobe!).map(sheet => request(sheet))); expect(asked.some(name => name.endsWith('_blow'))).toBe(false);
  hold.resolve('me', armed); expect(asked).toContain(`${fresh.wardrobe!.held[carriedLook('broadsword')!.design!]!.sheet}_blow`);
  // The fine ones as well, so that the first blow is not drawn coarse.
  expect([...fine].sort()).toEqual([...blowSheets(armed, fresh.wardrobe!)].sort());
});
it('moves the sleeves and gloves of everything players wear in every blow', () => {
  const blows = [...wardrobe.sheets.get('base_blow')!.groups.keys()], missing: string[] = [];
  for (const { id, equip } of bootstrapContentRegistry().items.values()) {
    if (equip?.slot !== 'body' && equip?.slot !== 'hands') continue;
    const piece = wornItemLook(id.slice('item:'.length)); if (piece === undefined) continue;
    const { sheet } = wardrobe.pieces[piece[1].piece]!, drawn = wardrobe.sheets.get(`${sheet}_blow`)?.groups;
    if (drawn === undefined || blows.some(group => !drawn.has(group))) missing.push(id);
  }
  expect(missing).toEqual([]);
});
