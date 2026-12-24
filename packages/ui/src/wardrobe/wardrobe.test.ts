import { createCanvas, ImageData } from '@napi-rs/canvas';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, runtimePlayerAppearanceCatalog } from '@orchard/sim';
import { drawArt } from '../art-density.js';
import { type ActorMotion, actorPose, carriedInFront, composeFigure, figureAnchors, FigureCache, figureFace, figureLayers, type FigurePose, heldTip, knownWay, lookSheets, parseWardrobe, personLook, pixelColour, sheetCell, sideShotPose,
  figureCrop, figureReach, tintPalette, WardrobeArt, type FigurePart, type Wardrobe, type WardrobeLook, type WornSlot } from './index.js';
import { localWardrobe, repositoryWardrobe } from './testing.js';

let art: WardrobeArt, wardrobe: Wardrobe;
beforeAll(async () => {
  art = await localWardrobe(); wardrobe = art.wardrobe!;
  vi.stubGlobal('document', { createElement: () => createCanvas(64, 64) }); vi.stubGlobal('ImageData', ImageData);
});
afterAll(() => vi.unstubAllGlobals());

const person: WardrobeLook = { skin: 'light', hair: { style: 'long_wavy', colour: 'brown' }, beard: { style: 'full', colour: 'brown' }, shirt: 'farmer_green', pants: 'farmer_blue', shoes: 'brown' };
const worn = (pieces: Partial<Record<WornSlot, string>>): WardrobeLook['worn'] => Object.fromEntries(Object.entries(pieces).map(([slot, piece]) => [slot, { piece }]));
const armoured: WardrobeLook = { ...person, worn: worn({ head: 'head_felt_cap', body: 'body_brigandine', legs: 'legs_breeches', feet: 'feet_riding_boots', hands: 'hands_gauntlets', cloak: 'cloak_short_cape' }) };
const all = (): boolean => true;
const parts = (look: WardrobeLook, group: string, index = 0, has: (sheet: string) => boolean = all): readonly FigurePart[] | undefined => figureLayers(look, group, index, wardrobe, has)?.map(layer => layer.part);
const sheetOf = (look: WardrobeLook, group: string, part: FigurePart, has: (sheet: string) => boolean = all): string | undefined => figureLayers(look, group, 0, wardrobe, has)?.find(layer => layer.part === part)?.sheet;

describe('layer order', () => {
  const shielded = { ...armoured, worn: { ...armoured.worn, shield: { piece: 'shield_hearth_rare' } }, held: { design: 'sword_iron' } };
  it('puts the cloak behind and the sword in front of an actor who faces us or looks aside', () => {
    for (const group of ['idle_down', 'walk_right', 'swing_sword_down']) expect(parts(shielded, group), group)
      .toEqual(['cloak', 'base', 'legs', 'feet', 'hands', 'body', 'gloves', 'cloak front', 'beard', 'hair', 'head', 'shield', 'held']);
  });
  it('puts the held thing and the shield on the arm behind an actor who faces away, and the cloak over everything', () => {
    expect(parts(shielded, 'walk_up')).toEqual(['held', 'shield', 'base', 'legs', 'feet', 'hands', 'body', 'gloves', 'cloak', 'cloak front', 'beard', 'hair', 'head']);
  });
  it('moves the shield to the back when both hands work', () => {
    const digging = { ...shielded, held: { design: 'pick_mattock' } };
    expect(parts(digging, 'swing_pickaxe_up')!.at(-1)).toBe('shield');
    expect(parts(digging, 'swing_pickaxe_down')!.slice(-2)).toEqual(['shield', 'held']);
  });
  it('hangs a quiver on the back, below everything from the front and above everything from behind', () => {
    const archer = { ...armoured, quiver: { piece: 'quiver_hunter' }, held: { design: 'bow_iron' } };
    expect(parts(archer, 'ranged_weapon_down')!.slice(0, 2)).toEqual(['quiver', 'cloak']);
    expect(parts(archer, 'ranged_weapon_down')).toContain('quiver front');
    expect(parts(archer, 'ranged_weapon_up')!.slice(-1)).toEqual(['quiver']);
    expect(parts(archer, 'ranged_weapon_right')!.slice(-2)).toEqual(['quiver', 'held']);
    // One back: the shield takes it while both hands work, the quiver has it while the shield is on the arm.
    const both = { ...archer, worn: { ...archer.worn, shield: { piece: 'shield_hearth_rare' } } };
    expect(parts(both, 'ranged_weapon_up')!.filter(part => part === 'shield' || part === 'quiver')).toHaveLength(0);
    expect(parts(both, 'idle_right')!.filter(part => part === 'shield' || part === 'quiver')).toEqual(['shield', 'quiver']);
  });
  it('lets a skirt hang over the shoes and trousers go into them', () => {
    const order = (legs: string): readonly FigurePart[] => parts({ ...person, worn: worn({ legs, feet: 'feet_work_boots' }) }, 'idle_down')!.filter(part => part === 'legs' || part === 'feet');
    expect(order('legs_long_skirt')).toEqual(['feet', 'legs']); expect(order('legs_breeches')).toEqual(['legs', 'feet']);
  });
  it('knows the side a rider looks to', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 11, 12, 17, 18, 23].map(index => figureFace('mount', index))).toEqual(['down', 'down', 'right', 'right', 'up', 'up', 'down', 'down', 'right', 'right', 'up', 'up']);
    expect(parts(armoured, 'mount', 4)!.indexOf('cloak')).toBeGreaterThan(parts(armoured, 'mount', 4)!.indexOf('gloves'));
  });
  it('draws nothing in the hand and no shield of a sleeper', () => {
    expect(parts(shielded, 'lying_right')).not.toContain('held'); expect(parts(shielded, 'lying_right')).not.toContain('shield');
  });
});

describe('hair and hats', () => {
  it.each([['head_flower_garland', 'hair_long_wavy', 'beard_full'], ['head_felt_cap', 'hair_long_wavy_under', 'beard_full'],
    ['head_cloth_hood', 'hair_long_wavy_fringe', 'beard_full_fringe'], ['head_greathelm', undefined, 'beard_full']] as const)('%s', (head, hair, beard) => {
    const look = { ...person, worn: worn({ head }) };
    expect(sheetOf(look, 'idle_down', 'hair')).toBe(hair); expect(sheetOf(look, 'idle_down', 'beard')).toBe(beard);
  });
  it('leaves a bald head bald', () => { expect(parts({ ...person, hair: null, beard: null }, 'idle_down')).not.toContain('hair'); });
  it('shows all of the hair until both the hat and the hair for it are here', () => {
    const look = { ...person, worn: worn({ head: 'head_felt_cap' }) };
    for (const absent of ['worn_head_felt_cap', 'hair_long_wavy_under']) {
      expect(parts(look, 'idle_down', 0, sheet => sheet !== absent)).not.toContain('head');
      expect(sheetOf(look, 'idle_down', 'hair', sheet => sheet !== absent)).toBe('hair_long_wavy');
    }
  });
});

describe('fallbacks', () => {
  const clothing = new Map([['shirt', 'body'], ['pants', 'legs'], ['shoes', 'feet']] as const);
  it('never shows a naked or headless figure, whatever sheet is missing, in any pose', () => {
    const looks = [person, armoured, { ...person, worn: worn(Object.fromEntries((['head', 'body', 'legs', 'feet', 'hands', 'shield'] as const).map(slot => [slot, `${slot}_hearth_epic`]))) }];
    const poses = [...wardrobe.sheets.get('base')!.groups].flatMap(([group, [, count]]) => group === 'mount' ? [0, 2, 4].map(index => [group, index] as const) : [[group, count - 1] as const]);
    for (const look of looks) for (const absent of ['', ...lookSheets(look, wardrobe)]) for (const [group, index] of poses) {
      const drawn = parts(look, group, index, sheet => sheet !== absent); if (drawn === undefined) continue;
      expect(drawn).toContain('base'); expect(drawn).toContain('hands'); expect(drawn).toContain('hair');
      for (const [starter, piece] of clothing) expect(drawn.includes(starter) || drawn.includes(piece), `${group} without ${absent}: ${starter}`).toBe(true);
    }
  });
  it('gives up only without the sheets that every character needs', () => {
    for (const absent of ['base', 'hands', 'start_shirt_farmer_green', 'start_pants_farmer_blue', 'start_shoes_brown', 'hair_long_wavy']) expect(parts(person, 'idle_down', 0, sheet => sheet !== absent)).toBeUndefined();
    expect(parts(armoured, 'idle_down', 0, sheet => sheet !== 'worn_body_brigandine')).toContain('shirt');
  });
  it('treats names it does not know as missing', () => {
    const odd: WardrobeLook = { ...person, shirt: 'silk', hair: { style: 'wig', colour: 'plaid' }, worn: { head: { piece: 'body_brigandine' }, body: { piece: 'none' } }, held: { design: 'spoon' } };
    expect(parts(odd, 'idle_down')).toEqual(['base', 'pants', 'shoes', 'shirt', 'hands', 'beard', 'hair']);
  });
  it('leaves out a held thing that has no drawing for the pose', () => {
    expect(parts({ ...person, held: { design: 'axe_felling' } }, 'swing_sword_down')).not.toContain('held');
    expect(parts({ ...person, held: { design: 'axe_felling' } }, 'mount')).not.toContain('held');
  });
  it('keeps the starting clothes under Hearth armour, and shows bare ankles in sandals', () => {
    expect(parts({ ...person, worn: worn({ body: 'body_hearth_rare' }) }, 'idle_down')).toEqual(expect.arrayContaining(['shirt', 'body']));
    expect(sheetOf({ ...person, worn: worn({ feet: 'feet_sandals' }) }, 'idle_down', 'pants')).toBe('start_pants_farmer_blue_ankle');
  });
});

describe('colours', () => {
  it('exchanges the keys of each part for a material and touches nothing else', () => {
    const { colours } = wardrobe, palette = Uint32Array.from([0, ...colours.keys.main, ...colours.keys.trim, '123456'].map(hex => hex === 0 ? 0 : pixelColour(hex as string)));
    const tinted = [...tintPalette(palette, 'way:metal.gold/-/cloth.red/-', colours)];
    expect(tinted).toEqual([0, ...colours.ramps['metal']!['gold']!.map(pixelColour), ...colours.keys.trim.map(pixelColour), pixelColour('123456')]);
  });
  it('gives every skin tone its own face and lets the eyes be chosen', () => {
    const { colours } = wardrobe, palette = Uint32Array.from([...colours.skin.key, colours.eyes.key].map(pixelColour));
    const tones = Object.keys(colours.skin.tones); expect(tones).toEqual(['fair', 'light', 'tan', 'brown', 'deep', 'ebony']);
    expect(new Set(tones.map(tone => [...tintPalette(palette, `skin:${tone}`, colours)].join())).size).toBe(6);
    expect(tintPalette(palette, 'skin:deep/violet', colours).at(-1)).toBe(pixelColour(colours.eyes.colours['violet']!));
    expect(tintPalette(palette, 'skin:unknown', colours)).toEqual(tintPalette(palette, 'skin:light', colours));
  });
  it('knows every colour that a design names', () => {
    const designs = [...Object.values(wardrobe.pieces), ...Object.values(wardrobe.held), ...Object.values(wardrobe.quivers)];
    expect(designs.filter(design => design.way !== undefined && !knownWay(design.way, wardrobe.colours))).toEqual([]);
    expect(knownWay('metal.cheese/-/-/-', wardrobe.colours)).toBe(false);
  });
  it('leaves no key colour in a finished picture', async () => {
    const look = { ...armoured, held: { design: 'torch_rag' } }, own = await localWardrobe();
    await Promise.all(lookSheets(look, wardrobe).map(sheet => own.request(sheet)));
    const layers = figureLayers(look, 'hold_idle_right', 0, wardrobe, sheet => own.has(sheet))!, seen = new Set(composeFigure(layers, 'hold_idle_right', 0, 1, own.reader(1)));
    for (const key of [...Object.values(wardrobe.colours.keys)].flat()) expect(seen.has(pixelColour(key)), key).toBe(false);
  });
});

describe('choices of a character', () => {
  it('have a drawing or a colour for every name that the content offers, and offer all that is drawn', () => {
    const offered = runtimePlayerAppearanceCatalog(bootstrapContentRegistry())!, { colours } = wardrobe;
    expect(offered.hairKinds.filter(kind => kind !== 'bald').sort()).toEqual([...wardrobe.hair].sort());
    expect(offered.beards.filter(kind => kind !== 'none').sort()).toEqual([...wardrobe.beards].sort());
    expect([...offered.hairColours].sort()).toEqual(Object.keys(colours.hair).sort());
    expect([...offered.skins].sort()).toEqual(Object.keys(colours.skin.tones).sort());
    expect(offered.eyes.filter(kind => kind !== 'natural').sort()).toEqual(Object.keys(colours.eyes.colours).sort());
    expect(offered.shirtKinds).toEqual(wardrobe.starters.shirt); expect(offered.pantsKinds).toEqual(wardrobe.starters.pants); expect(offered.shoesKinds).toEqual(wardrobe.starters.shoes);
  });
  it('become a look: bald and beardless are nothing, natural eyes come from the skin', () => {
    const clothes = { shirtKind: 'farmer_red', pantsKind: 'farmer_black', shoesKind: 'black' };
    expect(personLook({ hairKind: 'bald', ...clothes, hairColour: 'white', skin: 'deep', eyes: 'natural', beard: 'full' }))
      .toEqual({ skin: 'deep', hair: null, beard: { style: 'full', colour: 'white' }, shirt: 'farmer_red', pants: 'farmer_black', shoes: 'black' });
    expect(personLook({ hairKind: 'hair_2_black', ...clothes })).toEqual({ skin: 'light', hair: { style: 'quiff', colour: 'black' }, beard: null, shirt: 'farmer_red', pants: 'farmer_black', shoes: 'black' });
    expect(personLook({ hairKind: 'mop', ...clothes, hairColour: 'rose', eyes: 'violet' })).toMatchObject({ eyes: 'violet', hair: { style: 'mop', colour: 'rose' } });
  });
});
describe('sheets', () => {
  it('have both pictures with equal cells and no half-transparent pixel', async () => {
    const own = await localWardrobe(1e9), names = [...wardrobe.sheets.keys()].filter((_, index) => index % 9 === 0);
    for (const name of names) {
      await Promise.all([own.request(name, 1), own.request(name, 2)]);
      const { size, cells } = wardrobe.sheets.get(name)!, [small, large] = ([1, 2] as const).map(density => own.reader(density).pixels(name)) as [ReturnType<ReturnType<WardrobeArt['reader']>['pixels']>, ReturnType<ReturnType<WardrobeArt['reader']>['pixels']>];
      expect(large.width).toBe(small.width * 2); expect(small.width).toBe(Math.min(16, cells) * size);
      for (const { palette } of [small, large]) expect(palette.every(colour => colour === 0 || colour >>> 24 === 255)).toBe(true);
      // Every native pixel is one of its four art pixels, so outlines and key colours survive.
      const mixed = [...small.indices].findIndex((colour, at) => {
        if (small.palette[colour] === 0) return false;
        const x = at % small.width, y = Math.floor(at / small.width);
        return ![0, 1, large.width, large.width + 1].some(offset => large.palette[large.indices[y * 2 * large.width + x * 2 + offset]!] === small.palette[colour]);
      });
      expect(mixed, name).toBe(-1);
    }
  });
  it('refuses an index that names a sheet it does not have', async () => {
    const file = await (await repositoryWardrobe()).index() as { catalogue: { sheets: Record<string, unknown> } };
    const sheets = Object.fromEntries(Object.entries(file.catalogue.sheets).filter(([name]) => name !== 'base'));
    expect(() => parseWardrobe({ ...file, catalogue: { ...file.catalogue, sheets } })).toThrow('base');
    expect(() => parseWardrobe({ schemaVersion: 2 })).toThrow('Invalid wardrobe index');
  });
  it('draws every body pose for every layer that is worn on the body', () => {
    const poses = [...wardrobe.sheets.get('base')!.groups.keys()];
    for (const [id, piece] of Object.entries(wardrobe.pieces)) for (const pose of poses) {
      if (piece.slot === 'shield' && pose.startsWith('lying')) continue;
      expect(sheetCell(wardrobe.sheets.get(piece.sheet)!, pose, 0), `${id} ${pose}`).toBeDefined();
    }
  });
});

describe('poses', () => {
  it('climbs with both hands once the clothes have that pose, whatever is held, and walks as before until then', () => {
    const climb = (facing: ActorMotion['facing'], clothes: Wardrobe) => actorPose({ ...person, held: { design: 'torch_rag' } }, { facing, moving: true, frame: 8, climbing: true }, clothes).group;
    const base = wardrobe.sheets.get('base')!, groups = new Map([...base.groups, ['climb_up', [0, 6]], ['climb_right', [6, 6]]] as const), drawn: Wardrobe = { ...wardrobe, sheets: new Map([...wardrobe.sheets, ['base', { ...base, groups }]]) };
    // Nobody sees the far side of a hill: there is no picture for it.
    expect((['up', 'left', 'right', 'down'] as const).map(facing => climb(facing, drawn))).toEqual(['climb_up', 'climb_right', 'climb_right', 'hold_walk_down']);
    if (!base.groups.has('climb_up')) expect(climb('up', wardrobe)).toBe('hold_walk_up');
    expect(actorPose(person, { facing: 'up', moving: true, frame: 8 }, drawn).group).toBe('walk_up');
  });
  it('lets a blade hang at the side and holds everything else in front', () => {
    const with_ = (design: string): WardrobeLook => ({ ...person, held: { design } });
    expect(carriedInFront(with_('sword_iron'), wardrobe)).toBe(false); expect(carriedInFront(with_('axe_felling'), wardrobe)).toBe(true); expect(carriedInFront(person, wardrobe)).toBe(false);
    expect(actorPose(with_('sword_iron'), { facing: 'left', moving: true, frame: 7 }, wardrobe)).toEqual({ group: 'walk_right', index: 1 });
    expect(actorPose(with_('torch_rag'), { facing: 'up', moving: true, frame: 7 }, wardrobe)).toEqual({ group: 'hold_walk_up', index: 2 });
    expect(actorPose(with_('torch_rag'), { facing: 'up', moving: false, frame: 0, flame: 9 }, wardrobe)).toEqual({ group: 'hold_idle_up', index: 3 });
  });
  it('holds a bow in the front hand when seen from the side, with no arm stretched out behind', async () => {
    const at = (design: string, motion: Partial<ActorMotion>) => actorPose({ ...person, held: { design } }, { facing: 'left', moving: false, frame: 0, ...motion }, wardrobe);
    for (const design of Object.keys(wardrobe.held).filter(id => /bow|sling/.test(id))) {
      expect(at(design, {}), design).toEqual({ group: 'ranged_weapon_right', index: 5 });
      expect(at(design, { moving: true, frame: 8 }), design).toEqual({ group: 'ranged_weapon_right', index: 5, stride: { group: 'walk_right', index: 2, bob: 0, from: 28 } });
      expect(at(design, { facing: 'down' }).group, design).toBe('hold_idle_down');
    }
    expect(at('torch_rag', {}).group).toBe('hold_idle_right');
    const look = { ...person, held: { design: 'bow_wooden' } }; await Promise.all(lookSheets(look, wardrobe).map(sheet => art.request(sheet)));
    const body = (pose: FigurePose): Uint32Array => composeFigure(figureLayers(look, pose.group, pose.index, wardrobe, sheet => art.has(sheet))!.filter(layer => layer.part !== 'held' && layer.part !== 'hair'), pose.group, pose.index, 1, art.reader(1), pose);
    // How far the body reaches behind and before the foot at the height of the arms.
    const reach = (pose: FigurePose, lift = 0): readonly [number, number] => { const image = body(pose), columns = Array.from({ length: 64 }, (_, x) => x).filter(x => [32, 33, 34, 35].some(y => image[(y + lift) * 64 + x] !== 0)); return [32 - columns[0]!, columns.at(-1)! - 32]; };
    const top = (image: Uint32Array): number => Math.floor(image.findIndex(colour => colour !== 0) / 64);
    expect(reach({ group: 'hold_idle_right', index: 0 })[0]).toBeGreaterThan(6);
    for (const pose of [at('bow_wooden', {}), ...[0, 1, 2, 3, 4, 5].map(frame => at('bow_wooden', { moving: true, frame }))]) { const [behind, ahead] = reach(pose, pose.stride?.bob); expect(ahead).toBeGreaterThan(behind); expect(behind).toBeLessThan(6); }
    // Walking, the head is where the ordinary walk has it, so no waistband shows above the shirt.
    for (const frame of [0, 1, 2, 3, 4, 5]) expect(top(body(at('bow_wooden', { moving: true, frame })))).toBe(top(body({ group: 'walk_right', index: frame })));
    for (const frame of [0, 1, 2, 3, 4, 5]) {
      const pose = sideShotPose(look, 'jump', frame, wardrobe)!, [behind, ahead] = reach(pose, pose.stride!.bob); expect(ahead).toBeGreaterThan(behind);
      // The head is where the jump has it.
      expect(top(body(pose))).toBe(top(body({ group: 'jump_right', index: frame })));
    }
    expect(sideShotPose({ ...person, held: { design: 'sword_iron' } }, 'jump', 0, wardrobe)).toBeUndefined();
  });
  it('draws a staff back, thrusts it, and lifts it on standing legs, with the spell at its head', async () => {
    const look: WardrobeLook = { ...person, held: { design: 'staff_root', lit: true } }; await Promise.all(lookSheets(look, wardrobe).map(sheet => art.request(sheet)));
    const at = (gesture: 'thrust' | 'call', released: boolean, moving = false) => actorPose(look, { facing: 'left', moving, frame: 2, cast: { gesture, released } }, wardrobe);
    expect([at('thrust', false), at('thrust', true)].map(({ group, index }) => [group, index])).toEqual([['swing_sword_right', 3], ['swing_sword_right', 0]]);
    expect(at('call', false)).toEqual({ group: 'jump_right', index: 2, focus: true, stride: { group: 'idle_right', index: 0, bob: 6 } });
    expect(at('call', true, true).stride).toEqual({ group: 'walk_right', index: 2, bob: 7 });
    const tips = [at('thrust', false), at('thrust', true), at('call', false), at('call', true)].map(pose => {
      const layers = figureLayers(look, pose.group, pose.index, wardrobe, sheet => art.has(sheet))!; expect(layers.some(layer => layer.part === 'held')).toBe(true);
      return figureAnchors(pose, false, heldTip(layers, pose.group, pose.index, art.reader(1))).tip!; });
    // Behind them, then well in front of them; the call stands still and its staff points up.
    expect(tips[1]!.x - tips[0]!.x).toBeGreaterThan(8); expect(Math.abs(tips[3]!.x - tips[2]!.x)).toBeLessThan(4); for (const tip of tips) expect(tip.y).toBeLessThan(34);
  });
  it('keeps walking under a drawn bow, and cuts a boatman at the waist', async () => {
    const look = { ...person, held: { design: 'bow_wooden' } }; await Promise.all(lookSheets(look, wardrobe).map(sheet => art.request(sheet)));
    const layers = figureLayers(look, 'ranged_weapon_right', 1, wardrobe, sheet => art.has(sheet))!, read = art.reader(1);
    const pose = actorPose(look, { facing: 'right', moving: true, frame: 1, action: { kind: 'ranged_weapon', frame: 1 } }, wardrobe);
    expect(pose.stride).toEqual({ group: 'walk_right', index: 1, bob: -1, from: 27 });
    const still = composeFigure(layers, pose.group, pose.index, 1, read), walking = composeFigure(layers, pose.group, pose.index, 1, read, pose);
    const rows = (image: Uint32Array, from: number, to: number): string => image.slice(from * 64, to * 64).join();
    expect(rows(walking, 37, 41)).not.toBe(rows(still, 37, 41));
    const seated = figureLayers({ ...person, hair: null, beard: null }, 'mount', 0, wardrobe, sheet => art.has(sheet))!, cut = composeFigure(seated, 'mount', 0, 1, read, { waist: 18 });
    // A boatman's hands reach one row lower at 2x than at 1x.
    await Promise.all(seated.map(layer => art.request(layer.sheet, 2)));
    expect(composeFigure(seated, 'mount', 0, 2, art.reader(2), { waist: 18 }).slice(52 * 128).every(colour => colour === 0)).toBe(true);
    expect(cut.slice(26 * 64).every(colour => colour === 0)).toBe(true); expect(cut.some(colour => colour !== 0)).toBe(true);
  });
});

describe('bounded caches', () => {
  it('forgets the oldest sheets and palettes, and fetches them again when they are needed', async () => {
    const budget = 400_000, own = await localWardrobe(budget), names = [...wardrobe.sheets.keys()].slice(0, 30);
    for (const name of names) { await own.request(name); expect(own.has(name)).toBe(true); expect(own.bytes).toBeLessThanOrEqual(budget); }
    expect(own.has(names[0]!)).toBe(false); await own.request(names[0]!); expect(own.has(names[0]!)).toBe(true);
    const read = own.reader(1); for (let index = 0; index < 700; index += 1) read.tinted(names[0]!, `hair:${index}`);
    expect(own.tints).toBe(512);
  });
  it('keeps a sheet that was only asked for again', async () => {
    const own = await localWardrobe(400_000), names = [...wardrobe.sheets.keys()].slice(0, 30); await own.request('base');
    for (const name of names) { await own.request(name); await own.request('base'); }
    expect(own.has('base')).toBe(true);
  });
  it('asks once for a sheet that many figures want, and waits before it asks for a broken one again', async () => {
    const source = await repositoryWardrobe(), picture = vi.fn(source.picture), warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined); let now = 0;
    const own = new WardrobeArt({ ...source, picture }, undefined, () => now); await own.load();
    await Promise.all([own.request('base'), own.request('base')]); expect(picture).toHaveBeenCalledTimes(1);
    picture.mockRejectedValue(new Error('offline')); await own.request('hands'); await own.request('hands'); expect(picture).toHaveBeenCalledTimes(2);
    now = 31_000; await own.request('hands'); expect(picture).toHaveBeenCalledTimes(3); warn.mockRestore();
  });
  it('fetches 2x sheets for the world only while they fit beside what is in use', async () => {
    const source = await repositoryWardrobe(), picture = vi.fn(source.picture); let now = 0;
    await Promise.all(['base', 'hands'].map(sheet => art.request(sheet, 2)));
    const both = ['base', 'hands'].reduce((sum, sheet) => sum + art.reader(2).pixels(sheet).indices.length, 0);
    const own = new WardrobeArt({ ...source, picture }, both + 1000, () => now), heard = vi.fn(); await own.load(); own.onChange(heard);
    expect(own.redrawn(['base', 'hands'])).toBe(false); expect(own.redrawn(['base', 'hands'])).toBe(false); expect(picture).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(own.redrawn(['base', 'hands'])).toBe(true)); expect(heard).not.toHaveBeenCalled();
    // The next character has to wait until the first has been out of sight for some seconds.
    now = 3000; expect(own.redrawn(['hair_mop'])).toBe(false); expect(picture).toHaveBeenCalledTimes(2);
    now = 9000; expect(own.redrawn(['hair_mop'])).toBe(false); await vi.waitFor(() => expect(own.redrawn(['hair_mop'])).toBe(true));
    expect(own.bytes).toBeLessThanOrEqual(own.budget);
  });
  const ready = async (own: WardrobeArt, look: WardrobeLook): Promise<void> => { await Promise.all(lookSheets(look, wardrobe).flatMap(sheet => [own.request(sheet), own.request(sheet, 2)])); };
  it('keeps a fixed number of figures and paints each of them once', async () => {
    const figures = new FigureCache(art, false, 8), painted = vi.fn(); figures.painted = painted; await ready(art, person);
    const first = figures.figure(person, { group: 'walk_down', index: 1 }); expect(figures.figure(person, { group: 'walk_down', index: 1 })).toBe(first); expect(painted).toHaveBeenCalledTimes(1);
    for (let index = 0; index < 40; index += 1) figures.figure(person, { group: 'fish_cast_down', index });
    expect(figures.size).toBe(8); expect(figures.figure(person, { group: 'walk_down', index: 1 })!.image).not.toBe(first!.image);
  });
  it('uses canvases again for WebGL, with a new revision and never an old figure at 2x', async () => {
    const figures = new FigureCache(art, true, 2); await ready(art, person);
    const at = (index: number): { image: HTMLCanvasElement; revision: number } => { const { image, revision } = figures.figure(person, { group: 'walk_right', index })!; return { image, revision }; };
    const show = (image: HTMLCanvasElement): string => { const target = createCanvas(128, 128); drawArt(target.getContext('2d') as unknown as CanvasRenderingContext2D, image, 0, 0, 64, 64, 0, 0, 128, 128); return target.toDataURL(); };
    const one = at(0); show(one.image); await vi.waitFor(() => { const before = show(one.image); expect(before).not.toBe(''); expect(before.length).toBeGreaterThan(1000); });
    const old = show(one.image); at(1); const three = at(2);
    expect(three.image).toBe(one.image); expect(three.revision).toBeGreaterThan(one.revision); expect(show(three.image)).not.toBe(old);
  });
  it('says null, not a broken picture, before the index is here', () => {
    expect(new FigureCache(new WardrobeArt({ index: () => new Promise(() => undefined), picture: () => Promise.reject(new Error('no')) }), false).figure(person, { group: 'idle_down', index: 0 })).toBeNull();
  });
});

it('turns the six old hair kinds into six styles, and gives rows without a skin tone the old skin', () => {
  const stored = { hairKind: 'hair_4_ginger', shirtKind: 'farmer_red', pantsKind: 'farmer_blue', shoesKind: 'black' };
  expect(personLook(stored)).toEqual({ skin: 'light', hair: { style: 'flicked_bob', colour: 'ginger' }, beard: null, shirt: 'farmer_red', pants: 'farmer_blue', shoes: 'black' });
  expect(personLook({ ...stored, skin: 'deep', eyes: 'hazel', beard: 'goatee' })).toMatchObject({ skin: 'deep', eyes: 'hazel', beard: { style: 'goatee', colour: 'ginger' } });
  for (let kind = 1; kind <= 6; kind += 1) expect(wardrobe.hair).toContain(personLook({ ...stored, hairKind: ['hair_1_brown', 'hair_2_black', 'hair_3_blonde', 'hair_4_ginger', 'hair_5_grey', 'hair_6_brown'][kind - 1]! }).hair!.style);
});

it('shows a person in lists by the part that matters, with high hats and staffs in view', () => {
  const figure = (rows: readonly (readonly [number, number])[]) => { const data = new Uint8ClampedArray(64 * 64 * 4); for (const [x, y] of rows) data[(y * 64 + x) * 4 + 3] = 255; return { reach: figureReach(data) }; };
  const plain = figure([[32, 25], [32, 39]]);
  expect(figureCrop(plain, 'whole')).toEqual({ x: 23, y: 23, width: 18, height: 18 });
  expect(figureCrop(plain, 'face')).toEqual({ x: 23, y: 22, width: 18, height: 18 });
  expect(figureCrop(plain, 'clothes')).toEqual({ x: 24, y: 27, width: 16, height: 14 });
  expect(figureCrop(figure([[32, 10], [18, 20], [18, 42]]), 'whole')).toEqual({ x: 18, y: 9, width: 28, height: 35 });
});
