import { CanvasNotifications } from './canvas-notifications.js';
import { StudioNotifications } from './notifications.js';
import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRows, contentDefinitionRowsHash } from '@orchard/sim';
import { UiRoot, type CanvasTextEditor } from '@orchard/ui/studio';
import { Identity, Timestamp } from 'spacetimedb';
import { buildItemsCanvasTool } from '../tools/items/canvas.js';
import { kitElements, pressKit, chooseKit } from '../tools/kit-test-driver.js';
import { StudioShellController } from './controller.js';
import type { StudioLiveAdapter } from './studio-connection.js';

function verifiedContent(revision: bigint) {
  const source = bootstrapContentRows();
  const metadata = { updatedBy: Identity.fromString('01'.repeat(32)), updatedAt: new Timestamp(0n) };
  return {
    contentRevision: revision,
    contentHead: {
      packId: 'live', revision, contentHash: contentDefinitionRowsHash(source),
      definitionCount: source.length, engineVersion: 1, clientMutationId: 'items.canvas.test', ...metadata,
    },
    contentDefinitions: source.map((row) => ({
      ...row, json: String(row.json), slug: row.id.split(':')[1]!, revision,
      hash: contentDefinitionRowsHash([row]), ...metadata,
    })),
  };
}

describe('Canvas publication feedback', () => {
  it('keeps a rejected Items draft ready for retry and shows the reason', async ({ onTestFinished }) => {
    // Simulate a working browser store so dismissing a rejection cannot uncover
    // an unrelated storage warning from the headless test environment.
    const saved = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => { saved.set(key, value); },
      removeItem: (key: string) => { saved.delete(key); },
    });
    onTestFinished(() => { vi.unstubAllGlobals(); });
    let content = verifiedContent(1n);
    let changed = (): void => undefined;
    const publish = vi.fn(async () => undefined).mockRejectedValueOnce(new Error('local_items_fixture_publish_disabled'));
    const adapter: StudioLiveAdapter = {
      view: () => ({ connected: true, synchronizing: false, identity: '01'.repeat(32), role: 'owner',
        ...content, mapRevision: null, mapDocument: null, publishingMap: false, worldMutating: false,
        error: null, rows: { placeables: [], npcs: [], homesteads: [], players: [] } }),
      connect: () => changed(), disconnect: vi.fn(),
      publishContentChangeSet: publish, restoreContentRevision: vi.fn(),
    };
    const controller = new StudioShellController(async (_environment, onChanged) => {
      changed = onChanged; return adapter;
    });
    controller.chooseEnvironment('local');
    await controller.connectExplicit();
    controller.navigate('/author/items');
    const bounds = { x: 286, y: 30, width: 760, height: 520 };
    const build = () => buildItemsCanvasTool({ bounds, controlsBounds: { ...bounds, width: 260 },
      workspaceBounds: bounds, route: controller.activeRoute(), controller, invalidate: vi.fn() });
    let surface = build();
    const control = (suffix: string) => kitElements(surface).find(node => node.id.endsWith('items:' + suffix))!;
    const press = (suffix: string) => pressKit(surface, control(suffix).id);
    chooseKit(surface, control('tabs:mode').id, 'JSON');
    surface = build();
    const editor = control('definition-json').props['editor'] as CanvasTextEditor;
    editor.setValue(JSON.stringify({ ...JSON.parse(editor.snapshot().value), displayName: 'Apple fixture' }));
    press('apply-json');
    content = verifiedContent(2n);
    changed();
    surface = build();
    press('rebase');
    surface = build();
    press('publish');
    await vi.waitFor(() => expect(controller.notifications.latest()?.detail).toContain('local_items_fixture_publish_disabled'));
    expect(publish).toHaveBeenCalledOnce();
    surface = build();
    expect(control('status').props['text']).toContain('HEAD 2 · 1 CHANGES · 0 ERRORS');
    expect(control('publish').disabled).toBe(false);
    const root = new UiRoot({ scale: 2 });
    root.resize(1280, 800);
    const notices = new CanvasNotifications();
    expect(notices.sync(root, controller.notifications)).toContain('Content publish failed');
    root.arrange();
    const toast = notices.persistent!;
    expect(toast.label).toContain('local_items_fixture_publish_disabled');
    expect(toast.label).toContain('Review your draft');
    expect(controller.notifications.latest()?.detail).toBe('local_items_fixture_publish_disabled');
    expect(toast.clip.height).toBeGreaterThan(0);
    notices.sync(root, controller.notifications);
    expect(notices.persistent).toBe(toast);
    const dismiss = root.entries().find(({ element }) => element.label === 'Dismiss')!.element;
    root.focus.set(dismiss);
    root.key({ key: 'Enter' });
    expect(notices.sync(root, controller.notifications)).toBe('');
    expect(control('publish').disabled).toBe(false);
    press('publish');
    await vi.waitFor(() => expect(controller.notifications.latest()?.title).toBe('Content publish submitted'));
    expect(notices.sync(root, controller.notifications)).toContain('Waiting for the verified live head');
    expect(publish).toHaveBeenCalledTimes(2);
    surface = build();
    expect(control('status').props['text']).toContain('1 CHANGES');
    root.dispose();
  });

  it('restores conflicts after a newer success is dismissed or the shell rebuilds', () => {
    const store = new StudioNotifications();
    const notices = new CanvasNotifications();
    const root = new UiRoot({ scale: 2 });
    root.resize(1280, 800);
    store.conflict('content', '1', '2');
    expect(notices.sync(root, store)).toContain('Review the diff');
    const saved = store.push('success', 'Canvas layout saved', 'Editing');
    expect(notices.sync(root, store)).toContain('Canvas layout saved');
    expect(notices.persistent).toBeUndefined();
    store.dismiss(saved.id);
    notices.sync(root, store);
    notices.persistent!.dispose();
    expect(notices.sync(root, store)).toContain('Content head conflict');
    expect(root.tree.children).toHaveLength(1);
    root.dispose();
  });
});
