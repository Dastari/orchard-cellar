import { createCanvas, ImageData } from '@napi-rs/canvas';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, runtimePlayerAppearanceCatalog } from '@orchard/sim';
import { drawArt } from '../art-density.js';
import { type ActorMotion, actorPose, bustLook, carriedLook, carryClass, composeFigure, figureAnchors, FigureCache, figureFace, figureLayers, type FigurePose, heldTip, knownWay, LookHold, lookReady, lookSheets, parseWardrobe, personLook, pixelColour, prefetchLook, riderPose, sheetCell,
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
  it('reuses the ordered list of sheets across frames, but checks each new outfit and catalogue', () => {
    const sheets = new Map(wardrobe.sheets);
    const has = vi.spyOn(sheets, 'has');
    const catalogue = { ...wardrobe, sheets };
    const first = lookSheets(person, catalogue);
    expect(first).toEqual(['base', 'start_pants_farmer_blue', 'start_shoes_brown', 'start_shirt_farmer_green', 'hands', 'beard_full', 'hair_long_wavy']);
    has.mockClear();
    expect(lookSheets(structuredClone(person), catalogue)).toEqual(first);
    expect(has).not.toHaveBeenCalled();
    expect(lookSheets({ ...person, task: 'hammer' }, catalogue)).toContain('held_task_hammer');
    expect(lookSheets(armoured, catalogue)).toContain('worn_head_felt_cap');
    const other = new Map(sheets);
    other.delete('hair_long_wavy');
    expect(lookSheets(person, { ...wardrobe, sheets: other })).toEqual(first.slice(0, -1));
  });

  it('rebuilds an evicted sheet list in the same order', () => {
    const catalogue = { ...wardrobe };
    const first = lookSheets(person, catalogue);
    for (let i = 0; i < 128; i++) lookSheets({ ...person, held: { design: `test-${i}` } }, catalogue);
    const again = lookSheets(person, catalogue);
    expect(again).not.toBe(first);
    expect(again).toEqual(first);
  });

  const shielded = { ...armoured, worn: { ...armoured.worn, shield: { piece: 'shield_hearth_rare' } }, held: { design: 'sword_iron' } };
  it('puts the cloak behind and the sword in front of an actor who faces us or looks aside', () => {
    for (const group of ['idle_one_down', 'idle_one_right', 'swing_sword_down']) expect(parts(shielded, group), group)
      .toEqual(['cloak', 'base', 'legs', 'feet', 'hands', 'body', 'gloves', 'cloak front', 'beard', 'hair', 'head', 'shield', 'held']);
    // At rest it hangs at the belt, and the shield is before it.
    for (const group of ['idle_down', 'walk_right', 'jump_down']) expect(parts(shielded, group)!.slice(-3), group).toEqual(['head', 'held', 'shield']);
  });
  it('puts the held thing and the shield on the arm behind an actor who faces away, and the cloak over everything', () => {
    const rest = ['shield', 'base', 'legs', 'feet', 'hands', 'body', 'gloves', 'cloak', 'cloak front', 'beard', 'hair', 'head'];
    expect(parts(shielded, 'idle_one_up')).toEqual(['held', ...rest]); expect(parts(shielded, 'walk_up')).toEqual([...rest, 'held']);
  });
  it('moves the shield to the back when both hands work', () => {
    const digging = { ...shielded, held: { design: 'pick_mattock' } };
    expect(parts(digging, 'swing_pickaxe_up')!.at(-1)).toBe('shield');
    expect(parts(digging, 'swing_pickaxe_down')!.slice(-2)).toEqual(['shield', 'held']);
  });
  it('carries a long thing on the back with a strap: under the cloak from the front, over everything from the side and behind', () => {
    const farmer = { ...shielded, held: { design: 'hoe_plate' } };
    expect(parts(farmer, 'idle_down')!.slice(0, 2)).toEqual(['held', 'cloak']); expect(parts(farmer, 'idle_down')).toContain('strap');
    for (const group of ['idle_right', 'walk_up', 'idle_reach_right', 'sitting_up']) expect(parts(farmer, group)!.at(-1), group).toBe('held');
    expect(parts(farmer, 'walk_up')).not.toContain('strap'); expect(parts(farmer, 'idle_two_down')).not.toContain('strap');
    expect(sheetOf({ ...farmer, held: { design: 'bow_iron' } }, 'idle_down', 'strap')).toBe('strap_bow');
    // The long thing wins over the shield, and the shield over the quiver.
    const all = { ...farmer, quiver: { piece: 'quiver_hunter' } }; expect(parts(all, 'mount', 4)!.slice(-2)).toEqual(['shield', 'held']); expect(parts(all, 'idle_up')!.slice(-2)).toEqual(['quiver', 'held']);
  });
  it('hangs a quiver on the back, below everything from the front and above everything from behind', () => {
    const archer = { ...armoured, quiver: { piece: 'quiver_hunter' }, held: { design: 'bow_iron' } };
    expect(parts(archer, 'idle_bow_down')!.slice(0, 2)).toEqual(['quiver', 'cloak']);
    expect(parts(archer, 'idle_bow_down')).toContain('quiver front');
    expect(parts(archer, 'idle_bow_up')!.slice(-1)).toEqual(['quiver']);
    expect(parts(archer, 'idle_bow_right')!.slice(-2)).toEqual(['quiver', 'held']);
    // One back: the shield hides the quiver while both hands work, and is on the arm otherwise.
    const both = { ...archer, worn: { ...archer.worn, shield: { piece: 'shield_hearth_rare' } } };
    expect(parts(both, 'idle_bow_up')!.filter(part => part === 'shield' || part === 'quiver')).toEqual(['shield']);
    expect(parts(both, 'idle_right')!.filter(part => part === 'shield' || part === 'quiver')).toEqual(['shield', 'quiver']);
  });
  it('puts a villager together from their own head and clothes, waits for all of them, and shows no player in their place', () => {
    const smith: WardrobeLook = { skin: 'light', eyes: 'dark', hair: null, shirt: 'farmer_blue', pants: 'farmer_black', shoes: 'brown', worn: worn({ head: 'head_willow_smith', body: 'body_villager_blue' }), task: 'hammer' };
    expect(parts(smith, 'idle_down')).toEqual(['base', 'pants', 'shoes', 'hands', 'body', 'head']);
    expect(parts(smith, 'work_down')).toEqual(['base', 'pants', 'shoes', 'hands', 'body', 'head', 'held']); expect(parts(smith, 'work_up')![0]).toBe('held');
    expect([sheetOf(smith, 'work_down', 'base'), sheetOf(smith, 'work_down', 'hands'), sheetOf(smith, 'work_down', 'held')]).toEqual(['base_task', 'hands_task', 'held_task_hammer']);
    for (const sheet of ['worn_head_willow_smith', 'worn_body_villager_blue', 'held_task_hammer']) expect(parts(smith, 'work_down', 0, name => name !== sheet), sheet).toBeUndefined();
    expect(parts({ ...smith, shoes: 'none' }, 'lying_right')).not.toContain('shoes');
    expect(lookSheets(smith, wardrobe)).toEqual(expect.arrayContaining(['base', 'base_task', 'hands_task', 'held_task_hammer', 'worn_head_willow_smith']));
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
    expect(parts({ ...person, held: { design: 'axe_felling' } }, 'idle_bow_down')).not.toContain('held');
    expect(parts({ ...person, held: { thing: 'a_thing_nobody_drew' } }, 'idle_small_down')).not.toContain('held');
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
    const layers = figureLayers(look, 'idle_light_right', 0, wardrobe, sheet => own.has(sheet))!, seen = new Set(composeFigure(layers, 'idle_light_right', 0, 1, own.reader(1)));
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
    const poses = [...wardrobe.sheets.get('base')!.groups.keys()], tasks = [...wardrobe.sheets.get('hands_task')!.groups.keys()]; expect(tasks).toHaveLength(9);
    for (const [id, piece] of Object.entries(wardrobe.pieces)) for (const pose of piece.people ? poses.filter(group => /^(idle|walk|sitting|lying)_(down|right|up)$/.test(group)).concat(tasks) : poses) {
      if (piece.slot === 'shield' && pose.startsWith('lying')) continue;
      expect(sheetCell(wardrobe.sheets.get(piece.sheet)!, pose, 0), `${id} ${pose}`).toBeDefined();
    }
  });
});

describe('poses', () => {
  const FACES = ['down', 'right', 'up'] as const, holding = (design: string): WardrobeLook => ({ ...person, held: { design } });
  const pose = (look: WardrobeLook, motion: Partial<ActorMotion> = {}): FigurePose => actorPose(look, { facing: 'right', moving: false, frame: 0, ...motion }, wardrobe);
  it('gives every design a place at rest and a hold, with a drawing for each pose', () => {
    for (const [id, design] of Object.entries(wardrobe.held)) {
      const look = holding(id), carry = carryClass(look, wardrobe)!; expect(carry, id).toBeDefined();
      const drawn = (motion: Partial<ActorMotion>): void => { const { group, index } = pose(look, motion); expect(sheetCell(wardrobe.sheets.get(design.sheet)!, group, index), `${id} ${group}:${index}`).toBeDefined(); };
      for (const facing of ['down', 'right', 'up', 'left', 'upRight', 'downLeft'] as const) for (const hold of ['rest', 'reach', 'ready'] as const) for (const moving of [false, true]) {
        drawn({ facing, hold, moving, frame: 4 }); drawn({ facing, hold, moving, frame: 4, low: true }); drawn({ facing, hold, action: { kind: 'jump', frame: 3 } });
        if (carry.ready === 'bow') for (const frame of [0, 1, 2, 3, 4, 5]) for (const drawing of [false, true]) drawn({ facing, hold, moving, action: { kind: 'ranged_weapon', frame, drawing } });
      }
      for (const face of FACES) expect(figureLayers(look, `sitting_${face}`, 0, wardrobe, all)!.some(layer => layer.part === 'held'), id).toBe(true);
    }
  });
  it('leaves both arms down while a thing is not used, and moves as everybody does', () => {
    for (const design of ['hoe_plate', 'sword_iron', 'bow_wooden', 'wand_twig']) {
      expect(pose(holding(design), { facing: 'left', moving: true, frame: 7 })).toEqual({ group: 'walk_right', index: 1 });
      expect(pose(holding(design), { action: { kind: 'jump', frame: 2 } })).toEqual({ group: 'jump_right', index: 2 });
    }
    expect(pose(holding('hoe_plate'), { hold: 'reach' }).group).toBe('idle_reach_right'); expect(pose(holding('sword_iron'), { hold: 'reach' }).group).toBe('idle_right');
    expect(pose(holding('hoe_plate'), { hold: 'ready', moving: true, frame: 8 })).toEqual({ group: 'idle_two_right', index: 0, stride: { group: 'walk_right', index: 2, bob: 0 } });
  });
  it('keeps lights, small and big things in the hands at all times', () => {
    expect(pose(holding('torch_rag'), { facing: 'up', moving: true, frame: 7, flame: 9 })).toEqual({ group: 'idle_light_up', index: 3, stride: { group: 'walk_up', index: 1, bob: -1 } });
    const known = { ...wardrobe, things: { seeds: 'small', barrel: 'big' } } as Wardrobe, at = (thing: string) => actorPose({ ...person, held: { thing } }, { facing: 'down', moving: false, frame: 3 }, known).group;
    expect([at('seeds'), at('barrel'), at('unheard_of')]).toEqual(['idle_small_down', 'idle_carry_down', 'idle_down']);
    const both = { ...person, held: { thing: 'barrel' }, worn: worn({ shield: 'shield_hearth_rare' }) };
    expect(figureLayers(both, 'idle_carry_up', 0, known, all)!.map(layer => layer.part)).toMatchObject({ 0: 'held' }); expect(figureLayers(both, 'idle_carry_up', 0, known, all)!.at(-1)!.part).toBe('shield');
  });
  it('holds nothing out behind the body when it is seen from the side', () => {
    const groups = Object.entries(wardrobe.hands).filter(([group]) => group.endsWith('_right') && !group.includes('reach')); expect(groups.length).toBeGreaterThan(7);
    for (const [group, frames] of groups) for (const [x] of frames) expect(x, group).toBeGreaterThan(32);
  });
  it('takes a tool off the back, strikes, and holds it ready', () => {
    const at = (hold: ActorMotion['hold'], frame: number) => pose(holding('hoe_plate'), { hold: hold!, action: { kind: 'swing_hoe', frame } });
    expect([at('reach', 0), at('ready', 1), at('ready', 3), at('ready', 4)].map(({ group, index }) => [group, index])).toEqual([['idle_reach_right', 0], ['swing_hoe_right', 1], ['swing_hoe_right', 3], ['idle_two_right', 0]]);
    expect(pose(holding('sword_iron'), { hold: 'reach', action: { kind: 'swing_sword', frame: 0 } }).group).toBe('swing_sword_right');
  });
  it('aims a bow in eight directions, draws it, looses and lowers it', () => {
    const at = (motion: Partial<ActorMotion>): FigurePose => pose(holding('bow_wooden'), { hold: 'ready', ...motion });
    expect((['up', 'upRight', 'right', 'downRight', 'down', 'downLeft', 'left', 'upLeft'] as const).map(facing => at({ facing }).group))
      .toEqual(['idle_bow_up', 'idle_bow_high_right', 'idle_bow_right', 'idle_bow_low_right', 'idle_bow_down', 'idle_bow_low_right', 'idle_bow_right', 'idle_bow_high_right']);
    const step = (frame: number, drawing: boolean, design = 'bow_wooden'): FigurePose => pose(holding(design), { hold: 'ready', action: { kind: 'ranged_weapon', frame, drawing } });
    expect([0, 1, 2, 9].map(frame => step(frame, true).index)).toEqual([1, 2, 3, 3]); expect([4, 5].map(frame => step(frame, false).index)).toEqual([4, 5]);
    // A sling has no string: it is gathered and thrown.
    expect([step(1, true, 'sling'), step(4, false, 'sling')].map(({ group, index }) => [group, index])).toEqual([['idle_cast_right', 0], ['idle_cast_right', 1]]);
  });
  it('gathers a staff, thrusts it, and lifts it on standing legs, with the spell at its head', async () => {
    const look = holding('staff_root'); await Promise.all(lookSheets(look, wardrobe).map(sheet => art.request(sheet)));
    const at = (gesture: 'thrust' | 'call', released: boolean, moving = false) => pose(look, { moving, frame: 2, cast: { gesture, released } });
    expect([at('thrust', false), at('thrust', true), at('call', false)].map(({ group, index }) => [group, index])).toEqual([['idle_cast_right', 0], ['idle_cast_right', 1], ['idle_cast_right', 2]]);
    expect(at('call', true, true).stride).toEqual({ group: 'walk_right', index: 2, bob: 0 });
    const tips = [at('thrust', false), at('thrust', true), at('call', false)].map(shown => {
      const layers = figureLayers(look, shown.group, shown.index, wardrobe, sheet => art.has(sheet))!; expect(layers.some(layer => layer.part === 'held')).toBe(true);
      return figureAnchors(shown, false, wardrobe.hands, heldTip(layers, shown.group, shown.index, art.reader(1))).tip!; });
    // It points further ahead when the spell goes, and high up for a call.
    expect(tips[1]!.x).toBeGreaterThan(tips[0]!.x + 2); expect(tips[2]!.y).toBeLessThan(tips[1]!.y); for (const tip of tips) { expect(tip.y).toBeLessThan(30); expect(tip.x).toBeGreaterThan(32); }
  });
  it('sets the arms on walking, jumping and riding legs, with the head where these have it', async () => {
    const look = holding('bow_wooden'); await Promise.all(lookSheets(look, wardrobe).map(sheet => art.request(sheet)));
    const body = (shown: FigurePose): Uint32Array => composeFigure(figureLayers(look, shown.group, shown.index, wardrobe, sheet => art.has(sheet))!.filter(({ part }) => part !== 'held' && part !== 'strap'), shown.group, shown.index, 1, art.reader(1), shown);
    const top = (image: Uint32Array): number => Math.floor(image.findIndex(colour => colour !== 0) / 64), feet = (image: Uint32Array): string => image.slice(44 * 64, 47 * 64).join();
    for (const frame of [0, 1, 2, 3, 4, 5]) {
      const walk = body(pose(look, { hold: 'ready', moving: true, frame })), plain = body({ group: 'walk_right', index: frame }); expect(top(walk)).toBe(top(plain)); expect(feet(walk)).toBe(feet(plain));
      expect(top(body(pose(look, { hold: 'ready', action: { kind: 'jump', frame } })))).toBe(top(body({ group: 'jump_right', index: frame })));
    }
    for (const [facing, index] of [['down', 0], ['right', 2], ['up', 4], ['right', 14]] as const) {
      expect(riderPose(look, { facing, hold: 'rest' }, index, wardrobe)).toEqual({ group: 'mount', index });
      expect(riderPose(holding('hoe_plate'), { facing, hold: 'ready' }, index, wardrobe)).toEqual({ group: 'mount', index });
      const shooting = riderPose(look, { facing, action: { kind: 'ranged_weapon', frame: 2, drawing: true } }, index, wardrobe); expect(shooting).toMatchObject({ group: `idle_bow_${facing}`, index: 3, stride: { group: 'mount', index } });
      expect(top(body(riderPose(look, { facing, hold: 'ready' }, index, wardrobe)))).toBe(top(body({ group: 'mount', index })));
    }
  });
  it('climbs with both hands, whatever is held, and shows no far side of a hill', () => {
    const climb = (design: string, facing: ActorMotion['facing']) => pose(holding(design), { facing, moving: true, frame: 8, hold: 'ready', climbing: true });
    expect((['up', 'left', 'upRight'] as const).map(facing => climb('torch_rag', facing))).toEqual(['climb_up', 'climb_right', 'climb_right'].map(group => ({ group, index: 2 })));
    expect(climb('hoe_plate', 'down').group).toBe('idle_two_down');
    const worn_ = (design: string) => figureLayers({ ...holding(design), worn: worn({ shield: 'shield_hearth_rare' }) }, 'climb_up', 0, wardrobe, all)!.map(layer => layer.part);
    // The shield goes on the back, a lantern to the belt, a tool stays where it was, and a torch is put away.
    expect(worn_('hoe_plate').slice(-2)).toEqual(['shield', 'held']); expect(worn_('lantern_barn').slice(-2)).toEqual(['shield', 'held']); expect(worn_('torch_rag')).not.toContain('held');
  });
  it('walks and stands low, with the arms on low legs, and works upright', async () => {
    const low = (design: string, motion: Partial<ActorMotion> = {}) => pose(holding(design), { low: true, ...motion });
    expect(low('sword_iron', { moving: true, frame: 7 })).toEqual({ group: 'sneak_right', index: 1 }); expect(low('sword_iron')).toEqual({ group: 'crouch_right', index: 0 });
    expect(low('hoe_plate', { hold: 'ready', action: { kind: 'swing_hoe', frame: 2 } })).toEqual({ group: 'swing_hoe_right', index: 2 });
    expect(low('hoe_plate', { action: { kind: 'jump', frame: 2 } })).toEqual({ group: 'jump_right', index: 2 });
    expect(riderPose(holding('bow_wooden'), { facing: 'right', hold: 'ready', low: true, climbing: true } as ActorMotion, 2, wardrobe)).toMatchObject({ group: 'idle_bow_right', stride: { group: 'mount' } });
    expect(figureLayers({ ...holding('hoe_plate'), worn: worn({ shield: 'shield_hearth_rare' }) }, 'sneak_up', 0, wardrobe, all)![0]!.part).toBe('shield');
    const look = holding('lantern_barn'); await Promise.all(lookSheets(look, wardrobe).map(sheet => art.request(sheet)));
    const top = (shown: FigurePose): number => Math.floor(composeFigure(figureLayers(look, shown.group, shown.index, wardrobe, sheet => art.has(sheet))!.filter(({ part }) => part !== 'held'), shown.group, shown.index, 1, art.reader(1), shown).findIndex(colour => colour !== 0) / 64);
    for (const facing of FACES) for (const moving of [false, true]) for (const frame of [0, 1, 2, 3, 4, 5]) {
      const lit = low('lantern_barn', { facing, moving, frame }), { stride } = lit; expect(lit.group).toBe(`low_light_${facing}`);
      expect(top(lit), `${stride!.group}:${frame}`).toBe(top({ group: stride!.group, index: frame })); expect(top(lit)).toBeGreaterThan(top({ group: `idle_${facing}`, index: 0 }));
    }
  });
  it('thrusts out of the low walk: back, one step in, held, and low again, without the arc of an open swing', () => {
    const blow = (design: string, facing: (typeof FACES)[number], low = true) => [0, 1, 2, 3, 9].map(frame => pose(holding(design), { facing, low, hold: 'ready', action: { kind: 'swing_sword', frame } }));
    for (const facing of FACES) for (const design of ['sword_iron', 'stiletto']) {
      const steps = blow(design, facing);
      expect(steps.map(({ group }) => group)).toEqual(steps.map(() => `low_one_${facing}`));
      expect(steps.map(({ stride }) => stride!.group)).toEqual(['crouch', 'sneak', 'sneak', 'crouch', 'crouch'].map(legs => `${legs}_${facing}`));
      // Every frame has a picture of the thing: a dagger has none for the open swing.
      for (const { group, index } of steps) expect(sheetCell(wardrobe.sheets.get(wardrobe.held[design]!.sheet)!, group, index), `${design} ${group}`).toBeDefined();
    }
    const right = blow('sword_iron', 'right').map(({ stride }) => stride!.shift!); expect(right[1]! - right[0]!).toBeGreaterThan(5); expect(right[3]).toBeLessThan(right[2]!);
    expect(blow('sword_iron', 'right', false)[1]).toEqual({ group: 'swing_sword_right', index: 1 });
  });
  it('lets nothing drag on the ground, standing or low', async () => {
    // A lantern hangs from the hand, one row lower than the soles, upright as well as low.
    const sole = 40, designs = ['hoe_plate', 'sword_iron', 'bow_long', 'staff_root', 'lantern_barn'];
    for (const design of designs) {
      const look = holding(design); await Promise.all(lookSheets(look, wardrobe).map(sheet => art.request(sheet)));
      for (const facing of FACES) for (const low of [false, true]) for (const moving of [false, true]) {
        const shown = pose(look, { facing, low, moving }), thing = figureLayers(look, shown.group, shown.index, wardrobe, sheet => art.has(sheet))!.filter(({ part }) => part === 'held');
        const image = composeFigure(thing, shown.group, shown.index, 1, art.reader(1), shown); expect(thing).toHaveLength(1);
        expect(image.findLastIndex(colour => colour !== 0) / 64, `${design} ${shown.group}`).toBeLessThan(sole + (design === 'lantern_barn' ? 2 : 1));
      }
    }
  });
  it('keeps hands and things off the ground in the low walk, whatever is in use, in every direction and frame', async () => {
    await art.request('hands'); const casts = [null, { gesture: 'call', released: false }, { gesture: 'thrust', released: false }, { gesture: 'thrust', released: true }] as const, lowest = (sheet: string, part: 'held' | 'hands', shown: FigurePose): number => Math.floor(composeFigure([{ part, sheet, tint: '' }], shown.group, shown.index, 1, art.reader(1), shown).findLastIndex(colour => colour !== 0) / 64);
    // The hands are the same for every design, so each pose of them is measured once.
    const hands = new Set<string>();
    for (const [design, { sheet, carry }] of Object.entries(wardrobe.held)) {
      const look = holding(design), hangs = wardrobe.carries[carry]!.rest === 'hand', bow = wardrobe.carries[carry]!.ready === 'bow', seen = new Set<string>(); await art.request(sheet);
      const actions = bow ? [null, ...[0, 1, 2].map(frame => ({ kind: 'ranged_weapon', frame, drawing: true })), ...[4, 5].map(frame => ({ kind: 'ranged_weapon', frame }))] : [null];
      for (const facing of bow ? [...FACES, 'upRight', 'downRight'] as const : FACES) for (const hold of ['reach', 'ready'] as const) for (const moving of [false, true]) for (const frame of [0, 1, 2]) for (const action of hold === 'ready' ? actions : [null]) for (const cast of hold === 'ready' && !action ? casts : [null]) {
        const shown = pose(look, { facing, moving, frame, action, hold, low: true, cast }), id = `${design} ${shown.group}:${shown.index} ${shown.stride?.bob}`; if (seen.has(id)) continue; seen.add(id);
        const thing = lowest(sheet, 'held', shown); if (!cast) expect(thing, id).toBeGreaterThan(0); expect(thing, id).toBeLessThanOrEqual(hangs ? 41 : 40); const arms = id.slice(design.length); if (!hands.has(arms)) { hands.add(arms); expect(lowest('hands', 'hands', shown), id).toBeLessThanOrEqual(40); }
      }
    }
  });
  it('cuts a boatman at the waist', async () => {
    await Promise.all(lookSheets(person, wardrobe).map(sheet => art.request(sheet)));
    const seated = figureLayers({ ...person, hair: null, beard: null }, 'mount', 0, wardrobe, sheet => art.has(sheet))!, cut = composeFigure(seated, 'mount', 0, 1, art.reader(1), { waist: 18 });
    // A boatman's hands reach one row lower at 2x than at 1x.
    await Promise.all(seated.map(layer => art.request(layer.sheet, 2)));
    expect(composeFigure(seated, 'mount', 0, 2, art.reader(2), { waist: 18 }).slice(52 * 128).every(colour => colour === 0)).toBe(true);
    expect(cut.slice(26 * 64).every(colour => colour === 0)).toBe(true); expect(cut.some(colour => colour !== 0)).toBe(true);
  });
  it('makes a look of whatever is selected', () => {
    expect(carriedLook('empty')).toBeUndefined(); expect(carriedLook('sword', false)).toEqual({ design: 'sword_iron', lit: false });
    expect(carriedLook('turnip')).toEqual({ thing: 'turnip' }); expect(carriedLook('turnip')).toBe(carriedLook('turnip'));
  });
});

describe('bounded caches', () => {
  it('forgets the oldest sheets and palettes, and fetches them again when they are needed', async () => {
    // Room for the largest sheet, but not for thirty.
    const budget = 600_000, own = await localWardrobe(budget), names = [...wardrobe.sheets.keys()].slice(0, 30);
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

describe('LookHold (BUG-226)', () => {
  it('keeps the previous complete look while new sheets load, then switches cleanly to the latest choice', async () => {
    const source = await repositoryWardrobe();
    const index = (await source.index()) as { files: Record<string, [string, string]> };
    const gates = new Map<string, () => void>();
    const own = new WardrobeArt({
      index: () => Promise.resolve(index),
      picture: async file => {
        const sheet = Object.entries(index.files).find(([, pair]) => pair[0] === file)?.[0];
        if (sheet === 'hair_bun' || sheet === 'hair_undercut' || sheet === 'start_shirt_farmer_red') {
          await new Promise<void>(resolve => { gates.set(sheet, resolve); });
        }
        return source.picture(file);
      },
    });
    await own.load();
    const hold = new LookHold(own);
    const first: WardrobeLook = { ...person, hair: { style: 'bob', colour: 'blonde' }, beard: null };
    const mid: WardrobeLook = { ...first, hair: { style: 'bun', colour: 'blonde' } };
    const finalLook: WardrobeLook = { ...first, hair: { style: 'undercut', colour: 'blonde' }, shirt: 'farmer_red' };

    await Promise.all(lookSheets(first, own.wardrobe!).map(sheet => own.request(sheet, 1)));
    expect(lookReady(first, own)).toBe(true);
    expect(hold.resolve('doll:me', first)).toEqual(first);

    // Quick clicks: bob -> bun -> undercut + red shirt while sheets are still in flight.
    expect(hold.resolve('doll:me', mid)).toEqual(first);
    expect(hold.resolve('doll:me', finalLook)).toEqual(first);

    // Intermediate hair arrives first: must NOT flash mid while finalLook is still loading.
    gates.get('hair_bun')!();
    await own.request('hair_bun', 1);
    expect(hold.resolve('doll:me', finalLook)).toEqual(first);

    // One of two needed sheets for finalLook arrives: still incomplete, so first stays.
    gates.get('hair_undercut')!();
    await own.request('hair_undercut', 1);
    expect(hold.resolve('doll:me', finalLook)).toEqual(first);

    // Last missing sheet arrives: switches at once to finalLook.
    gates.get('start_shirt_farmer_red')!();
    await own.request('start_shirt_farmer_red', 1);
    expect(hold.resolve('doll:me', finalLook)).toEqual(finalLook);
  });

  it('prefetches adjacent look sheets when budget allows and skips when near the budget', async () => {
    const source = await repositoryWardrobe(), picture = vi.fn(source.picture);
    const own = new WardrobeArt({ ...source, picture });
    await own.load();
    const next: WardrobeLook = { ...person, hair: { style: 'quiff', colour: 'brown' }, beard: null };
    prefetchLook(next, own);
    await vi.waitFor(() => expect(own.has('hair_quiff')).toBe(true));

    const tight = new WardrobeArt({ ...source, picture: vi.fn(source.picture) }, 1);
    await tight.load();
    await tight.request('base', 1);
    const before = tight.bytes;
    prefetchLook(next, tight);
    expect(tight.bytes).toBe(before);
  });

  it('strips held, quiver and shield from bustLook for portraits', () => {
    const busy: WardrobeLook = { ...armoured, quiver: { piece: 'quiver_hunter' }, held: { design: 'sword_iron' }, worn: { ...armoured.worn, shield: { piece: 'shield_hearth_rare' } } };
    const bust = bustLook(busy);
    expect(bust.held).toBeUndefined();
    expect(bust.quiver).toBeUndefined();
    expect(bust.worn?.shield).toBeUndefined();
    expect(bust.worn?.head).toEqual(armoured.worn?.head);
  });
});
