import { expect, it } from 'vitest';
import type { CanvasTextEditor } from '@orchard/ui/studio';
import { StudioShellController } from '../../shell/controller.js';
import { kitElement, kitElements, pressKit } from '../kit-test-driver.js';
import { buildTilesCanvasTool } from './canvas.js';

it('protects unapplied JSON and requires confirmation before discarding the draft', () => {
  const controller = new StudioShellController(async () => { throw new Error('offline'); }, null);
  controller.navigate('/build/tiles');
  const bounds = { x: 0, y: 0, width: 840, height: 640 };
  const render = () => buildTilesCanvasTool({ controller, route: controller.activeRoute(), bounds,
    controlsBounds: bounds, workspaceBounds: bounds, inspectorBounds: bounds, invalidate: () => {} });
  pressKit(render(), 'tiles-tabs:tab:auditions');
  const frames = render();
  const first = kitElements(frames).find(node => node.id.startsWith('tiles-audition-edge:'))!;
  pressKit(frames, first.id);
  expect(kitElement(render(), 'tiles-role-frame')).toBeDefined();
  pressKit(render(), 'tiles-tabs:tab:json');
  const editor = kitElement(render(), 'tiles-json')!.props['editor'] as CanvasTextEditor;
  const original = editor.snapshot().value;
  editor.setValue('{');
  for (const id of ['tiles-publish', 'tiles-family', 'tiles-datum-up', 'tiles-role-frame']) {
    expect(kitElement(render(), id)?.disabled).toBe(true);
  }
  pressKit(render(), 'tiles-discard');
  pressKit(render(), 'tiles-keep');
  expect(editor.snapshot().value).toBe('{');
  pressKit(render(), 'tiles-discard');
  pressKit(render(), 'tiles-discard');
  expect(editor.snapshot().value).toBe(original);
});

it('renders topology fixture cards as full-height button frames with a picture for donut_hole (BUG-158)', () => {
  const controller = new StudioShellController(async () => { throw new Error('offline'); }, null);
  controller.navigate('/build/tiles');
  const bounds = { x: 0, y: 0, width: 840, height: 640 };
  const surface = buildTilesCanvasTool({
    controller,
    route: controller.activeRoute(),
    bounds,
    controlsBounds: bounds,
    workspaceBounds: bounds,
    inspectorBounds: bounds,
    invalidate: () => {},
  });
  const donutCard = kitElement(surface, 'tiles-fixture-donut_hole');
  expect(donutCard).toBeDefined();
  expect(donutCard?.props['row']).toBe(true);
  expect(donutCard?.props['buttonSurface']).toBeUndefined();
  const stack = donutCard?.children[0]?.children[0];
  expect(stack?.children.length).toBeGreaterThan(0);
});
