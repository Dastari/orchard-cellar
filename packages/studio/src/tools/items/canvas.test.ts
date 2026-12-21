import { UiRoot, type CanvasTextEditor } from '@orchard/ui/studio';
import { kitElements, pressKit, chooseKit, keyKit } from '../kit-test-driver.js';
import { describe, expect, it, vi } from 'vitest';
import { parseLifecycleSourceBundle } from '@orchard/lifecycle-authoring';
import type { StudioCanvasToolContext, StudioCanvasToolSurface } from '../../shell/canvas-tool.js';
import { StudioShellController } from '../../shell/controller.js';
import { buildItemsCanvasTool } from './canvas.js';

function context(): StudioCanvasToolContext {
  const controller = new StudioShellController(async () => { throw new Error('offline'); });
  controller.navigate('/author/items');
  const bounds = { x: 286, y: 30, width: 760, height: 520 };
  return { bounds, controlsBounds: { x: 20, y: 30, width: 260, height: 520 }, workspaceBounds: bounds,
    route: controller.activeRoute(), controller, invalidate: vi.fn() };
}

function control(surface: StudioCanvasToolSurface, suffix: string) {
  const found=kitElements(surface).find(element=>element.id.endsWith(`items:${suffix}`));
  if(!found)throw new Error(`Missing ${suffix}`);return found;
}
function editor(surface: StudioCanvasToolSurface,suffix:string):CanvasTextEditor {
  return control(surface,suffix).props['editor'] as CanvasTextEditor;
}
function action(surface: StudioCanvasToolSurface,suffix:string):void {pressKit(surface,control(surface,suffix).id);}

describe('Items & Recipes canvas tool', () => {
  it('uses kit controls and a virtual definition browser with keyboard selection',()=>{
    const toolContext=context();let surface=buildItemsCanvasTool(toolContext);

    expect(control(surface,'publish').disabled).toBe(true);
    expect(kitElements(surface).some(element=>element.id.includes('items:field:'))).toBe(true);
    surface=buildItemsCanvasTool(toolContext);
    const table=control(surface,'browser-table');
    const first=(table.props['rowOrder'] as string[])[0];
    action(surface,'browser-table:rows');
    expect(toolContext.controller.selection.current()).toMatchObject({kind:'definition',id:first});
  });
  it('switches definition kinds and applies JSON through the existing model',()=>{
    const toolContext=context();let surface=buildItemsCanvasTool(toolContext);
    chooseKit(surface,control(surface,'kind').id,'RECIPE');surface=buildItemsCanvasTool(toolContext);
    expect((control(surface,'browser-table').props['rowOrder'] as string[]).every(id=>id.startsWith('recipe:'))).toBe(true);
    chooseKit(surface,control(surface,'kind').id,'ITEM');surface=buildItemsCanvasTool(toolContext);
    chooseKit(surface,control(surface,'tabs:mode').id,'JSON');surface=buildItemsCanvasTool(toolContext);
    const draft=editor(surface,'definition-json');const definition=JSON.parse(draft.snapshot().value) as {displayName:string};
    draft.setValue(JSON.stringify({...definition,displayName:`${definition.displayName} Canvas`}));
    action(surface,'apply-json');surface=buildItemsCanvasTool(toolContext);
    expect(control(surface,'status').props['text']).toContain('1 CHANGES');
  });
  it('authors recipe-book onUse source and exports a compiler-valid local bundle',()=>{
    const toolContext=context();let surface=buildItemsCanvasTool(toolContext);
    editor(surface,'query').setValue('Marlow Book');surface=buildItemsCanvasTool(toolContext);
    const rowOrder=control(surface,'browser-table').props['rowOrder'] as string[];
    const index=rowOrder.indexOf('item:marlow_book');expect(index).toBeGreaterThanOrEqual(0);
    keyKit(surface,control(surface,'browser-table:rows').id,'Home');
    for(let row=0;row<index;row++)keyKit(surface,control(surface,'browser-table:rows').id,'ArrowDown');
    action(surface,'browser-table:rows');surface=buildItemsCanvasTool(toolContext);
    chooseKit(surface,control(surface,'tabs:mode').id,'Lifecycle');surface=buildItemsCanvasTool(toolContext);
    expect(control(surface,'lifecycle-create').disabled).toBe(true);
    action(surface,'lifecycle-remove');surface=buildItemsCanvasTool(toolContext);
    expect(control(surface,'lifecycle-create').disabled).toBe(false);
    action(surface,'lifecycle-create');surface=buildItemsCanvasTool(toolContext);
    const recipeBookSource=[
      "const recipes = ['recipe:wooden_pickaxe', 'recipe:wooden_sword'];",
      'for (const recipe of recipes) {',
      '  if (!context.player.findRecipe(recipe)) context.player.giveRecipe(recipe);',
      '}',
    ].join('\n');
    editor(surface,'lifecycle-prompt').setValue('READ RECIPE BOOK');
    editor(surface,'lifecycle-source').setValue(recipeBookSource);surface=buildItemsCanvasTool(toolContext);
    expect(control(surface,'lifecycle-ribbon').props['text']).toBe('ON USE');
    expect(control(surface,'lifecycle-trigger:secondary').disabled).toBe(false);
    expect(editor(surface,'lifecycle-source').snapshot().value).toContain('\n');
    expect(control(surface,'lifecycle-status').props['text']).toMatch(/WARM DRAFT .* VALID .* NOT LIVE/u);
    expect(control(surface,'lifecycle-export').disabled).toBe(false);
    action(surface,'lifecycle-export');surface=buildItemsCanvasTool(toolContext);
    const parsed=parseLifecycleSourceBundle(JSON.parse(editor(surface,'lifecycle-bundle').snapshot().value));
    expect(parsed.handlers.find(({itemId})=>itemId==='item:marlow_book')).toMatchObject({prompt:'READ RECIPE BOOK',source:recipeBookSource,triggers:['secondary']});
    expect(kitElements(surface).some(({id})=>id.includes('lifecycle-publish')||id.includes('candidate'))).toBe(false);
  });
});

it('reveals Discard on the first edit without replacing the focused field', () => {
  const ctx = context();
  const surface = buildItemsCanvasTool(ctx);
  const root = new UiRoot({ scale: 2 });
  root.resize(320, 568);
  root.mount(surface.kit!.inspector!);
  root.arrange();
  const field = control(surface, 'field:displayName');
  const discard = control(surface, 'discard-edits');
  expect(discard.visible).toBe(false);
  expect(root.focus.set(field)).toBe(true);
  root.text('A');
  root.arrange();
  expect(discard.visible).toBe(true);
  expect(discard.clip.height).toBeGreaterThanOrEqual(22);
  expect(root.focus.current).toBe(field);
  root.text('B');
  expect(editor(surface, 'field:displayName').snapshot().value).toContain('AB');
  root.key({ key: 'Backspace' });
  root.key({ key: 'Backspace' });
  root.arrange();
  expect(discard.visible).toBe(false);
  expect(root.focus.current).toBe(field);
  // A navigation key may move focus before the next layout pass.
  root.text('C');
  const apply = control(surface, 'field:apply');
  expect(root.focus.set(apply)).toBe(true);
  root.arrange();
  expect(root.focus.current).toBe(apply);
  root.dispose();
});

it.each([[320, 568], [568, 320]])('confirms discarding Details edits by touch at %ix%i', (width, height) => {
  const base = context();
  const ctx = { ...base, workspaceBounds: { x: 0, y: 0, width, height } };
  const initial = buildItemsCanvasTool(ctx);
  const name = editor(initial, 'field:displayName');
  const original = name.snapshot().value;
  name.setValue('Unapplied name');
  const surface = buildItemsCanvasTool(ctx);
  const root = new UiRoot({ scale: 2 });
  root.resize(width, height);
  root.mount(surface.kit!.inspector!);
  const touch = (suffix = '') => {
    root.arrange();
    const button = root.entries().find(({ element }) => element.id === 'items:discard-edits' + suffix)!.element;
    expect(button.clip).toEqual(button.rect);
    const { x, y, width: w, height: h } = button.rect;
    expect(h).toBeGreaterThanOrEqual(22);
    for (const type of ['down', 'up'] as const) root.pointer({ type, point: { x: x + w / 2, y: y + h / 2 },
      pointerId: 1, button: 0, pointerType: 'touch', isPrimary: true });
  };
  touch();
  touch(':keep');
  expect(editor(surface, 'field:displayName').snapshot().value).toBe('Unapplied name');
  touch();
  touch(':confirm');
  root.dispose();
  expect(editor(buildItemsCanvasTool(ctx), 'field:displayName').snapshot().value).toBe(original);
});

it('keeps pending Details edits when filtering and restores the staged value on discard', () => {
  const ctx = context();
  let surface = buildItemsCanvasTool(ctx);
  const original = editor(surface, 'field:displayName').snapshot().value;
  editor(surface, 'field:displayName').setValue('Unapplied name');
  editor(surface, 'query').setValue('no-such-item');
  surface = buildItemsCanvasTool(ctx);
  expect(editor(surface, 'field:displayName').snapshot().value).toBe('Unapplied name');
  editor(surface, 'query').setValue('');
  const root = new UiRoot({ scale: 1 });
  root.resize(760, 520);
  root.mount(surface.kit!.inspector!);
  root.arrange();
  const id = `${ctx.route.tool.id}:discard-edits`;
  const trigger = root.entries().find(({ element }) => element.id === id)!.element;
  root.focus.set(trigger);
  const key = (key: string) => { root.key({ key }); root.arrange(); };
  key('Enter');
  expect(root.focus.current?.id).toBe(id + ':keep');
  key('Escape');
  expect(root.focus.current?.id).toBe(id);
  expect(editor(surface, 'field:displayName').snapshot().value).toBe('Unapplied name');
  key('Enter');
  key('Tab');
  expect(root.focus.current?.id).toBe(id + ':confirm');
  key('Enter');
  root.dispose();
  surface = buildItemsCanvasTool(ctx);
  expect(editor(surface, 'field:displayName').snapshot().value).toBe(original);
  expect(control(surface, 'clear').disabled).toBe(true);
});

it.each([86, 220])('keeps both creation actions readable at drawer width %i', (width) => {
  const surface = buildItemsCanvasTool(context());
  const root = new UiRoot({ scale: 1 });
  root.resize(width, 276);
  root.mount(surface.kit!.controls!);
  root.arrange();
  const item = control(surface, 'new-item');
  const recipe = control(surface, 'new-recipe');
  expect(item.rect.width).toBeGreaterThanOrEqual(48);
  expect(recipe.rect.width).toBeGreaterThanOrEqual(60);
  for (const action of [item, recipe]) {
    expect(action.clip.width).toBe(action.rect.width);
    expect(action.clip.height).toBe(action.rect.height);
  }
  if (width === 86) expect(recipe.rect.y).toBeGreaterThanOrEqual(item.rect.y + item.rect.height);
  else expect(recipe.rect.y).toBe(item.rect.y);
});
