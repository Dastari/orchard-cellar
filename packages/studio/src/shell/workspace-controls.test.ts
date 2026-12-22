import { createCanvas } from '@napi-rs/canvas';
import { uiTestArt } from '../../../ui/src/kit/lab/testing/art.js';
import * as pixelUi from '../../../ui/src/pixel-ui.js';
import { describe, expect, it, vi } from 'vitest';
import { ui, UiRoot, uiFixed } from '@orchard/ui/studio';
import { studioStackOperationControls, studioDrawerContent, studioActionBar, studioIconAction, studioLibraryDrawer, studioWorkspaceToolbar } from './workspace-controls.js';

describe('Studio library drawers', () => {
  it.each([240, 320, 400])('keeps publication reachable at %i logical pixels high', height => {
    const publish = ui.button({ id: 'publish', label: 'Publish' });
    const library = ui.list({ id: 'library', label: 'Definitions', items: Array.from({ length: 100 }, (_, i) => i), key: String,
      rowHeight: uiFixed(24), render: value => ui.text(String(value)) });
    const drawer = studioLibraryDrawer([ui.text('Find an item')], library, [publish]);
    const root = new UiRoot({ scale: 1 }); root.resize(119, height); root.mount(drawer); root.arrange();
    expect(publish.clip).toEqual(publish.rect);
    expect(publish.rect.y + publish.rect.height).toBeLessThanOrEqual(height);
    expect(library.rect.y + library.rect.height).toBeLessThanOrEqual(publish.rect.y);
    expect(library.children[0]!.children.length).toBeLessThan(25);
    root.dispose();
  });
  it('scrolls a tall header to focused actions without moving publication or the library', () => {
    const root = new UiRoot({ scale: 1 });
    root.resize(119, 210);
    const actions = Array.from({ length: 6 }, (_, i) => ui.button({ label: 'Create ' + i }));
    const library = ui.flex({ width: 'grow' });
    const publish = ui.button({ label: 'Publish' });
    root.mount(studioLibraryDrawer(actions, library, [ui.input({ label: 'Note' }), publish]));
    root.arrange();
    const before = { ...publish.rect };
    const last = actions.at(-1)!;
    root.focus.set(last); root.arrange();
    expect(last.clip).toEqual(last.rect);
    expect(library.clip.height).toBeGreaterThanOrEqual(80);
    expect(publish.clip).toEqual(before);
    root.dispose();
  });

  it('fits the Name column and resize handle in a compact library', () => {
    const root = new UiRoot({ scale: 1 });
    root.resize(108, 250);
    const table = ui.table({ id: 'definitions', label: 'Definitions', rows: ['Wren', 'Mara'], key: String,
      columns: [{ id: 'name', label: 'Name', value: String }] });
    root.mount(studioLibraryDrawer([], table, []));
    root.arrange();
    expect(table.children[0]!.rect.width).toBeLessThanOrEqual(table.contentRect.width);
    const resize = root.entries().find(e => e.element.id === 'definitions:resize:name')!.element;
    expect(resize.clip).toEqual(resize.rect);
    root.dispose();
  });

  it('keeps icon actions named, keyboard operable and inside the drawer', () => {
    const press = vi.fn(); const action = ui.button({ id: 'undo', label: 'Undo edit', onPress: press });
    const root = new UiRoot({ scale: 1 }); root.resize(119, 240);
    root.mount(studioActionBar([studioIconAction(action, { lucide: 'undo' })])); root.arrange();
    expect(action.label).toBe('Undo edit'); expect(action.props['label']).toBe(''); expect(action.clip).toEqual(action.rect);
    root.focus.set(action); root.key({ key: 'Enter' }); expect(press).toHaveBeenCalledOnce(); root.dispose();
  });
});

describe('Studio workspace toolbar', () => {
  const options = () => ({ title: 'World tables', readOnly: true, view: 'both' as const, onView: vi.fn(), onCommands: vi.fn(), splitOpen: false,
    onSplit: vi.fn(), onSave: vi.fn(), onRestore: vi.fn(), onReset: vi.fn() });

  it.each([[1280, 720], [1440, 900], [720, 540]])('keeps controls and publication reachable at %ix%i', (width, height) => {
    const root = new UiRoot({ scale: 2 }); root.resize(width!, height!);
    const publish = ui.button({ id: 'publish', label: 'Publish' });
    const library = ui.list({ label: 'Definitions', items: Array.from({ length: 100 }, (_, i) => i), key: String, render: value => ui.text(String(value)) });
    root.mount(ui.flex({ width: 'grow', height: 'grow' }, [studioWorkspaceToolbar(options()), ui.workbench({
      navigation: [], workspace: ui.stack({ width: 'grow', height: 'grow' }),
      controls: { title: '', fill: true, content: studioLibraryDrawer([ui.input({ label: 'Search' })], library, [publish]) },
      inspector: { title: 'Inspector', content: ui.input({ label: 'Name' }) },
    })])); root.arrange();
    for (const id of ['studio-workspace-view', 'studio-workspace-commands', 'studio-workspace-layouts', 'publish']) {
      const element = root.entries().find(entry => entry.element.id === id)!.element;
      expect(element.clip).toEqual(element.rect);
      expect(element.rect.y + element.rect.height).toBeLessThanOrEqual(height! / 2);
    }
    expect(library.rect.height).toBeGreaterThan(48);
    root.dispose();
  });

  it('paints the complete workspace selection and opens the panel list by touch on small phones', async () => {
    const art = await uiTestArt();
    const fit = vi.spyOn(pixelUi, 'fitPixelText');
    try {
      for (const [width, height, readOnly] of [
        [320, 568, false], [320, 568, true], [360, 640, false], [390, 844, false], [480, 800, false],
        [568, 320, false], [639, 320, true], [640, 320, false], [667, 375, false], [844, 390, false],
      ] as const) {
        const root = new UiRoot({ art, scale: 2 });
        const callbacks = options();
        root.resize(width, height);
        root.mount(studioWorkspaceToolbar({ ...callbacks, title: 'Items & Recipes', compact: true, readOnly, view: 'inspector' }));
        root.arrange();
        const canvas = createCanvas(width, height);
        fit.mockClear();
        root.draw(canvas.getContext('2d') as unknown as CanvasRenderingContext2D);
        // Bounds alone were correct even when the painted selection read “I...”.
        for (const label of ['Tools', 'Inspector', 'Layout']) {
          const index = fit.mock.calls.findIndex(([value]) => value === label);
          expect(fit.mock.results[index]?.value, label + ' at ' + width).toBe(label);
        }
        const select = root.entries().find(e => e.element.id === 'studio-workspace-view')!.element;
        const layout = root.entries().find(e => e.element.id === 'studio-workspace-layouts')!.element;
        for (const control of [select, layout]) {
          expect(control.clip).toEqual(control.rect);
          expect(control.rect.height).toBeGreaterThanOrEqual(18);
        }
        expect(layout.rect.y).toBe(select.rect.y);
        const tap = (element: typeof select) => {
          const { x, y, width, height } = element.clip;
          expect(width * height).toBeGreaterThan(0);
          for (const type of ['down', 'up'] as const) root.pointer({
            type, point: { x: x + width / 2, y: y + height / 2 }, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0,
          });
          root.arrange();
        };
        tap(select);
        const library = root.entries().find(e => e.element.props['text'] === 'Library')!.element;
        tap(library);
        expect(callbacks.onView).toHaveBeenCalledExactlyOnceWith('controls');
        tap(layout);
        expect(root.entries().some(e => e.element.label === 'Save named layout' && e.element.clip.height > 0)).toBe(true);
        root.dispose();
      }
    } finally { fit.mockRestore(); }
  });

  it.each([568, 640, 667, 844])('fits three touch targets in one landscape row at %i pixels', width => {
    const root = new UiRoot({ scale: 2 });
    root.resize(width, 320);
    root.mount(studioWorkspaceToolbar({ ...options(), compact: true, readOnly: false }));
    root.arrange();
    for (const id of ['studio-workspace-view', 'studio-workspace-commands', 'studio-workspace-layouts']) {
      const element = root.entries().find(entry => entry.element.id === id)!.element;
      expect(element.clip).toEqual(element.rect);
      // The button is compact; the room around it that a finger may miss it by makes up the rest of 44.
      expect(element.rect.height).toBeGreaterThanOrEqual(18); expect(root.input.touchReach * root.scale).toBeGreaterThanOrEqual(44);
      expect(element.rect.y + element.rect.height).toBeLessThanOrEqual(40);
    }
    root.dispose();
  });

  it('fits the compact layout menu inside 320x568 without a stuck Ctrl+K tooltip', () => {
    const root = new UiRoot({ scale: 2 });
    root.resize(320, 568);
    root.mount(studioWorkspaceToolbar({ ...options(), compact: true, readOnly: false }));
    root.arrange();
    const commands = root.entries().find(e => e.element.id === 'studio-workspace-commands')!.element;
    expect(commands.parent?.kind).not.toBe('tooltip');
    const layoutBtn = root.entries().find(e => e.element.id === 'studio-workspace-layouts')!.element;
    const pt = { x: layoutBtn.rect.x + layoutBtn.rect.width / 2, y: layoutBtn.rect.y + layoutBtn.rect.height / 2 };
    root.pointer({ type: 'down', point: pt, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0 });
    root.pointer({ type: 'up', point: pt, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0 });
    root.arrange();
    const menu = root.entries().find(e => e.element.id === 'studio-workspace-layout-menu')!.element;
    expect(menu.visible).toBe(true);
    expect(menu.rect.width).toBeLessThanOrEqual(160);
    const reset = root.entries().find(e => e.element.label === 'Reset workspace layout')!.element;
    expect(reset.clip).toEqual(reset.rect);
    root.dispose();
  });

  it('wraps narrow studioActionBar buttons instead of crushing labels to ellipsis', () => {
    const root = new UiRoot({ scale: 1 });
    root.resize(64, 120);
    const a = ui.button({ label: '+Item' });
    const b = ui.button({ label: '+Recipe' });
    root.mount(studioActionBar([a, b]));
    root.arrange();
    expect(b.rect.y).toBeGreaterThan(a.rect.y);
    expect(a.rect.width).toBeGreaterThan(pixelUi.measurePixelText('+Item', 1, 'bold'));
    expect(b.rect.width).toBeGreaterThan(pixelUi.measurePixelText('+Recipe', 1, 'bold'));
    root.dispose();
  });

  it('lets keyboard users select the inspector and activate every layout action', () => {
    const callbacks = options(); const root = new UiRoot({ scale: 2 }); root.resize(720, 540);
    root.mount(studioWorkspaceToolbar(callbacks)); root.arrange();
    const select = root.entries().find(({ element }) => element.id === 'studio-workspace-view')!.element;
    root.focus.set(select); root.key({ key: 'ArrowDown' }); root.arrange(); root.key({ key: 'ArrowDown' }); root.key({ key: 'ArrowDown' }); root.key({ key: 'Enter' });
    expect(callbacks.onView).toHaveBeenCalledWith('inspector');
    root.arrange();
    const layouts = root.entries().find(({ element }) => element.id === 'studio-workspace-layouts')!.element;
    for (const [label, callback] of [['Split workspace', callbacks.onSplit], ['Save named layout', callbacks.onSave], ['Restore named layout', callbacks.onRestore], ['Reset workspace layout', callbacks.onReset]] as const) {
      root.focus.set(layouts); root.key({ key: 'Enter' }); root.arrange();
      expect(root.entries().map(({ element }) => element.label), `layout menu opening for ${label}`).toContain(label);
      root.focus.set(root.entries().find(({ element }) => element.label === label)!.element); root.key({ key: 'Enter' });
      expect(callback).toHaveBeenCalledOnce();
      root.arrange();
    }
    root.dispose();
  });

  it('keeps a verified-map region warning visible beside reachable workspace controls', () => {
    const root = new UiRoot({ scale: 2 }); root.resize(720, 540);
    root.mount(studioWorkspaceToolbar({ ...options(), notice: 'Live map objects could not load. Retrying…' })); root.arrange();
    const warning = root.entries().find(({ element }) => element.id === 'studio-map-warning')!.element;
    expect(warning.props['text']).toBe('Live map objects could not load. Retrying…');
    expect(warning.clip).toEqual(warning.rect);
    expect(warning.rect.y).toBeGreaterThan(root.entries().find(({ element }) => element.id === 'studio-workspace-view')!.element.rect.y);
    root.dispose();
  });

  it.each(['controls', 'inspector', 'none'] as const)('shows the requested narrow view %s', view => {
    const root = new UiRoot({ scale: 2 }); root.resize(720, 540);
    root.mount(ui.workbench({ navigation: [], activeDrawer: view,
      workspace: ui.stack({ width: 'grow', height: 'grow' }),
      controls: { title: 'Library', width: uiFixed(248), minWidth: uiFixed(248), maxWidth: uiFixed(480), visible: view === 'controls', content: ui.button({ label: 'Publish' }) },
      inspector: { title: 'Inspector', visible: view === 'inspector', content: ui.input({ label: 'Name' }) },
    })); root.arrange();
    const drawers = root.entries().filter(({ element }) => element.kind === 'workbench-drawer' && element.visible);
    expect(drawers).toHaveLength(view === 'none' ? 0 : 1);
    if (view !== 'none') expect(drawers[0]!.element.id).toBe(`workbench.${view}`);
    expect(root.entries().find(({ element }) => element.id === 'workbench.workspace.content')!.element.rect.width).toBe(320);
    root.dispose();
  });
});

it('preserves an editing area and reveals the current route on a short rail', () => {
  const root = new UiRoot({ scale: 2 });
  root.resize(720, 540);
  root.mount(ui.workbench({
    navigation: Array.from({ length: 20 }, (_, i) => ({ id: String(i), label: 'Tool ' + i,
      selected: i === 16, icon: { lucide: 'undo' as const }, onPress: vi.fn() })),
    minWorkspaceWidth: uiFixed(160), activeDrawer: 'controls', workspace: ui.text('Preview'),
    controls: { title: '', content: ui.text('Library') },
    inspector: { title: 'Inspector', content: ui.text('Details') },
  }));
  root.arrange();
  const find = (id: string) => root.entries().find(entry => entry.element.id === 'workbench.' + id)?.element;
  expect(find('inspector')?.visible).toBeFalsy();
  expect(find('controls')?.visible).toBe(true);
  const selected = find('nav.16')!;
  expect(selected.clip).toEqual(selected.rect);
  root.resize(1440, 900); root.arrange();
  expect(find('inspector')?.visible).toBe(true);
  root.dispose();
});

it('swipes a short library to publication without activating the touched button', () => {
  const root = new UiRoot({ scale: 2 });
  root.resize(250, 264);
  const create = vi.fn();
  const action = ui.button({ label: 'Create', onPress: create });
  const publish = ui.button({ label: 'Publish' });
  const drawer = studioDrawerContent(studioLibraryDrawer([action], ui.flex({}), [publish]), true);
  root.tree.setProps({ touchScroll: true });
  root.mount(drawer);
  root.arrange();
  expect(action.clip).toEqual(action.rect);
  expect(publish.clip.height).toBe(0);
  const touch = (type: 'down' | 'move' | 'up', y: number) => root.pointer({
    type, point: { x: 20, y }, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0,
  });
  touch('down', 12);
  touch('move', -160);
  touch('up', -160);
  root.arrange();
  expect(create).not.toHaveBeenCalled();
  expect(publish.clip).toEqual(publish.rect);
  root.dispose();
});

it('keeps mobile operation filters and results in one touch scroll area', () => {
  const root = new UiRoot({ scale: 2 });
  root.resize(240, 280);
  root.tree.setProps({ touchScroll: true });
  const find = vi.fn();
  const button = ui.button({ label: 'Find members', onPress: find });
  const controls = ui.flex({ width: 'grow' }, [button]);
  const result = ui.button({ label: 'Ada Orchard' });
  const workspace = ui.scrollArea({ width: 'grow', height: 'grow' }, [
    ui.flex({ height: uiFixed(128), shrink: 0 }), result,
  ]);
  const surface = studioStackOperationControls({ kit: { controls, workspace } });
  expect(surface.kit?.controls).toBeUndefined();
  root.mount(surface.kit!.workspace!);
  root.arrange();
  expect(button.clip).toEqual(button.rect);
  expect(result.clip.height).toBeLessThan(result.rect.height);
  const touch = (type: 'down' | 'move' | 'up', y: number) => root.pointer({
    type, point: { x: 10, y }, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0,
  });
  touch('down', 10);
  touch('move', -60);
  touch('up', -60);
  root.arrange();
  expect(find).not.toHaveBeenCalled();
  expect(result.clip).toEqual(result.rect);
  expect(result.clip.width).toBeGreaterThan(0);
  root.dispose();
});
