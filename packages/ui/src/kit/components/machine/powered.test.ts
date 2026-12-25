import { describe, expect, it } from 'vitest';
import { UI_LAB_WORKS } from '../../lab/machine-works.js';
import { uiPoweredCommand, uiPoweredMachineModel } from './powered.js';
import { layoutUiMachine } from './layout.js';
import { captionLeft } from './paint.js';
import { measurePixelText } from '../../../pixel-ui.js';
import { bootstrapMachineCatalogue } from '@orchard/sim/automation';
import { uiFreightCommand, uiFreightModel, type UiFreightFacts } from './carriers.js';

const all = Object.entries(UI_LAB_WORKS).flatMap(([machine, states]) => Object.entries(states).map(([state, facts]) => [`${machine}/${state}`, facts] as const));
describe('powered machine windows', () => {
  it('asks for a shaft only where no machine is on it', () => {
    const facts = UI_LAB_WORKS.wheel.idle(), users = (list: NonNullable<typeof facts.view.power>['users']) => uiPoweredMachineModel({ ...facts, view: { ...facts.view, power: { ...facts.view.power!, users: list } } }).status.text;
    expect(users([])).toBe('Lead a shaft to a machine.');
    expect(users([{ id: 2, kind: 'mill', name: 'Mill', need: 8 }])).toBe('The machines on it have nothing to do.');
  });
  it('shows the numbers of the simulation, not made-up ones', () => {
    const facts = UI_LAB_WORKS.sawmill.working(), { view } = facts, model = uiPoweredMachineModel(facts);
    expect(view.state).toBe('working'); expect(model.running).toBe(true);
    expect(model.cards[0]!.parts[0]).toMatchObject({ kind: 'supply', value: `${view.power!.has} of ${view.power!.need}`, share: 1 });
    expect(view.power).toMatchObject({ need: 8, gives: 32 });
    expect(model.cards[1]!.parts).toContainEqual({ kind: 'chart', values: view.production.parts });
    expect(model.inputs[0]).toMatchObject({ itemKind: 'wood', words: 'from Hopper', link: 'belt', need: 1 });
    expect(model.goesTo).toEqual([{ words: 'to Bin' }]);
    expect(model.status.progress).toBeGreaterThan(0); expect(model.status.progress).toBeLessThanOrEqual(1);
  });
  it.each([
    ['needs-power', 'low_power', 'trouble', undefined], ['no-power', 'no_power', 'trouble', undefined], ['out-of-wood', 'needs_input', 'needs', 'load'],
    ['full', 'output_full', 'full', 'take'], ['off', 'off', 'off', 'on'],
  ] as const)('names what stops a sawmill: %s', (sample, state, strip, action) => {
    const facts = UI_LAB_WORKS.sawmill[sample](), model = uiPoweredMachineModel(facts);
    expect(facts.view.state).toBe(state); expect(model.status.state).toBe(strip); expect(model.status.action?.id).toBe(action);
  });
  it('says what a boiler has got through its pipe', () => {
    const card = (facts: ReturnType<typeof UI_LAB_WORKS.boiler.piped>) => uiPoweredMachineModel(facts).cards.flatMap(({ parts }) => parts).find(part => part.kind === 'supply' && part.name === 'Water from the pipe');
    expect(card(UI_LAB_WORKS.boiler.piped())).toMatchObject({ icon: 'drop', note: 'One boils away with every coal.' });
    expect(card(UI_LAB_WORKS.boiler.working())).toBeUndefined();
  });
  it('never shows the water of a boiler as something it makes, and counts no pipe as a belt', () => {
    const model = uiPoweredMachineModel(UI_LAB_WORKS.boiler.piped());
    expect(model.status.title).toBe('The fire burns');
    expect(model.outputs.map(({ name }) => name)).toEqual(['Steam']);
    expect(model.freeIn).toBe('Room for 2 more belts');
  });
  it('has a line under the picture that fits in its window, for every machine', () => {
    for (const { definition } of bootstrapMachineCatalogue().machines.values()) {
      const wide = ['store', 'pipe', 'tank'].includes(definition.engine.type) ? 276 : 362;
      expect(measurePixelText(definition.description ?? '', 1, 'body'), definition.id).toBeLessThanOrEqual(wide);
    }
  });
  it('keeps that line inside the window when the picture stands at its side', () => {
    const width = (value: string) => measurePixelText(value, 1, 'body'), long = 'Holds goods for a belt, and empties whatever cart it finds';
    expect(captionLeft('Presses fruit', 190, 0, 276)).toBe(Math.round(190 - width('Presses fruit') / 2));
    expect(width(long) / 2).toBeGreaterThan(276 - 190); expect(captionLeft(long, 190, 0, 276)).toBe(Math.max(0, 276 - width(long)));
    expect(captionLeft(long.repeat(3), 190, 5, 276)).toBe(5);
  });
  it('asks for coal where the boiler has none, and says what the engine has left', () => {
    expect(uiPoweredMachineModel(UI_LAB_WORKS.boiler['out-of-coal']()).status).toMatchObject({ title: 'Out of coal', action: { id: 'fuel' } });
    const { view, ...facts } = UI_LAB_WORKS.engine.working(), model = uiPoweredMachineModel({ ...facts, view });
    expect(view.power).toMatchObject({ need: 0, gives: 32, others: 8 }); expect(model.status.time).toBe('8 of 32');
  });
  it('blames the shaft only when the shaft is at fault', () => {
    for (const sample of ['out-of-wood', 'full', 'off'] as const) expect(uiPoweredMachineModel(UI_LAB_WORKS.sawmill[sample]()).cards[0]!.parts[0], sample).not.toHaveProperty('short');
    expect(uiPoweredMachineModel(UI_LAB_WORKS.sawmill['no-power']()).cards[0]!.parts[0]).toHaveProperty('short', true);
  });
  it('turns each button into one command the server takes', () => {
    const wood = UI_LAB_WORKS.sawmill['out-of-wood'](), full = UI_LAB_WORKS.sawmill.full(), id = wood.view.id, stock = full.view.outputs[0]!.stock;
    expect(uiPoweredCommand('load', wood)).toEqual({ id, op: 'deposit', store: 'input', stack: { kind: 'wood', count: 23 } });
    expect(uiPoweredCommand('take', wood)).toBeNull();
    expect(uiPoweredCommand('take', full)).toEqual({ id: full.view.id, op: 'withdraw', store: 'output', stack: { kind: 'plank', count: stock } });
    expect(uiPoweredCommand('change', wood)).toMatchObject({ op: 'choose' }); expect(uiPoweredCommand('off', wood)).toEqual({ id, op: 'stop' });
    expect(uiPoweredCommand('fuel', UI_LAB_WORKS.boiler['out-of-coal']())).toMatchObject({ op: 'deposit', store: 'fuel', stack: { kind: 'coal', count: 12 } });
  });
  it('gives a visitor what is theirs to do, and no button that the server refuses', () => {
    const visitor = (facts: ReturnType<typeof UI_LAB_WORKS.sawmill.full>, loads = true) => ({ ...facts, may: () => false, mayLoad: () => loads, note: 'What you put in stays here.' });
    const buttons = (facts: ReturnType<typeof visitor>) => { const { status, controls, made } = uiPoweredMachineModel(facts); return [status.action, made?.action, ...controls.left, ...controls.right].flatMap(action => action && !action.disabled ? [action.id] : []); };
    const { sawmill, boiler } = UI_LAB_WORKS;
    expect(buttons(visitor(sawmill['out-of-wood']()))).toEqual(['load', 'load']);
    expect(buttons(visitor(boiler['out-of-coal']()))).toEqual(['fuel', 'fuel']);
    for (const facts of [sawmill.full(), sawmill.off()]) expect(buttons(visitor(facts, false))).toEqual([]);
    expect(uiPoweredMachineModel(visitor(sawmill.full())).caption).toBe('What you put in stays here.');
    const phone = (facts: ReturnType<typeof sawmill.full>) => layoutUiMachine(uiPoweredMachineModel(facts), 'phone', {}).height;
    expect(phone({ ...sawmill.full(), note: 'What you put in stays here.' })).toBeGreaterThan(phone(sawmill.full()));
    for (const action of ['on', 'off', 'take', 'change']) expect(uiPoweredCommand(action, visitor(sawmill.full())), action).toBeNull();
    expect(uiPoweredCommand('load', visitor(sawmill['out-of-wood'](), false))).toBeNull();
    expect(uiPoweredCommand('load', visitor(sawmill['out-of-wood']()))).toMatchObject({ op: 'deposit' });
  });
  it.each(all)('lays out %s on a desktop and a phone', (_name, facts) => {
    const model = uiPoweredMachineModel(facts());
    for (const arrangement of ['belts', 'phone', 'wide'] as const) expect(JSON.stringify(layoutUiMachine(model, arrangement, {}))).not.toContain('null');
  });
});

describe('windows of what carries, keeps and is turned by hand', () => {
  const { bin, belt, wheel, 'hand-mill': handMill, sawmill } = UI_LAB_WORKS, first = <T>(states: Record<string, () => T>) => Object.values(states)[0]!();
  it('turns a crank by hand and says how many turns are needed', () => {
    const facts = first(handMill), { id } = facts.view, model = uiPoweredMachineModel(facts);
    expect(facts.view.turns).toBeGreaterThan(1); expect(model.controls.right.at(-1)).toMatchObject({ id: 'crank', tone: 'green' });
    expect(uiPoweredCommand('crank', facts)).toEqual({ id, op: 'crank' });
    expect(uiPoweredCommand('crank', first(sawmill))).toBeNull();
  });
  it('takes a pressed stack from a bin and puts one in from the backpack, as far as there is room', () => {
    const facts = first(bin), { view } = facts, held = view.outputs[0]!;
    expect(uiPoweredCommand('take', facts, { itemKind: held.kind, quantity: held.stock })).toEqual({ id: view.id, op: 'withdraw', store: 'input', stack: { kind: held.kind, count: held.stock } });
    expect(uiPoweredCommand('put', facts, { itemKind: 'wood', quantity: 99 })).toEqual({ id: view.id, op: 'deposit', store: 'input', stack: { kind: 'wood', count: view.room } });
    expect(uiPoweredCommand('put', { ...facts, mayLoad: () => false }, { itemKind: 'wood', quantity: 1 })).toBeNull();
    expect(uiPoweredCommand('put', first(sawmill), { itemKind: 'wood', quantity: 1 })).toBeNull();
  });
  it('says that a shaft carries too much, while it still turns', () => {
    const facts = UI_LAB_WORKS.shaft.turning(), model = uiPoweredMachineModel({ ...facts, view: { ...facts.view, state: 'overloaded', power: { ...facts.view.power!, has: 3 } } });
    expect(model).toMatchObject({ running: true, status: { state: 'trouble', text: 'It carries 3, and the machines behind it need more.' } });
  });
  it('says what turns a shaft and what comes along a belt, not that a wheel in a dry place has water', () => {
    expect(uiPoweredMachineModel(first(belt)).inputs[0]).toMatchObject({ words: 'sends goods' });
    for (const facts of Object.values(wheel)) { const { view } = facts(); expect(uiPoweredMachineModel(facts()).inputs[0]).toMatchObject({ words: view.state === 'no_water' ? 'none behind it' : 'runs behind it' }); }
  });
  it('asks before it takes a machine down, and keeps that and double speed behind the round button', () => {
    const facts = first(sawmill), closed = uiPoweredMachineModel(facts), open = uiPoweredMachineModel({ ...facts, tools: true, boost: 'ready', staff: { label: 'Hire staff' } });
    expect(closed.controls.left.at(-1)).toMatchObject({ id: 'tools', round: true }); expect(JSON.stringify(closed)).not.toContain('Take down');
    expect(open.status).toMatchObject({ title: 'Take it down?', action: { id: 'remove', tone: 'red' } }); expect(open.controls.right.map(({ id }) => id)).toEqual(['boost', 'staff']);
    expect(uiPoweredCommand('boost', facts)).toBeNull(); expect(uiPoweredCommand('boost', { ...facts, boost: 'ready' })).toMatchObject({ op: 'boost' });
    expect(uiPoweredCommand('remove', { ...facts, may: () => false })).toBeNull();
  });
  it('loads and unloads a freight car only while it stands, and only what fits', () => {
    const facts: UiFreightFacts = { id: 'r1.1', cargo: [{ itemKind: 'plank', quantity: 90 }], places: 2, most: () => 99, name: kind => kind, standing: true, near: true, bag: [], takes: kind => kind !== 'sword',
      beside: [{ id: 4, name: 'Bin', flow: 'unload', stack: { itemKind: 'plank', quantity: 32 } }, { id: 5, name: 'Loader', flow: 'load', stack: null }] };
    expect(uiFreightCommand('port:4', facts)).toEqual({ op: 'unload', port: 4, stack: { itemKind: 'plank', quantity: 32 } }); expect(uiFreightCommand('port:5', facts)).toBeNull();
    expect(uiFreightCommand('put', facts, { itemKind: 'wood', quantity: 50 })).toEqual({ op: 'load', stack: { itemKind: 'wood', quantity: 50 } });
    expect(uiFreightCommand('put', { ...facts, places: 1 }, { itemKind: 'plank', quantity: 50 })).toEqual({ op: 'load', stack: { itemKind: 'plank', quantity: 9 } });
    expect(uiFreightCommand('put', facts, { itemKind: 'sword', quantity: 1 })).toBeNull();
    expect(uiFreightCommand('take', facts, facts.cargo[0])).toMatchObject({ op: 'unload', stack: { quantity: 90 } });
    for (const action of ['take', 'port:4']) expect(uiFreightCommand(action, { ...facts, standing: false }, facts.cargo[0]), action).toBeNull();
    const cliff = uiFreightModel({ ...facts, near: false, across: true, beside: [{ id: 6, name: 'Loader', flow: 'load', stack: null, across: true }] });
    expect(cliff.status.text).toBe('It stands at another height. Go down or up to it.'); expect(cliff.cards[1]!.parts).toEqual([{ kind: 'pair', name: 'Loader', value: 'across the cliff' }]); expect(cliff.controls.right[0]!.disabled).toBe(true);
    expect(uiFreightCommand('take', { ...facts, near: false }, facts.cargo[0])).toBeNull(); expect(uiFreightModel(facts).controls.right.map(({ disabled }) => disabled)).toEqual([false, true]);
  });
});

describe('windows of the works', () => {
  const said = (facts: Parameters<typeof uiPoweredMachineModel>[0]) => { const { status } = uiPoweredMachineModel(facts); return [status.state, status.title, status.action?.id]; };
  it.each([
    ['windmill', 'turning', 'working', 'Turning the shaft', undefined], ['horse-walk', 'hungry', 'trouble', 'The horse is hungry', 'fuel'], ['crank', 'still', 'needs', 'Nobody turns it', undefined],
    ['gauge', 'overloaded', 'trouble', 'Too little power', undefined], ['millstone', 'no-power', 'trouble', 'No turning power', undefined], ['millstone', 'out-of-wheat', 'needs', 'Waiting for wheat', 'load'],
    ['pump', 'working', 'working', 'Pumping water', undefined], ['pipe', 'flowing', 'working', 'Carries water', undefined], ['tank', 'full', 'full', 'Full', undefined], ['filler', 'no-water', 'needs', 'Waiting for water', undefined],
    ['sorter', 'new', 'needs', 'Nothing is chosen', undefined], ['sorter', 'sorting', 'working', 'Sorting coal', undefined], ['sorter', 'stuck', 'full', 'The coal cannot go on', 'take'],
  ] as const)('says how a %s stands that is %s', (machine, state, strip, title, action) => {
    const states: Readonly<Record<string, () => Parameters<typeof uiPoweredMachineModel>[0]>> = UI_LAB_WORKS[machine];
    expect(said(states[state]!())).toEqual([strip, title, action]);
  });
  it('shows the feed somebody carries, and a horse that has none', () => {
    expect(uiPoweredMachineModel(UI_LAB_WORKS['horse-walk'].hungry()).inputs[0]).toMatchObject({ itemKind: 'carrot', words: '22 in your bag' });
  });
  it('turns a crank for as long as it can store more', () => {
    const facts = UI_LAB_WORKS.crank.still(), { id, charge } = facts.view;
    expect(uiPoweredCommand('crank', facts)).toEqual({ id, op: 'crank' });
    expect(uiPoweredCommand('crank', { ...facts, view: { ...facts.view, charge: { ...charge!, leftTicks: charge!.totalTicks } } })).toBeNull();
  });
  it('tells a sorter what goes straight on, one kind or a whole group, and forgets it', () => {
    const empty = UI_LAB_WORKS.sorter.new(), facts = UI_LAB_WORKS.sorter.sorting(), { id } = facts.view;
    expect(uiPoweredCommand('put', empty, { itemKind: 'coal', quantity: 12 })).toEqual({ id, op: 'pick', pick: ['coal'] });
    expect(uiPoweredCommand('put', facts, { itemKind: 'coal', quantity: 12 })).toBeNull();
    expect(uiPoweredCommand('take', facts, { itemKind: 'coal', quantity: 1 })).toEqual({ id, op: 'pick', pick: ['iron_ore'] });
    expect(uiPoweredCommand('group', facts)).toEqual({ id, op: 'pick', pick: ['coal', 'tag:material.ore'] });
    expect(uiPoweredCommand('clear', facts)).toEqual({ id, op: 'pick', pick: [] });
    expect(uiPoweredCommand('clear', empty)).toBeNull();
    const full = { ...facts, view: { ...facts.view, pick: Array.from({ length: 8 }, (_, at) => ({ told: `kind_${at}`, kind: `kind_${at}`, group: null })) } };
    expect(uiPoweredCommand('put', full, { itemKind: 'wood', quantity: 1 })).toBeNull();
    expect(uiPoweredCommand('put', { ...facts, may: () => false }, { itemKind: 'wood', quantity: 1 })).toBeNull();
  });
  it('gives nobody a liquid in the hand', () => {
    const tank = UI_LAB_WORKS.tank.full(), pump = UI_LAB_WORKS.pump.working();
    for (const facts of [tank, pump]) { const { controls } = uiPoweredMachineModel(facts); expect([...controls.left, ...controls.right].map(({ id }) => id)).not.toContain('take'); expect(uiPoweredCommand('take', facts)).toBeNull(); }
    expect(uiPoweredCommand('put', tank, { itemKind: 'fruit_juice', quantity: 1 })).toBeNull();
  });
});
