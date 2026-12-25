import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCanvas } from '@napi-rs/canvas';
import { BOOTSTRAP_PROGRESSION, bootstrapContentRegistry, SKILL_NODE_DEFINITIONS, spellBook, type SkillNodeDefinition } from '@orchard/sim';
import { skillExperienceForLevel } from '@orchard/sim/skill-trees';
import type { UiKitArt } from './kit/components/art.js';
import { uiTestArt } from './kit/lab/testing/art.js';
import { useSkillPictures } from './kit/components/skills/art.js';
import { skillRoadRasterCount } from './kit/components/skills/road.js';
import { SKILL_WAITS_FOR } from './kit/components/skills/state.js';
import { laneShape } from './kit/components/skills/tabs.js';
import { skillLanesOf } from './kit/components/skills/roads.js';
import { uiGameBookPage, uiGameBookRect } from './kit/components/character-book.js';
import { setPixelTextDensity } from './pixel-ui.js';
import { scrollUiElement } from './kit/layout/scroll.js';
import { SkillTreeUi, type SkillTreeModel } from './skill-tree-ui.js';

let art: UiKitArt;
const pictures = vi.fn<(name: string) => Promise<CanvasImageSource>>(() => new Promise(() => {}));
beforeAll(async () => { art = await uiTestArt(); });
beforeEach(() => { pictures.mockClear(); useSkillPictures(pictures); setPixelTextDensity(2, 1); });
const views: SkillTreeUi[] = [];
afterEach(() => { views.splice(0).forEach(view => view.dispose()); vi.unstubAllGlobals(); useSkillPictures(); setPixelTextDensity(2, 1); });

const price = new Map(SKILL_NODE_DEFINITIONS.map(node => [node.id, node.pointCost]));
/** Every track at one level, with the given ranks paid for. */
function model(level = 12, ranks: Readonly<Record<string, number>> = {}, more: Partial<SkillTreeModel> = {}): SkillTreeModel {
  const track = (name: string) => ({ track: name as 'combat', experience: skillExperienceForLevel(level), bonusPoints: 0, respecCount: 0,
    spentPoints: Object.entries(ranks).reduce((sum, [id, rank]) => sum + (SKILL_NODE_DEFINITIONS.find(node => node.id === id)?.track === name ? rank * price.get(id)! : 0), 0) });
  return { nodes: SKILL_NODE_DEFINITIONS, tracks: ['combat', 'magic', 'farming', 'explorer', 'industry'].map(track), ranks: Object.entries(ranks).map(([nodeId, rank]) => ({ nodeId, rank })), balanceBronze: 1000n, ...more };
}
function fixture(width = 800, height = 500, initial = model()) {
  const answers: { readonly id: string; readonly yes: () => void; readonly no: () => void }[] = [];
  const purchase = vi.fn((id: string) => new Promise<void>((resolve, reject) => { answers.push({ id, yes: resolve, no: () => reject(new Error('refused')) }); }));
  const bar = { put: vi.fn(() => true), remove: vi.fn(), take: vi.fn(), dropAt: vi.fn(), putDown: vi.fn() };
  const reset = vi.fn(), prioritize = vi.fn(), close = vi.fn(), ui = new SkillTreeUi(art, { purchase, reset, prioritize, spellBar: bar }, { onClose: close }); views.push(ui);
  const place = (w: number, h: number) => { ui.setBounds({ x: 0, y: 0, width: 1, height: 1 }, w, h); };
  ui.update(initial); place(width, height); ui.focus();
  const find = (id: string) => { ui.root.arrange(); return ui.root.entries().find(entry => entry.element.id === id)?.element; };
  const node = (id: string) => { const found = find(id); expect(found, id).toBeDefined(); return found!; };
  const key = (name: string, more: { readonly repeat?: boolean; readonly shiftKey?: boolean } = {}) => { const used = ui.root.key({ key: name, ...more }); ui.root.arrange(); return used; };
  const press = (id: string) => { const target = node(id); expect(ui.root.focus.current === target || ui.root.focus.set(target), id).toBe(true); key('Enter'); };
  /** The middle of what can be seen of an element, in the host's pixels. */
  const point = (id: string) => { const { clip } = node(id), zoom = ui.root.zoom; expect(clip.width, id).toBeGreaterThan(0); expect(clip.height, id).toBeGreaterThan(0); return { x: (clip.x + clip.width / 2) * zoom, y: (clip.y + clip.height / 2) * zoom }; };
  const send = (type: 'down' | 'move' | 'up' | 'cancel', at: { x: number; y: number }, pointerId = 1, more = {}) => { ui.root.pointer({ type, point: at, button: 0, pointerId, ...more }); ui.root.arrange(); };
  /** A finger that goes down on an element, may move, and leaves the glass. */
  const tap = (id: string, dy = 0) => { const at = point(id), finger = { pointerType: 'touch', isPrimary: true }; send('down', at, 3, finger); for (const share of dy ? [.5, 1] : []) send('move', { x: at.x, y: at.y + dy * share }, 3, finger); send('up', { x: at.x, y: at.y + dy }, 3, finger); };
  const paint = (scale = 1) => { vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) }); const canvas = createCanvas(Math.round(width * scale), Math.round(height * scale)), context = canvas.getContext('2d'); context.scale(scale, scale); ui.draw(context as unknown as CanvasRenderingContext2D); return context; };
  const words = () => { ui.root.arrange(); return ui.root.entries().map(entry => entry.element.label).join('\n'); };
  const settle = async () => { for (let turn = 0; turn < 4; turn += 1) await Promise.resolve(); ui.root.arrange(); };
  return { ui, bar, answers, purchase, reset, prioritize, close, place, find, node, key, press, point, send, tap, paint, words, settle };
}

describe('planning and learning', () => {
  it('plans points first and sends the plan one rank at a time, each after the one before it has arrived', async () => {
    const f = fixture(); f.press('skill:quick_recovery'); expect(f.find('skills.add')?.label).toContain('Show'); expect(f.node('skills.learn').disabled).toBe(true);
    f.press('skill:archery_basics'); f.press('skills.add'); f.press('skills.add'); expect(f.purchase).not.toHaveBeenCalled(); expect(f.words()).toContain('Archery Basics, 2 planned');
    f.press('skills.learn'); expect(f.purchase).toHaveBeenCalledExactlyOnceWith('archery_basics');
    f.key('Enter', { repeat: true }); expect(f.purchase).toHaveBeenCalledOnce(); expect(f.node('skills.learn').disabled).toBe(true); expect(f.node('skills.undo').disabled).toBe(true);
    f.answers[0]!.yes(); await f.settle(); expect(f.purchase).toHaveBeenCalledOnce();
    f.ui.update(model(12, { archery_basics: 1 })); expect(f.purchase).toHaveBeenCalledTimes(2);
    f.answers[1]!.yes(); f.ui.update(model(12, { archery_basics: 2 })); await f.settle();
    expect(f.purchase).toHaveBeenCalledTimes(2); expect(f.words()).toContain('Archery Basics, rank 2/5'); expect(f.words()).toContain('0 of 10 points planned');
  });
  it('stops at a refusal, keeps what was learnt and says what stays planned', async () => {
    const f = fixture(); for (const id of ['archery_basics', 'critical_eye', 'steady_draw']) { f.press(`skill:${id}`); f.press('skills.add'); }
    f.press('skills.learn'); f.answers[0]!.yes(); f.ui.update(model(12, { archery_basics: 1 })); await f.settle(); expect(f.answers[1]!.id).toBe('critical_eye');
    f.answers[1]!.no(); await f.settle(); expect(f.purchase).toHaveBeenCalledTimes(2);
    expect(f.words()).toContain('Critical Eye could not be learnt. The rest was not sent and stays planned.'); expect(f.words()).toContain('Critical Eye, 1 planned'); expect(f.words()).toContain('Steady Draw, 1 planned'); expect(f.words()).not.toContain('Archery Basics, 1 planned');
    expect(f.node('skills.learn').disabled).toBe(false); f.press('skills.undo'); expect(f.words()).not.toContain('Steady Draw, 1 planned'); expect(f.words()).not.toContain('could not be learnt');
  });
  it('never shows a rank that the server has not given', async () => {
    const f = fixture(); f.press('skill:archery_basics'); f.press('skills.add'); f.press('skills.learn'); f.answers[0]!.yes(); await f.settle(); f.ui.update(model());
    expect(f.words()).toContain('Archery Basics, rank 0/5'); expect(f.node('skill:archery_basics').props['skillState']).toBe('open');
  });
  it('keeps the plan when the window closes, and never sends a rank again that was asked for already', () => {
    const f = fixture(); f.press('skill:archery_basics'); f.press('skills.add'); f.press('skills.add'); f.ui.selectTrack('magic'); f.ui.update(null); expect(f.ui.active).toBe(false);
    f.ui.update(model()); expect(f.ui.selectedTrack).toBe('magic'); f.ui.selectTrack('combat'); expect(f.words()).toContain('Archery Basics, 2 planned'); f.press('skills.learn'); expect(f.purchase).toHaveBeenCalledOnce();
    f.ui.update(null); f.ui.update(model(12, { archery_basics: 1 })); expect(f.words()).toContain('Archery Basics, 1 planned'); f.press('skills.learn'); expect(f.purchase).toHaveBeenCalledTimes(2);
    f.ui.update(null); f.ui.update(model(12, { archery_basics: 2 })); expect(f.words()).toContain('0 of 10 points planned');
  });
  it('drops planned steps that a new state of the player makes impossible', () => {
    const f = fixture(); f.press('skill:archery_basics'); f.press('skills.add'); f.press('skill:steady_draw'); f.press('skills.add'); expect(f.words()).toContain('Steady Draw, 1 planned');
    f.ui.update(model(2)); expect(f.words()).not.toContain('Steady Draw, 1 planned'); expect(f.words()).toContain('Archery Basics, 1 planned');
  });
  it('does not plan what cannot be learnt, and leads to the skill that comes first', () => {
    const f = fixture(); f.press('skill:piercing_shot'); f.key('Enter'); expect(f.node('skills.learn').disabled).toBe(true); expect(f.node('skill:piercing_shot').props['skillState']).toBe('before');
    f.press('skills.add'); expect(f.node('skill:steady_draw').props['selected']).toBe(true); expect(f.node('skills.learn').disabled).toBe(true);
    const authored: SkillNodeDefinition = { ...SKILL_NODE_DEFINITIONS.find(node => node.id === 'archery_basics')!, requiresLevel: 40 };
    f.ui.update({ ...model(), nodes: SKILL_NODE_DEFINITIONS.map(node => node.id === authored.id ? authored : node) }); f.press('skill:archery_basics'); expect(f.find('skills.add')).toBeUndefined(); expect(f.words()).toContain('Opens at level 40');
  });
  it('asks once more before all points come back, with the price of the server\'s own table', () => {
    const cost = 9007199254740993n, paid = { ...BOOTSTRAP_PROGRESSION, respecCostsBronze: [Number(cost - 1n)] };
    const f = fixture(800, 500, model(12, { archery_basics: 2 }, { balanceBronze: 5n, progression: paid })); f.press('skills.reset'); expect(f.words()).toContain('900719925474g 9s 92b'); expect(f.node('skills.reset.yes').disabled).toBe(true); f.key('Escape'); expect(f.close).not.toHaveBeenCalled(); expect(f.find('skills.reset.yes')).toBeUndefined();
    f.ui.update(model(12, { archery_basics: 2 }, { balanceBronze: cost, progression: paid })); f.press('skills.reset'); expect(f.reset).not.toHaveBeenCalled(); f.press('skills.reset.no'); expect(f.find('skills.reset.yes')).toBeUndefined();
    f.press('skills.reset'); f.press('skills.reset.yes'); expect(f.reset).toHaveBeenCalledExactlyOnceWith('combat');
  });
  it('shows ranks from gear and offers the order of gear only for skills that gear can raise', () => {
    const f = fixture(800, 500, model(12, { archery_basics: 1 }, { equipmentSkills: { trained: { archery_basics: 1 }, bonuses: { archery_basics: 2 }, effective: { archery_basics: 3 }, maximums: { archery_basics: 5 }, grantedRanks: 2, overcapRanks: 0, inactive: [] } }));
    f.press('skill:archery_basics'); expect(f.words()).toContain('+2'); f.press('skills.priority'); expect(f.prioritize).toHaveBeenCalledExactlyOnceWith('archery_basics');
    f.key('Enter', { repeat: true }); expect(f.prioritize).toHaveBeenCalledOnce(); f.press('skill:steady_draw'); expect(f.find('skills.priority')).toBeUndefined();
  });
});

describe('presses that are out of date', () => {
  it('acts on release only, and never on something other than what was pressed', () => {
    const f = fixture(); f.press('skill:archery_basics'); f.press('skills.add'); const learn = f.point('skills.learn');
    f.send('down', learn); expect(f.purchase).not.toHaveBeenCalled(); f.press('skill:critical_eye'); f.press('skills.add'); f.send('up', learn); expect(f.purchase).not.toHaveBeenCalled();
    f.send('down', learn); f.send('cancel', learn); expect(f.purchase).not.toHaveBeenCalled(); f.send('down', learn); f.send('up', { x: 2, y: 2 }); expect(f.purchase).not.toHaveBeenCalled();
    f.send('down', learn); f.send('up', learn); expect(f.purchase).toHaveBeenCalledExactlyOnceWith('archery_basics');
  });
  it('forgets a held press when the window closes or the skills themselves change', () => {
    const f = fixture(), root = f.ui.root; f.press('skill:archery_basics'); f.press('skills.add'); const learn = f.point('skills.learn');
    f.send('down', learn); f.ui.update(null); f.ui.update(model()); f.place(800, 500); f.send('up', learn); expect(f.purchase).not.toHaveBeenCalled(); expect(f.ui.root).toBe(root);
    f.send('down', learn, 2); f.ui.update({ ...model(), nodes: SKILL_NODE_DEFINITIONS.map(node => node.id === 'archery_basics' ? { ...node, description: 'Other words' } : node) }); f.send('up', learn, 2); expect(f.purchase).not.toHaveBeenCalled();
    f.send('down', learn, 3); f.ui.update({ ...model(), nodes: [] }); f.send('up', learn, 3); expect(f.purchase).not.toHaveBeenCalled(); f.paint();
  });
  it('listens to one finger at a time', () => {
    setPixelTextDensity(1, 3); const f = fixture(844, 390, model()); f.press('skill:archery_basics'); f.tap('skills.add'); const add = f.point('skills.add'), learn = f.point('skills.learn');
    f.send('down', add, 1, { pointerType: 'touch', isPrimary: true }); f.send('down', learn, 2, { pointerType: 'touch', isPrimary: false }); f.send('up', learn, 2, { pointerType: 'touch', isPrimary: false }); expect(f.purchase).not.toHaveBeenCalled(); f.send('up', add, 1, { pointerType: 'touch', isPrimary: true }); expect(f.words()).toContain('2 of 12 points planned');
  });
});

describe('finding the way', () => {
  it('keeps choice, place on the road and focus across equal snapshots and new values', () => {
    const f = fixture(); f.press('skill:archery_basics'); const plate = f.node('skill:archery_basics'), road = f.node('skills.road'); expect(f.ui.root.focus.current).toBe(plate); const place = { ...road.scroll };
    f.ui.update({ ...model(), nodes: [...SKILL_NODE_DEFINITIONS], balanceBronze: 7n }); f.ui.update(model(13)); expect(f.node('skill:archery_basics')).toBe(plate); expect(f.ui.root.focus.current).toBe(plate); expect(road.scroll).toMatchObject({ x: place.x, y: place.y });
    f.place(390, 844); f.place(800, 500); expect(f.node('skill:archery_basics').props['selected']).toBe(true);
  });
  it('moves the plates with their land, by a drag that may begin on a plate', () => {
    const f = fixture(1100, 600, { ...model(), nodes: [...SKILL_NODE_DEFINITIONS, { ...SKILL_NODE_DEFINITIONS.find(node => node.id === 'steady_draw')!, id: 'far', name: 'Far Shot', requiresLevel: 40 }] }), road = f.node('skills.road'); expect(road.scroll.maxX).toBeGreaterThan(0);
    const plate = f.node('skill:critical_eye'), before = plate.rect.x, from = road.scroll.x, at = f.point('skill:critical_eye'); f.send('down', at); f.send('move', { x: at.x - 30, y: at.y }); f.send('move', { x: at.x - 40, y: at.y }); f.send('up', { x: at.x - 40, y: at.y });
    expect(road.scroll.x).toBe(from + 40); expect(plate.rect.x).toBe(before - 40); expect(plate.props['selected']).toBe(false);
    f.press('skill:far'); expect(f.node('skill:far').clip).toEqual(f.node('skill:far').rect); scrollUiElement(road, from, 0); f.ui.root.arrange(); expect(plate.rect.x).toBe(before);
  });
  it('opens the track a notice points to', () => {
    const f = fixture(); f.ui.selectTrack('farming'); expect(f.ui.selectedTrack).toBe('farming'); expect(f.node('skill:green_thumb')).toBeDefined(); expect(f.find('skill:archery_basics')).toBeUndefined();
    f.ui.update(null); f.ui.selectTrack('explorer'); f.ui.update(model()); expect(f.ui.selectedTrack).toBe('explorer'); expect(f.node('skill:measured_stride')).toBeDefined();
  });
  it('walks from plate to plate with the arrow keys and through the tracks with the shoulder buttons', () => {
    const f = fixture(); f.press('skill:archery_basics'); f.key('ArrowRight'); const next = f.ui.root.focus.current!; expect(next.id).toMatch(/^skill:/); expect(next.id).not.toBe('skill:archery_basics'); expect(next.props['selected']).toBe(true);
    f.key('ArrowLeft'); expect(f.ui.root.focus.current?.id).toBe('skill:archery_basics');
    // A button that has nothing left to do hands the focus on.
    f.press('skills.add'); f.press('skills.undo'); expect(f.node('skills.undo').disabled).toBe(true); expect(f.ui.root.focus.current?.id).toBe('skill:archery_basics');
    const seen = [f.ui.selectedTrack]; for (let step = 0; step < 4; step += 1) { f.key('PageDown'); seen.push(f.ui.selectedTrack); } expect(seen).toEqual(['combat', 'magic', 'farming', 'explorer', 'industry']); f.key('PageDown'); expect(f.ui.selectedTrack).toBe('combat'); f.key('PageUp'); expect(f.ui.selectedTrack).toBe('industry');
    expect(f.purchase).not.toHaveBeenCalled();
  });
  it('reaches every plate and every action with the Tab key alone, inside what can be seen', () => {
    const f = fixture(); const met = new Set<string>(); for (let step = 0; step < 120; step += 1) { f.key('Tab'); const at = f.ui.root.focus.current; if (!at) break; if (met.has(at.id!)) break; met.add(at.id!); expect(at.clip, at.id).toEqual(at.rect); }
    for (const id of ['game.skills.close', 'skills.view', 'skills.search.open', 'skills.road.reset', 'skills.track.magic', 'skill:archery_basics', 'skills.add']) expect([...met], id).toContain(id);
  });
  it('finds a skill of another track by a word and goes there', () => {
    const f = fixture(); f.press('skills.search.open'); const field = f.node('skills.find'); expect(f.ui.root.focus.current).toBe(field); for (const letter of 'firebolt') f.key(letter); expect(field.props['value']).toBe('firebolt');
    expect(f.ui.root.entries().some(entry => entry.element.id?.startsWith('skills.found.'))).toBe(true);
    f.key('Escape'); expect(f.close).not.toHaveBeenCalled(); expect(f.ui.root.entries().some(entry => entry.element.id?.startsWith('skills.found.'))).toBe(false); f.key('Escape'); expect(f.close).toHaveBeenCalledOnce();
  });
  it('shows the same skills as a list, and remembers that the player likes the list', () => {
    const f = fixture(); f.press('skills.view'); expect(f.find('skills.road')).toBeUndefined(); const rows = f.ui.root.entries().filter(entry => entry.element.id?.startsWith('skills.row.')).map(entry => entry.element.id);
    expect(rows).toHaveLength(SKILL_NODE_DEFINITIONS.filter(node => node.track === 'combat' && !node.root).length); f.ui.update(null); f.ui.update(model()); expect(f.find('skills.list')).toBeDefined(); f.press('skills.view'); expect(f.find('skills.road')).toBeDefined();
  });
  it('keeps the trades without skills in sight, but nothing can be chosen there', () => {
    const f = fixture(); f.ui.selectTrack('explorer'); const learnt = new Set(SKILL_NODE_DEFINITIONS.filter(node => node.implemented).map(node => node.specialization as string)); expect(learnt).toContain('leather');
    for (const trade of ['Smithing', 'Leather', 'Tailoring', 'Woodwork', 'Jewels']) if (learnt.has(trade.toLowerCase())) expect(f.ui.root.entries().some(entry => entry.element.id?.startsWith('skills.lane.') && entry.element.label.startsWith(`${trade}, 0 of `)), trade).toBe(true); else { const card = f.ui.root.entries().find(entry => entry.element.id?.startsWith('skills.lane.') && entry.element.label.startsWith(trade))?.element; expect(card?.label, trade).toContain('later'); expect(card!.focusable).toBe(false); }
  });
  it('shows skills that come later, says what they wait for, and never offers them', () => {
    const f = fixture(800, 500, model(30, { ind_crank: 1, ind_eye: 1 })); f.ui.selectTrack('industry'); f.press('skill:ind_oil'); expect(f.node('skill:ind_oil').props['skillState']).toBe('later');
    expect(f.words()).toContain('Comes later. Waits for machine oil.'); expect(f.find('skills.add')).toBeUndefined(); f.key('Enter'); expect(f.words()).toContain('0 of 28 points planned'); f.paint();
    // The way to the next skill leads past it, as it does for the server.
    f.press('skill:ind_gears'); expect(f.node('skill:ind_gears').props['skillState']).toBe('open'); f.press('skills.add'); f.press('skills.learn'); expect(f.purchase).toHaveBeenCalledExactlyOnceWith('ind_gears');
    f.press('skills.view'); expect(f.node('skills.row.ind_oil').label).toContain('comes later, waits for machine oil'); expect(f.find('skills.now.ind_oil')).toBeUndefined(); f.paint();
    for (const node of SKILL_NODE_DEFINITIONS) if (!node.root && !node.implemented) expect(SKILL_WAITS_FOR[node.id], node.id).toBeTruthy();
    for (const id of Object.keys(SKILL_WAITS_FOR)) expect(SKILL_NODE_DEFINITIONS.find(node => node.id === id)?.implemented, id).toBeUndefined();
  });
  it('puts a spell the player knows on the bar and takes it off, by button or by dragging its picture', () => {
    const known = (slot: number) => model(12, { magic_rain_mastery: 1 }, { spells: [{ spell: 'rain', row: spellBook(bootstrapContentRegistry()).spells.get('rain')!, slot }] }), f = fixture(800, 500, known(-1)); f.ui.selectTrack('magic'); f.press('skill:magic_fire_mastery'); expect(f.find('skills.bar')).toBeUndefined();
    f.press('skill:magic_rain_refund'); expect(f.node('skills.bar').label).toBe('Put Summon Rain on your bar'); f.press('skills.bar'); expect(f.bar.put).toHaveBeenCalledExactlyOnceWith('rain'); expect(f.words()).not.toContain('Your bar is full');
    f.bar.put.mockReturnValueOnce(false); f.press('skills.bar'); expect(f.words()).toContain('Your bar is full. Take something off it first.');
    f.ui.update(known(3)); expect(f.node('skills.bar').label).toBe('Take Summon Rain off your bar, slot 4'); f.press('skills.bar'); expect(f.bar.remove).toHaveBeenCalledExactlyOnceWith('rain');
    const from = f.point('skills.spell'), to = { x: 700, y: 490 }; f.send('down', from); f.send('up', from); expect(f.bar.take).not.toHaveBeenCalled();
    f.send('down', from); f.send('move', { x: from.x + 20, y: from.y }); expect(f.bar.take).toHaveBeenCalledExactlyOnceWith('rain'); f.send('up', to); expect(f.bar.dropAt).toHaveBeenCalledExactlyOnceWith(to);
    f.send('down', from); f.send('move', to); f.send('cancel', to); expect(f.bar.putDown).toHaveBeenCalledOnce(); expect(f.bar.dropAt).toHaveBeenCalledOnce();
  });
  it('gives a new track its tab as soon as its skills are in the data', () => {
    const root = SKILL_NODE_DEFINITIONS.find(node => node.id === 'combat_root')!, step = SKILL_NODE_DEFINITIONS.find(node => node.id === 'archery_basics')!, f = fixture();
    const others = SKILL_NODE_DEFINITIONS.filter(node => node.track !== 'industry'); f.ui.update({ ...model(), nodes: others }); expect(f.find('skills.track.industry')).toBeUndefined();
    f.ui.update({ ...model(), nodes: [...others, { ...root, id: 'ind_root', track: 'industry', connects: ['ind_crank'] }, { ...step, id: 'ind_crank', name: 'Easy Crank', track: 'industry', prerequisites: ['ind_root'], connects: ['ind_root'] }] });
    f.press('skills.track.industry'); expect(f.ui.selectedTrack).toBe('industry'); expect(f.node('skill:ind_crank')).toBeDefined(); f.paint();
  });
});

describe('pictures', () => {
  it('asks for the land of a track only when its tab is open', () => {
    const f = fixture(); expect(pictures).not.toHaveBeenCalled(); f.paint(); const lands = () => pictures.mock.calls.map(([name]) => name).filter(name => name.startsWith('road-')); expect(lands()).toEqual(['road-combat']); f.paint(); expect(lands()).toHaveLength(1);
    f.ui.selectTrack('magic'); f.paint(); expect(lands()).toEqual(['road-combat', 'road-magic']); f.ui.selectTrack('combat'); f.paint(); expect(lands()).toHaveLength(2);
  });
  it('ends the learning animation at once for a player who wants less motion', async () => {
    const f = fixture(); const animated = () => { f.ui.root.arrange(); return f.ui.root.entries().some(entry => entry.element.hooks.animated === true); };
    f.paint(); f.ui.update(model(12, { archery_basics: 1 })); f.paint(); expect(animated()).toBe(true);
    const still = fixture(); still.ui.root.reducedMotion = true; still.paint(); still.ui.update(model(12, { archery_basics: 1 })); still.paint(); expect(still.ui.root.entries().some(entry => entry.element.hooks.animated === true)).toBe(false);
  });
});

const SIZES = [[320, 180], [390, 650], [480, 270], [640, 360], [800, 500], [1280, 720], [320, 568], [390, 844], [568, 320], [667, 375], [844, 390], [915, 430], [932, 430]] as const;
describe.each(SIZES)('at %ix%i', (width, height) => {
  it.each([[1, 1], [1, 3], [2, 1], [3, 1.25]])('fits the screen with interface scale %d and %d device pixels', (scale, dpr) => {
    setPixelTextDensity(scale, dpr); const f = fixture(width, height, model(12, { archery_basics: 1 })); expect(f.ui.root.zoom).toBe(1); expect(f.node('game.skills.host').rect).toEqual(uiGameBookRect(width, height)); f.paint(scale * dpr);
    for (const id of ['game.skills.close', ...['combat', 'magic', 'farming', 'explorer', 'industry'].map(track => `skills.track.${track}`)]) expect(f.node(id).clip, id).toEqual(f.node(id).rect);
    for (const track of ['magic', 'farming', 'explorer', 'industry'] as const) { f.ui.selectTrack(track); f.paint(); }
  });
  it('browses, chooses and learns by touch alone', () => {
    const f = fixture(width, height); f.tap('skills.track.magic'); expect(f.ui.selectedTrack).toBe('magic'); f.tap('skills.track.combat'); expect(f.ui.selectedTrack).toBe('combat');
    if (uiGameBookPage(width, height).single) for (const id of ['skills.track.magic', 'skills.view', 'skills.search.open', 'skills.road.reset', 'skills.add', 'skills.learn']) expect(f.node(id).clip.height, id).toBeGreaterThanOrEqual(20);
    // The land moves under a finger; a skill chosen in the list is the one the tree then shows.
    const road = f.node('skills.road'), before = road.scroll.x; expect(road.clip.height).toBeGreaterThanOrEqual(40); f.tap('skills.view'); const list = f.node('skills.list'), at = list.scroll.y, first = f.ui.root.entries().find(({ element }) => /^skills\.(?:now|row)\./u.test(element.id ?? '') && element.focusable && element.clip.height > 8)!.element.id!;
    f.tap(first, at > 40 ? 30 : -30); expect(list.scroll.y).not.toBe(at); expect(f.words()).not.toContain(' 1 planned'); expect(before).toBeGreaterThanOrEqual(0);
    const row = f.node('skills.row.blade_training'); for (let step = 0; step < 90 && row.clip.height < Math.min(row.rect.height, list.clip.height); step += 1) f.tap('skills.list', row.rect.y < list.clip.y ? 14 : -14); f.tap('skills.row.blade_training'); f.tap('skills.view'); expect(f.node('skill:blade_training').props['selected']).toBe(true); expect(f.node('skill:blade_training').clip.width).toBeGreaterThan(0);
    expect(f.node('skills.add').clip).toEqual(f.node('skills.add').rect); f.tap('skills.add'); expect(f.purchase).not.toHaveBeenCalled(); f.paint(); expect(f.node('skills.learn').clip).toEqual(f.node('skills.learn').rect);
    f.tap('skills.learn'); expect(f.purchase).toHaveBeenCalledExactlyOnceWith('blade_training'); f.tap('game.skills.close'); expect(f.close).toHaveBeenCalledOnce();
  });
});

describe('the tree as a picture in the page', () => {
  const TRACKS = ['combat', 'magic', 'farming', 'explorer', 'industry'] as const;
  it.each([[480, 270], [640, 360], [390, 797]])('opens close enough to read the names at %i by %i, and no button lies over the land', (width, height) => {
    const f = fixture(width, height); for (const track of TRACKS) { f.ui.selectTrack(track); const road = f.node('skills.road'); expect(Number(road.props['zoom'])).toBeGreaterThanOrEqual(1);
      for (const id of ['skills.road.reset', 'skills.search.open', 'skills.view', 'skills.add']) { const button = f.find(id)?.rect; if (button) expect(button.y + button.height <= road.rect.y || button.y >= road.rect.y + road.rect.height || button.x >= road.rect.x + road.rect.width, `${track} ${id}`).toBe(true); } }
  });
  it.each([[320, 568], [360, 640], [480, 270], [640, 360], [844, 390]])('writes the name of every lane whole at %i by %i, all cards of a tree alike', (width, height) => {
    const f = fixture(width, height); for (const track of TRACKS) { f.ui.selectTrack(track); const lanes = skillLanesOf(track, SKILL_NODE_DEFINITIONS).filter(lane => !lane.later), cards = lanes.map(lane => f.node(`skills.lane.${lane.id}`).rect);
      expect(new Set(cards.map(card => card.width)).size).toBe(1); const { words } = laneShape(lanes.map(lane => lane.name), cards[0]!.width * 2, cards[0]!.height * 2); expect(words.map(entry => entry?.lines.join(' ')), track).toEqual(lanes.map(lane => lane.name)); }
  });
});

describe('pan and zoom on the skill road', () => {
  it('zooms toward the pointer with the wheel, pans by drag without clicking a skill, and resets via double-click or the All button', () => {
    const f = fixture(800, 500, model(12));
    f.ui.root.reducedMotion = true;
    f.paint();
    const road = f.node('skills.road');
    // The All button shows the whole tree; from there on it is nearer only by choice.
    f.press('skills.road.reset'); const minZoom = Number(road.props['zoom']);

    // Wheel zoom in toward a skill that is not chosen: it stays under the pointer.
    const targetPlate = f.ui.root.entries().map(({ element }) => element).find(element => /^skill:/u.test(element.id ?? '') && element.props['selected'] !== true && element.clip.height === element.rect.height && element.clip.width === element.rect.width)!;
    const pt = f.point(targetPlate.id!);
    expect(f.ui.root.wheel({ point: pt, deltaX: 0, deltaY: -120 })).toBe(true);
    f.ui.root.arrange();
    const zoomed = Number(road.props['zoom']);
    expect(zoomed).toBeGreaterThan(minZoom);
    expect(road.scroll.maxX).toBeGreaterThan(0);
    expect(road.scroll.maxY).toBeGreaterThan(0);

    // Drag starting on a visible skill plate pans without selecting/clicking it.
    expect(targetPlate.props['selected']).toBe(false);
    const start = f.point(targetPlate.id!);
    const beforeScroll = { x: road.scroll.x, y: road.scroll.y };
    f.send('down', start);
    f.send('move', { x: start.x - 45, y: start.y - 25 });
    f.send('up', { x: start.x - 45, y: start.y - 25 });
    expect(targetPlate.props['selected']).toBe(false);
    expect(road.scroll.x !== beforeScroll.x || road.scroll.y !== beforeScroll.y).toBe(true);

    // All button resets zoom back to showing everything.
    f.press('skills.road.reset');
    expect(Number(road.props['zoom'])).toBeCloseTo(minZoom, 4);

    // Zoom in again, then double-click on empty road background to show everything again.
    f.ui.root.wheel({ point: pt, deltaX: 0, deltaY: -120 });
    f.ui.root.arrange();
    expect(Number(road.props['zoom'])).toBeGreaterThan(minZoom);
    const empty = { x: road.rect.x + 6, y: road.rect.y + 6 };
    f.send('down', empty); f.send('up', empty);
    f.send('down', empty); f.send('up', empty);
    expect(Number(road.props['zoom'])).toBeCloseTo(minZoom, 4);
  });

  it('supports two-finger pinch zoom inside the road without clicking a skill', () => {
    const f = fixture(800, 500, model(12));
    f.ui.root.reducedMotion = true;
    f.paint();
    const road = f.node('skills.road');
    f.press('skills.road.reset'); const minZoom = Number(road.props['zoom']);
    const plate = f.node('skill:critical_eye');
    expect(plate.props['selected']).toBe(false);

    // Finger 1 starts on a skill plate, finger 2 lands nearby, then fingers spread apart.
    const p1 = f.point('skill:critical_eye');
    const p2 = { x: p1.x + 30, y: p1.y };
    f.send('down', p1, 10, { pointerType: 'touch', isPrimary: true });
    f.send('down', p2, 11, { pointerType: 'touch', isPrimary: false });
    f.send('move', { x: p1.x - 25, y: p1.y }, 10, { pointerType: 'touch', isPrimary: true });
    f.send('move', { x: p2.x + 25, y: p2.y }, 11, { pointerType: 'touch', isPrimary: false });
    f.send('up', { x: p1.x - 25, y: p1.y }, 10, { pointerType: 'touch', isPrimary: true });
    f.send('up', { x: p2.x + 25, y: p2.y }, 11, { pointerType: 'touch', isPrimary: false });

    expect(plate.props['selected']).toBe(false);
    expect(Number(road.props['zoom'])).toBeGreaterThan(minZoom);

    // After pinch finishes, tapping a skill plate still selects it normally.
    const nextPoint = f.point('skill:critical_eye');
    f.send('down', nextPoint, 12, { pointerType: 'touch', isPrimary: true });
    f.send('up', nextPoint, 12, { pointerType: 'touch', isPrimary: true });
    expect(plate.props['selected']).toBe(true);
  });

  it('brings the chosen skill into view when moving with arrow keys while zoomed in', () => {
    const f = fixture(800, 500, model(12));
    f.ui.root.reducedMotion = true;
    f.paint();
    const road = f.node('skills.road');
    // Zoom in on the left side so right-side skills are off-screen.
    f.ui.root.wheel({ point: { x: road.rect.x + 40, y: road.rect.y + 100 }, deltaX: 0, deltaY: -120 });
    f.ui.root.arrange();
    expect(road.scroll.maxX).toBeGreaterThan(0);

    f.press('skill:archery_basics');
    for (let step = 0; step < 5; step += 1) {
      f.key('ArrowRight');
      const current = f.ui.root.focus.current!;
      expect(current.id).toMatch(/^skill:/);
      // The newly chosen plate must be inside the visible road viewport.
      expect(current.clip.width).toBeGreaterThan(0);
      expect(current.clip.height).toBeGreaterThan(0);
    }
    expect(road.scroll.x).toBeGreaterThan(0);
  });

  it('remembers each tree camera pose while the window is open, and never re-rasters the tree while panning, zooming or gliding', () => {
    const f = fixture(800, 500, model(12));
    f.paint();
    const road = f.node('skills.road');
    const pt = { x: road.rect.x + road.rect.width * .7, y: road.rect.y + road.rect.height * .5 };

    // Record raster count after initial paint.
    const rastersBefore = skillRoadRasterCount();

    // Wheel zoom (triggers calm glide when reducedMotion is false) + multiple glide frames + drag + reset.
    f.ui.root.wheel({ point: pt, deltaX: 0, deltaY: -120 });
    f.ui.root.arrange();
    expect(road.hooks.animated).toBe(true);
    const canvas = createCanvas(800, 500);
    const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
    f.ui.root.drawInContext(ctx, 100);
    f.ui.root.drawInContext(ctx, 160);
    f.ui.root.drawInContext(ctx, 300);
    expect(road.hooks.animated).toBe(false);

    // Drag pan while zoomed in.
    f.send('down', pt);
    f.send('move', { x: pt.x - 60, y: pt.y - 20 });
    f.send('up', { x: pt.x - 60, y: pt.y - 20 });
    f.ui.root.drawInContext(ctx, 350);

    // ZERO re-rasters during zoom, glide frames and pan!
    expect(skillRoadRasterCount()).toBe(rastersBefore);

    const savedZoom = Number(road.props['zoom']);
    const savedScrollX = road.scroll.x;
    expect(savedZoom).toBeGreaterThan(1.1);

    // Switch to Magic and back to Combat while open: Combat remembers its pan & zoom.
    f.ui.selectTrack('magic');
    expect(Number(f.node('skills.road').props['zoom'])).toBeLessThan(savedZoom);
    f.ui.selectTrack('combat');
    expect(Number(f.node('skills.road').props['zoom'])).toBeCloseTo(savedZoom, 4);
    expect(f.node('skills.road').scroll.x).toBe(savedScrollX);

    // Closing and reopening starts fresh at overview zoom.
    f.ui.update(null);
    f.ui.update(model(12));
    f.place(800, 500);
    expect(Number(f.node('skills.road').props['zoom'])).toBeLessThan(savedZoom);
  });
});
