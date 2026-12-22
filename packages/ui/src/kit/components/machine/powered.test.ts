import { describe, expect, it } from 'vitest';
import { UI_LAB_WORKS } from '../../lab/machine-works.js';
import { uiHasPoweredWindow, uiPoweredCommand, uiPoweredMachineModel } from './powered.js';
import { layoutUiMachine } from './layout.js';

const all = Object.entries(UI_LAB_WORKS).flatMap(([machine, states]) => Object.entries(states).map(([state, facts]) => [`${machine}/${state}`, facts] as const));
describe('powered machine windows', () => {
  it('shows the numbers of the simulation, not made-up ones', () => {
    const facts = UI_LAB_WORKS.sawmill.working(), { view } = facts, model = uiPoweredMachineModel(facts);
    expect(view.state).toBe('working'); expect(model.running).toBe(true);
    expect(model.cards[0]!.parts[0]).toMatchObject({ kind: 'supply', value: `${view.power!.has} of ${view.power!.need}`, share: 1 });
    expect(view.power).toMatchObject({ need: 2, gives: 8 });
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
  it('asks for coal where the boiler has none, and says what the engine has left', () => {
    expect(uiPoweredMachineModel(UI_LAB_WORKS.boiler['out-of-coal']()).status).toMatchObject({ title: 'Out of coal', action: { id: 'fuel' } });
    const { view, ...facts } = UI_LAB_WORKS.engine.working(), model = uiPoweredMachineModel({ ...facts, view });
    expect(view.power).toMatchObject({ need: 0, gives: 8, others: 2 }); expect(model.status.time).toBe('2 of 8');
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
  it('opens only for machines that have a drawing', () => { expect(['sawmill', 'mill', 'press', 'boiler', 'steam_engine'].every(uiHasPoweredWindow)).toBe(true); expect(uiHasPoweredWindow('belt_straight')).toBe(false); });
  it.each(all)('lays out %s on a desktop and a phone', (_name, facts) => {
    const model = uiPoweredMachineModel(facts());
    for (const arrangement of ['belts', 'phone', 'wide'] as const) expect(JSON.stringify(layoutUiMachine(model, arrangement, {}))).not.toContain('null');
  });
});
