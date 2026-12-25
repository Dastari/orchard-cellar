import { readdirSync } from 'node:fs';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { SPELL_EFFECTS } from '@orchard/engine/spell-effect-catalogue';
import type { SpellEffect, SpellView } from '@orchard/engine/spell-effects';
import { bootstrapContentRegistry, FIXED_UNITS_PER_PIXEL as U, spellBook } from '@orchard/sim';
import { WALL_TILES, WIDE_RAIN, writeStrikes } from '@orchard/sim/pixel-magic';
import type { MagicCast, SpellState } from '@orchard/world-bindings/types';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { PassedCasts } from './net/passed-casts.js';
import { MAX_STAGED_SPELLS, spellJumpImpactDelayMs, SpellStage, type MagicAnchor, type SpellSceneInput } from './spell-stage.js';

beforeAll(() => { vi.stubGlobal('ImageData', ImageData); vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) }); });
afterAll(() => vi.unstubAllGlobals());

const owner = (name: string) => ({ toHexString: () => name });
const cast = { id: 1n, owner: owner('caster'), spaceId: 1, x: 24 * U, y: 48 * U, aimX: 104 * U, aimY: 48 * U, spell: 'fire', focus: 'ash_staff',
  start: 10n, release: 16n, impact: 23n, expires: 55n, cells: 0, power: 0, target: 0n } as MagicCast;
const charge = { ...cast, release: 0n, impact: 0n, expires: 0n } as MagicCast;
const standing: MagicAnchor = { x: 24, y: 48, hand: { x: 31, y: 40 }, tip: { x: 36, y: 22 }, holding: true };
const input = (rows: MagicCast[], tick: number, more: Partial<SpellSceneInput> = {}): SpellSceneInput => ({ rows, book: spellBook(bootstrapContentRegistry()), space: 1, tick, anchors: new Map([['caster', standing]]), project: () => 0, own: 'caster', centreX: 72, centreY: 40, calm: false, ...more });
const show = (rows: MagicCast[], tick: number, more?: Partial<SpellSceneInput>, stage = new SpellStage()): SpellView[] => { stage.update(input(rows, tick, more)); return [...stage.views()]; };
/** Everything the stage puts into the world, in the painter's order, without light. */
function picture(stage: SpellStage, between: (context: CanvasRenderingContext2D) => void = () => undefined): Buffer {
  const canvas = createCanvas(144, 80), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D, items: WorldDepthItem[] = [];
  stage.enqueue(items, context, 0, 0, 1, 9999); between(context); for (const item of items) item.draw(); return canvas.data();
}

it('gathers at the tip of the named caster and detaches at the release', () => {
  expect(show([charge], 14)[0]!.places.tip).toEqual({ x: 36, y: 22 });
  const stage = new SpellStage(); show([charge], 15, undefined, stage);
  const flying = show([cast], 19, undefined, stage)[0]!, from = { ...flying.places.origin };
  expect(from).toEqual({ x: 36, y: 22 }); expect(flying.places.head.x).toBeGreaterThan(36); expect(flying.places.head.x).toBeLessThan(104);
  // The caster walks on, or leaves the picture: the bolt does not care.
  const head = { ...flying.places.head };
  show([cast], 19, { anchors: new Map([['caster', { x: 90, y: 70, tip: { x: 99, y: 44 } }]]) }, stage); expect(flying.places.origin).toEqual(from); expect(flying.places.head).toEqual(head);
  show([cast], 19, { anchors: new Map() }, stage); expect(flying.places.head).toEqual(head);
});
it('leaves the staff where its tip is in the throw, not where it was raised', () => {
  const stage = new SpellStage(), thrust: MagicAnchor = { x: 24, y: 48, hand: { x: 33, y: 40 }, tip: { x: 44, y: 30 }, holding: true }, thrown = { anchors: new Map([['caster', thrust]]) };
  show([charge], 15, {}, stage); picture(stage);
  const [view] = show([cast], 16, {}, stage); stage.update(input([cast], 16, thrown)); picture(stage);
  expect(view!.places.origin).toEqual({ x: 44, y: 30 });
  // Once is enough: afterwards the staff goes back and the flight keeps its beginning.
  show([cast], 17, {}, stage); picture(stage); expect(view!.places.origin).toEqual({ x: 44, y: 30 });
});
it('knows where a flight began for someone who comes in the middle of it', () => {
  const [view] = show([cast], 19); expect(view!.places.origin).toEqual({ x: 36, y: 22 }); expect(view!.places.head.x).toBeGreaterThan(36);
  const [alone] = show([cast], 19, { anchors: new Map() }); expect(alone!.places.origin.x).toBeGreaterThan(24); expect(alone!.places.origin.x).toBeLessThan(40);
});
it('goes on to the creatures that the cast names after its target, also to one that just fell', () => {
  const stage = new SpellStage(), where = new Map([[7n, { x: 80, y: 30 }], [8n, { x: 60, y: 20 }]]);
  const target = (id: bigint, fallen?: boolean) => id === 8n && !fallen ? undefined : where.get(id);
  const spark = { ...cast, spell: 'spark', target: 5n, subject: '5,7,8', impact: 17n, cells: 3 } as MagicCast;
  const [view] = show([spark], 18, { target, project: () => 4 }, stage);
  expect([...view!.cells.slice(0, view!.cellCount * 2)]).toEqual([80, 26, 60, 16]); expect(picture(stage).some(Boolean)).toBe(true);
  show([{ ...spark, impact: 0n, release: 0n, expires: 0n, subject: '' }], 15, { target }, new SpellStage());
});
it('starts at the feet when the definition says so', () => {
  const step: SpellEffect = { ...SPELL_EFFECTS.get('fire')!, id: 'fire', start: 'caster' }, stage = new SpellStage(new Map([['fire', step]]));
  const [view] = show([charge], 14, {}, stage); picture(stage); expect(view!.places.origin).toEqual({ x: 24, y: 40 });
  show([cast], 19, {}, stage); expect(view!.places.origin).toEqual({ x: 24, y: 40 });
});
it('keeps a state on its bearer until the row goes, and shows none for a kind it does not know', () => {
  const stage = new SpellStage(), state = { id: 'npc:5|wet', spaceId: 1, subject: 'npc:5', kind: 'wet', amount: 0, since: 10n, until: 200n, owner: owner('caster') } as SpellState;
  const at = (x: number) => ({ target: () => ({ x, y: 50 }), project: () => 6 });
  const [view] = show([], 40, { states: [state], ...at(50) }, stage); expect(view!.places.caster).toEqual({ x: 50, y: 44 }); expect(picture(stage).some(Boolean)).toBe(true);
  show([], 41, { states: [state], ...at(70) }, stage); expect(view!.places.caster.x).toBe(70);
  const player = { ...state, id: 'player:caster|mending', subject: 'player:caster', kind: 'mending' };
  expect(show([], 42, { states: [state, player, { ...state, id: 'object:1|fed', kind: 'fed', subject: 'object:1' }], ...at(70) }, stage).map(({ effect }) => effect.id)).toEqual(['wet', 'mending']);
  // A bearer who is out of the picture has none; a row that goes fades out.
  expect(show([], 43, { states: [player], anchors: new Map(), ...at(70) }, stage).map(({ effect }) => effect.id)).toEqual(['wet']);
  expect(show([], 44, { ...at(70) }, stage).map(({ ended }) => ended)).toEqual([43, 44]); show([], 90, at(70), stage); expect(show([], 91, at(70), stage)).toEqual([]);
});
it('follows a caster who walks while gathering, by the offset of the tip in the last picture', () => {
  const stage = new SpellStage(); show([charge], 12, undefined, stage);
  // At this moment the new figure is not drawn yet: only its feet are known.
  expect(show([charge], 13, { anchors: new Map([['caster', { x: 28, y: 50 }]]) }, stage)[0]!.places.tip).toEqual({ x: 40, y: 24 });
});
it('stands in for an absent figure from the row alone, without borrowing anyone’s pose', () => {
  const [view] = show([charge], 13, { anchors: new Map([['viewer', standing]]), project: () => 6 });
  expect(view!.places.tip.x).toBeGreaterThan(24); expect(view!.places.tip.y).toBeLessThan(48 - 6 - 10);
  expect(show([{ ...cast, spell: 'wisp', impact: 16n }], 30, { anchors: new Map() })).toEqual([]);
});
it('gives a remote viewer and a reconnect the same pixels', () => {
  const at = (stage: SpellStage): Buffer => { show([cast], 25, undefined, stage); return picture(stage); };
  const first = at(new SpellStage()); expect(first.some(Boolean)).toBe(true); expect(first.equals(at(new SpellStage()))).toBe(true);
});
it('lets a hit burn out after its row has gone, then forgets it', () => {
  const stage = new SpellStage(); show([cast], 54, undefined, stage); expect(show([], 60, undefined, stage)).toHaveLength(1);
  expect(show([], 23 + 151, undefined, stage)).toHaveLength(0); show([], 176, undefined, stage); expect(show([], 177, undefined, stage)).toHaveLength(0);
  // Long over when we arrive: nothing to show.
  expect(show([cast], 55)).toHaveLength(0); expect(show([{ ...cast, spaceId: 2 }], 25)).toHaveLength(0); expect(show([{ ...cast, spell: 'unknown' }], 25)).toHaveLength(0);
});
it('chokes when the charge is broken off', () => {
  const stage = new SpellStage(); show([charge], 13, undefined, stage); const [view] = show([], 14, undefined, stage);
  expect(view!.cancelled).toBe(14); expect(view!.release).toBe(-1); expect(picture(stage).some(Boolean)).toBe(true);
  expect(show([], 40, undefined, stage)).toHaveLength(0);
});
it('shows a burst whose release came and went between two pictures', () => {
  const lights = (stage: SpellStage) => { const list: unknown[] = []; stage.pushLights(list as never); return list.length; }, passed = new PassedCasts();
  const burst = { ...cast, spell: 'spark', subject: '', impact: 17n, expires: 19n } as MagicCast, stage = new SpellStage(); show([{ ...burst, release: 0n, impact: 0n, expires: 0n }], 15, undefined, stage);
  passed.gone(burst); const [view] = show([], 20, { passed: passed.take() }, stage);
  expect(view!.cancelled).toBe(-1); expect(view!.impact).toBe(17); expect(lights(stage)).toBeGreaterThan(0); expect(picture(stage).some(Boolean)).toBe(true);
  // It is told once, burns out by itself, and a charge that was broken off stays broken off.
  expect(passed.take()).toHaveLength(0); expect(show([], 17 + 400, { passed: passed.take() }, stage)).toHaveLength(0);
  passed.gone(charge); expect(passed.take()).toHaveLength(0);
  for (let id = 0; id < 500; id += 1) passed.gone(cast); expect(passed.take().length).toBeLessThanOrEqual(32);
});
it('forgets everything when the space changes', () => {
  const stage = new SpellStage(); show([cast], 25, undefined, stage); expect(show([], 26, { space: 2 }, stage)).toHaveLength(0);
});
it('shows a bounded number of casts', () => {
  const stage = new SpellStage(), rows = Array.from({ length: 100 }, (_, id) => ({ ...cast, id: BigInt(id) })); expect(show(rows, 25, undefined, stage)).toHaveLength(MAX_STAGED_SPELLS);
  expect(show(rows, 26, undefined, stage)).toHaveLength(MAX_STAGED_SPELLS);
});
it('replays only the confirmed cells of rain, wide or not', () => {
  const cells = (row: MagicCast): number[][] => { const [view] = show([row], 25); return Array.from({ length: view!.cellCount }, (_, i) => [view!.cells[i * 2]!, view!.cells[i * 2 + 1]!]); };
  expect(cells({ ...cast, spell: 'rain', cells: 257 })).toEqual([[88, 32], [120, 64]]);
  expect(cells({ ...cast, spell: 'rain', cells: WIDE_RAIN, power: 1 << 24 | 1 })).toEqual([[72, 16], [136, 80]]);
});
it('lets each wisp float behind its own caster and let go when it is taken away', () => {
  const wisp = { ...cast, spell: 'wisp', impact: 16n, expires: 400n }, other = { ...wisp, id: 2n, owner: owner('other') } as MagicCast, stage = new SpellStage();
  const anchors = new Map([['caster', { x: 24, y: 48 }], ['other', { x: 94, y: 38 }]]), [a, b] = show([wisp, other], 60, { anchors }, stage);
  expect(b!.places.follower.x - a!.places.follower.x).toBe(70); expect(b!.places.follower.y - a!.places.follower.y).toBe(-10);
  // It lags behind a walk, and stands still again in the end.
  anchors.set('caster', { x: 44, y: 48 }); const before = a!.places.follower.x; show([wisp, other], 61, { anchors }, stage); expect(a!.places.follower.x).toBeGreaterThan(before); expect(a!.places.follower.x).toBeLessThan(before + 20);
  for (let tick = 62; tick < 90; tick += 1) show([wisp, other], tick, { anchors }, stage); expect(a!.places.follower.x).toBe(before + 20);
  show([other], 91, { anchors }, stage); expect(a!.ended).toBe(91); expect([...stage.views()]).toHaveLength(2); show([other], 110, { anchors }, stage); expect([...stage.views()]).toHaveLength(1);
});
it('draws the thing in the hand only for a figure that does not hold it, and always for a scroll', () => {
  const pixels = (row: MagicCast, anchor: MagicAnchor, more: Partial<SpellSceneInput> = {}): number => { const stage = new SpellStage(); show([row], 10.2, { anchors: new Map([['caster', anchor]]), ...more }, stage); const data = picture(stage); let n = 0; for (let i = 3; i < data.length; i += 4) n += data[i]! > 0 ? 1 : 0; return n; };
  const bare = { ...standing, holding: false }; expect(pixels(charge, bare)).toBeGreaterThan(pixels(charge, standing) + 20);
  // Whoever is travelling just now is drawn as light, and leaves no staff behind.
  expect(pixels(charge, bare, { passing: id => id === 'caster' })).toBe(pixels(charge, standing));
  const scroll = { ...charge, spell: 'wisp', focus: 'wisp_scroll' } as MagicCast; expect(pixels(scroll, standing)).toBe(pixels(scroll, bare));
});
it('starts from the tip that the figure has in this very picture', () => {
  const stage = new SpellStage(), anchors = new Map<string, MagicAnchor>([['caster', { x: 24, y: 48 }]]); show([charge], 14, { anchors }, stage);
  // The player painter puts a new anchor in the map while it draws.
  picture(stage, () => { anchors.set('caster', { ...standing, tip: { x: 60, y: 30 } }); }); expect([...stage.views()][0]!.places.tip).toEqual({ x: 60, y: 30 });
});
it('puts marks below everyone, the blast in front of its victim, and keeps the level of the ground', () => {
  const stage = new SpellStage(); show([cast], 26, { elevationAt: x => x > 60 ? 2 : 0 }, stage);
  const items: WorldDepthItem[] = [], context = createCanvas(1, 1).getContext('2d') as unknown as CanvasRenderingContext2D; stage.enqueue(items, context, 0, 0, 1, 4000);
  const ground = items.find(item => item.depthPhase === 'surface')!, front = items.filter(item => item.depthPhase === 'entity').at(-1)!;
  expect(ground.footY).toBe(4000); expect(front.footY).toBeGreaterThan(48 + 8); for (const item of items) expect(item.elevationLayer).toBe(2);
  expect(new Set(items.map(item => item.tie)).size).toBe(items.length);
  // The next picture gets the same items back, clean of the keys that sorting leaves on them.
  Object.assign(front, { sortKey: 5, tie: 9 }); const again: WorldDepthItem[] = []; stage.enqueue(again, context, 0, 0, 1, 4000);
  expect(again.at(-1)).toBe(front); expect(front.sortKey).toBeUndefined(); expect(typeof front.tie).toBe('string');
});
it('plays the sound of a phase once, and none for what was over before we came', () => {
  const stage = new SpellStage(), heard: string[] = []; stage.sound = name => heard.push(name);
  for (let tick = 11; tick < 40; tick += .4) show([tick < 16 ? charge : cast], tick, undefined, stage); expect(heard).toEqual(['spell_fire', 'spell_fire_hit']);
  const late = new SpellStage(); late.sound = name => heard.push(name); show([cast], 40, undefined, late); show([cast], 41, undefined, late); expect(heard).toHaveLength(2);
});
it('lights the caster, the flight and the hit, and nothing that is hidden', () => {
  const lights = (row: MagicCast, tick: number, more?: Partial<SpellSceneInput>) => { const stage = new SpellStage(), list: { worldX: number; worldY: number }[] = []; show([row], tick, more, stage); stage.pushLights(list as never); return list; };
  expect(lights(charge, 14)[0]).toMatchObject({ worldX: 36, worldY: 22 }); expect(lights(cast, 22)[0]!.worldX).toBeGreaterThan(80); expect(lights(cast, 24)[0]).toMatchObject({ worldX: 104, worldY: 41 });
  expect(lights(cast, 24, { visible: () => false })).toHaveLength(0);
});
it('finds the look and the sounds that every spell row names', () => {
  const recorded = new Set(readdirSync(new URL('../../assets/sfx/', import.meta.url)).map(file => file.replace('.sfx.json', '')));
  const { spells } = spellBook(bootstrapContentRegistry()); expect(spells.size).toBeGreaterThan(0);
  for (const row of spells.values()) {
    expect(SPELL_EFFECTS.has(row.effect), row.id).toBe(true);
    for (const name of Object.values(row.sounds ?? {})) expect(recorded, row.id).toContain(name);
  }
});

it('sets the flames of a wall across the way, and keeps them until the row says they are over', () => {
  const stage = new SpellStage(), wall = { ...cast, spell: 'flame_wall', subject: '', expires: 143n } as MagicCast, [view] = show([wall], 60, {}, stage);
  expect([...view!.cells.slice(0, view!.cellCount * 2)]).toEqual(Array.from({ length: WALL_TILES }, (_, i) => [104, 48 + (i - 2) * 16]).flat());
  expect(view!.stay).toBe(120); expect(picture(stage).some(Boolean)).toBe(true);
});
it('lets each strike of a storm fall at its own time and place', () => {
  const stage = new SpellStage(), strike = (tick: number, x: number) => ({ tick, x, y: 50, npc: '' });
  const storm = { ...cast, spell: 'ember_storm', expires: 110n, subject: writeStrikes([strike(35, 90)]) } as MagicCast, [view] = show([storm], 30, {}, stage);
  expect(view!.cellCount).toBe(1);
  // The sign of a strike begins its warning before it falls.
  expect(view!.cellAt[0]).toBe(35 - 12 - 23);
  show([{ ...storm, subject: writeStrikes([strike(35, 90), strike(43, 110)]) }], 37, {}, stage);
  expect([view!.cellCount, view!.cells[2], view!.cellAt[1]]).toEqual([2, 110, 8]); expect(picture(stage).some(Boolean)).toBe(true);
});
it('flashes a ward when it takes a blow, and lets it end with a sound of its own', () => {
  const stage = new SpellStage(), heard: string[] = [], state = { id: 'player:caster|warded', spaceId: 1, subject: 'player:caster', kind: 'warded', amount: 2000, since: 10n, until: 250n, owner: owner('caster') } as SpellState;
  stage.sound = name => heard.push(name);
  const [view] = show([], 40, { states: [state] }, stage); expect(view!.hit).toBe(-1);
  show([], 60, { states: [{ ...state, amount: 1200 }] }, stage); expect(view!.hit).toBe(60);
  // A new ward is no blow, also when it is weaker.
  show([], 90, { states: [{ ...state, amount: 500, since: 90n }] }, stage); expect(view!.hit).toBe(-1);
  show([], 95, {}, stage);
  expect(heard).toEqual(['spell_ward_hit', 'spell_ward_break']);
});
it('delays Chain Lightning damage numbers to match each jumped arc hop (BUG-167)', () => {
  const book = spellBook(bootstrapContentRegistry());
  const chain = { ...cast, spell: 'chain_lightning', target: 5n, subject: '5,7,8,9', impact: 20n, cells: 4 } as MagicCast;
  expect(spellJumpImpactDelayMs([chain], book, 1, 5n, 20n)).toBe(0);
  expect(spellJumpImpactDelayMs([chain], book, 1, 7n, 20n)).toBe(125);
  expect(spellJumpImpactDelayMs([chain], book, 1, 8n, 20n)).toBe(250);
  expect(spellJumpImpactDelayMs([chain], book, 1, 9n, 20n)).toBe(375);
  expect(spellJumpImpactDelayMs([chain], book, 2, 7n, 20n)).toBe(0);
  expect(spellJumpImpactDelayMs([chain], book, 1, 7n, 30n)).toBe(0);
  const spark = { ...chain, spell: 'spark' } as MagicCast;
  expect(spellJumpImpactDelayMs([spark], book, 1, 7n, 20n)).toBe(200);
  const fire = { ...chain, spell: 'fire' } as MagicCast;
  expect(spellJumpImpactDelayMs([fire], book, 1, 7n, 20n)).toBe(0);
});
