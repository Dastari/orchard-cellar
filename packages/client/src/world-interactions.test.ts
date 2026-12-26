import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { expect, it, vi } from 'vitest';
import { WorldInteractionRegistry } from './world-interactions.js';

it('routes UI opening and world actions through the same proximity resolver', () => {
  const registry = new WorldInteractionRegistry<{ fruitReady: boolean }>();
  const open = vi.fn(), pick = vi.fn();
  registry.register('repair-panel', () => [{ kind: 'custom-panel', stableId: 'panel:1',
    x: 10, y: 0, reachFixed: 20, prompt: '[E] Open', activate: open }]);
  registry.register('tree', state => state.fruitReady ? [{ kind: 'tree', stableId: 'tree:1',
    x: 20, y: 0, reachFixed: 5, prompt: '[E] Pick', activate: pick }] : []);
  expect(registry.resolve({ fruitReady: true }, 0, 0)?.prompt).toBe('[E] Open');
  expect(open).not.toHaveBeenCalled();
  const target = registry.resolve({ fruitReady: true }, 19, 0)!;
  expect(target.prompt).toBe('[E] Pick');
  target.activate();
  expect(pick).toHaveBeenCalledOnce();
  registry.resolve({ fruitReady: false }, 19, 0)!.activate();
  expect(open).toHaveBeenCalledOnce();
  expect(registry.resolve({ fruitReady: true }, 100, 0)).toBeNull();
});

it('uses deterministic distance, priority and identity ordering across providers', () => {
  const registry = new WorldInteractionRegistry<void>();
  const action = { x: 1, y: 0, reachFixed: 5, prompt: 'use', activate: vi.fn() };
  registry.register('later', () => [{ ...action, kind: 'new', stableId: 'b' }]);
  const remove = registry.register('earlier', () => [{ ...action, kind: 'new', stableId: 'a' }]);
  expect(registry.resolve(undefined, 0, 0)?.stableId).toBe('a');
  remove(); remove();
  expect(registry.resolve(undefined, 0, 0)?.stableId).toBe('b');
  registry.register('priority', () => [{ ...action, kind: 'new', stableId: 'c', priority: 0 }]);
  expect(registry.resolve(undefined, 0, 0)?.stableId).toBe('c');
  registry.register('closer', () => [{ ...action, x: 0, kind: 'new', stableId: 'd' }]);
  expect(registry.resolve(undefined, 0, 0)?.stableId).toBe('d');
});

it('gives E to what is everywhere only while nothing else in reach wants it', () => {
  const registry = new WorldInteractionRegistry<{ chest: boolean }>();
  registry.register('belt', () => [{ kind: 'belt', stableId: 'belt:1', x: 1, y: 0, reachFixed: 5, last: true, prompt: '[E] Open Belt', activate: vi.fn() }]);
  registry.register('chest', ({ chest }) => chest ? [{ kind: 'chest', stableId: 'chest:1', x: 4, y: 0, reachFixed: 5, prompt: '[E] Open chest', activate: vi.fn() }] : []);
  expect(registry.resolve({ chest: true }, 0, 0)?.prompt).toBe('[E] Open chest');
  expect(registry.resolve({ chest: false }, 0, 0)?.prompt).toBe('[E] Open Belt');
});

it('preserves exclusive dismount and validates registration lifecycle', () => {
  const registry = new WorldInteractionRegistry<void>();
  const provider = () => [{ kind: 'boat', stableId: 'boat:1', x: 2, y: 0,
    prompt: '[E] Leave boat', activate: vi.fn(), exclusive: true }];
  const remove = registry.register('mount', provider);
  expect(() => registry.register('mount', provider)).toThrow('already registered');
  registry.register('near', () => [{ kind: 'custom', stableId: 'near', x: 0, y: 0,
    prompt: 'open', activate: vi.fn() }]);
  expect(registry.resolve(undefined, 0, 0)?.kind).toBe('boat');
  remove();
  registry.register('mount', provider);
  remove(); // An old disposer cannot remove its replacement.
  expect(registry.resolve(undefined, 0, 0)?.kind).toBe('boat');
});

it.each([-1, NaN, Infinity])('ignores invalid reach %s', reachFixed => {
  const registry = new WorldInteractionRegistry<void>();
  registry.register('invalid', () => [{ kind: 'new', stableId: 'bad', x: 0, y: 0,
    reachFixed, prompt: 'bad', activate: vi.fn() }]);
  expect(registry.resolve(undefined, 0, 0)).toBeNull();
});

it('rejects invalid positions and includes the exact reach boundary', () => {
  const registry = new WorldInteractionRegistry<void>();
  registry.register('point', () => [{ kind: 'new', stableId: 'point', x: 3, y: 4,
    reachFixed: 5, prompt: 'use', activate: vi.fn() }]);
  expect(registry.resolve(undefined, 0, 0)?.stableId).toBe('point');
  expect(registry.resolve(undefined, NaN, 0)).toBeNull();
  const invalid = new WorldInteractionRegistry<void>();
  invalid.register('bad', () => [{ kind: 'new', stableId: 'bad', x: Infinity, y: 0,
    prompt: 'bad', activate: vi.fn() }]);
  expect(invalid.resolve(undefined, 0, 0)).toBeNull();
});

it('uses the production provider and E handler to resolve fresh state before activation', () => {
  const source = ts.createSourceFile('overworld-main.ts',
    readFileSync(new URL('./overworld-main.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
  const registration = source.statements.find(node => ts.isExpressionStatement(node)
    && node.getText(source).startsWith("worldInteractions.register('existing-world-entities'"));
  const selector = source.statements.find(node => ts.isFunctionDeclaration(node)
    && node.name?.text === 'targetInteraction');
  let handler: ts.IfStatement | undefined;
  function visit(node: ts.Node) {
    if (ts.isIfStatement(node) && node.expression.getText(source) === "event.code === 'KeyE' && !event.repeat") handler = node;
    ts.forEachChild(node, visit);
  }
  visit(source);
  if (!registration || !selector || !handler) throw new Error('missing production interaction routing');
  const registry = new WorldInteractionRegistry<object>();
  const tree = { kind: 'orchard', stableId: 'tree:1', x: 0, y: 0 };
  let targets = [tree];
  const activate = vi.fn();
  const open = vi.fn();
  const snapshot = {};
  // BUG-060: an E/touch activation resets the closing-window guard first.
  const closingEntityWindows = { interacted: vi.fn() };
  const dependencies = { closingEntityWindows,
    worldInteractions: registry, collectLegacyInteractions: () => targets,
    localMount: () => null, interactionPrompt: () => '[E] Pick apple', activateInteraction: activate,
    predicted: { position: { x: 0, y: 0 } }, latestSnapshot: snapshot, worldCollision: {},
    event: { code: 'KeyE', repeat: false, preventDefault: vi.fn() },
    network: { ownPosition: () => null },
  };
  const run = (body: string) => new Function(...Object.keys(dependencies), ts.transpileModule(body,
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText)(...Object.values(dependencies));
  run(registration.getText(source));
  expect(registry.resolve(snapshot, 0, 0)?.prompt).toBe('[E] Pick apple');
  run(`${selector.getText(source)}\n${handler.getText(source)}`);
  expect(activate).toHaveBeenCalledWith(tree, snapshot);
  expect(closingEntityWindows.interacted).toHaveBeenCalledOnce();
  targets = [];
  registry.register('new-ui', () => [{ kind: 'new-ui', stableId: 'panel:1', x: 0, y: 0,
    reachFixed: 10, prompt: '[E] Open', activate: open }]);
  run(`${selector.getText(source)}\n${handler.getText(source)}`);
  expect(open).toHaveBeenCalledOnce();
  expect(activate).toHaveBeenCalledOnce();
});

it('resolves the same doorstep, ferry, bench, chest, or NPC for both prompt and E with two players in reach (BUG-216)', () => {
  const scenarios = [
    { kind: 'portal', stableId: 'portal:inn', prompt: '[E] Enter The Inn' },
    { kind: 'ferry', stableId: 'ferry:dock', prompt: '[E] Choose ferry destination' },
    { kind: 'placeable', stableId: 'placeable:bench', prompt: '[E] Sit', beforePeople: true },
    { kind: 'chest', stableId: 'chest:9', prompt: '[E] Open chest' },
    { kind: 'merchant', stableId: 'merchant:4', prompt: '[E] Talk to Mara' },
    { kind: 'own-shown', stableId: 'own:7', prompt: '[E] Talk to Rowan' },
  ] as const;

  for (const scenario of scenarios) {
    const registry = new WorldInteractionRegistry<void>();
    const activated: string[] = [];
    registry.register('players', () => [
      { kind: 'player', stableId: 'player:alice', x: 2, y: 0, reachFixed: 48, prompt: '[E] Trade with Alice', activate: () => activated.push('player:alice') },
      { kind: 'player', stableId: 'player:bob', x: 4, y: 0, reachFixed: 48, prompt: '[E] Trade with Bob', activate: () => activated.push('player:bob') },
    ]);
    registry.register('world', () => [{
      kind: scenario.kind,
      stableId: scenario.stableId,
      x: 20,
      y: 0,
      reachFixed: 48,
      ...('beforePeople' in scenario ? { beforePeople: scenario.beforePeople } : {}),
      prompt: scenario.prompt,
      activate: () => activated.push(scenario.stableId),
    }]);
    const shown = registry.resolve(undefined, 0, 0);
    expect(shown?.prompt, scenario.kind).toBe(scenario.prompt);
    const pressed = registry.resolve(undefined, 0, 0);
    expect(pressed?.stableId, scenario.kind).toBe(shown?.stableId);
    pressed!.activate();
    expect(activated, scenario.kind).toEqual([scenario.stableId]);
  }
});

it('leaves out what lies on another level, but never what the player does at their own place', () => {
  const registry = new WorldInteractionRegistry<object>(), target = (stableId: string, x: number, deck?: boolean) => ({ kind: 'item', stableId, x, y: 0, deck, prompt: stableId, activate: vi.fn() });
  registry.register('things', () => [target('above', 5, true), target('below', 9)]);
  const below = (candidate: { readonly deck?: boolean | undefined }) => candidate.deck !== true;
  expect(registry.resolve({}, 0, 0)?.prompt).toBe('above');
  expect(registry.resolve({}, 0, 0, below)?.prompt).toBe('below');
  registry.register('own', () => [target('dismount', 0, true)]);
  expect(registry.resolve({}, 0, 0, below)?.prompt).toBe('dismount');
});
