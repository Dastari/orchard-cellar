import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { UiRoot, ui, uiFixed, type CanvasTextEditor } from '@orchard/ui/studio';
import { MockAdminObjectsApi } from '../admin/objects-api.js';
import { buildAudioCanvasTool } from './audio/canvas.js';
import { kitElement, kitElements, pressKit, chooseKit } from './kit-test-driver.js';
import { MembershipManagerModel } from './membership/model.js';
import { PlayerManagerModel } from './players/model.js';
import { StudioShellController } from '../shell/controller.js';
import type { StudioLiveAdapter } from '../shell/studio-connection.js';
import type { StudioToolRoute } from '../shell/tool-registry.js';
import { buildOperateObserveCanvasTool } from './operate-canvas.js';
const IDS = ['players', 'playbooks', 'containers', 'objects', 'npcs', 'world', 'membership', 'observe'] as const;
function context(controller: StudioShellController, id: typeof IDS[number]) {
  const tool = controller.tools.tools().find(candidate => candidate.id === id)!;
  const route: StudioToolRoute = { path: tool.routes[0]!, tool, access: 'write' };
  const bounds = { x: 390, y: 40, width: 530, height: 620 };
  return { bounds, controlsBounds: { x: 100, y: 40, width: 270, height: 620 }, workspaceBounds: bounds, route, controller, invalidate: () => undefined };
}
describe('Operate and Observe kit tools', () => {
  const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));
  function fixture(id: typeof IDS[number]) {
    const controller = new StudioShellController(async () => { throw new Error('offline'); });
    controller.session.connected({ identity: 'test-owner', role: 'owner', contentRevision: null, mapRevision: null });
    const options = context(controller, id);
    const render = () => buildOperateObserveCanvasTool(options);
    const node = (key: string) => kitElement(render(), key);
    const enter = (key: string, value: string) => (node(key)!.props['editor'] as CanvasTextEditor).setValue(value);
    const press = async (key: string) => { pressKit(render(), key); await settle(); };
    render();
    return { options, render, node, enter, press };
  }

  it('searches the bounded object area and clears both selection and previews', async () => {
    const { enter, press, node, options } = fixture('objects');
    await settle();
    enter('objects-query', 'furnace');
    await press('objects-refresh');
    expect(node('objects-count')?.label).toContain('1 loaded');
    await press('objects-results-table:rows');
    expect(node('objects-targets')?.label).toContain('11');
    enter('objects-reason', 'Repair reported furnace');
    await press('objects-preview-repair');
    expect(node('objects-preview-11')?.label).toContain('repair entity');
    expect(node('objects-commit')?.disabled).toBe(false);
    options.route = { ...options.route, access: 'read_only' };
    expect(node('objects-commit')?.disabled).toBe(true);
    await press('objects-clear');
    expect(options.controller.selection.current().kind).toBe('none');
    expect(node('objects-commit')).toBeUndefined();
    enter('objects-query', 'missing');
    await press('objects-refresh');
    expect(node('objects-results-table:empty')).toBeDefined();
  });

  it('appends a second object page only for the active search', async () => {
    const list = MockAdminObjectsApi.prototype.listEntities;
    const pages = vi.spyOn(MockAdminObjectsApi.prototype, 'listEntities')
      .mockImplementation(function (this: MockAdminObjectsApi, query) {
        return list.call(this, { ...query, limit: 1 });
      });
    try {
      const { enter, press, node } = fixture('objects');
      await settle();
      expect(node('objects-count')?.label).toContain('1 loaded');
      enter('objects-query', 'chest');
      expect(node('objects-more')?.disabled).toBe(true);
      enter('objects-query', '');
      await press('objects-more');
      expect(node('objects-count')?.label).toContain('2 loaded');
      await press('objects-more');
      expect(node('objects-count')?.label).toContain('3 loaded');
      expect(node('objects-more')).toBeUndefined();
    } finally { pages.mockRestore(); }
  });

  it('previews a level for a chosen skill track, and says in words why one is refused', async () => {
    const preview = vi.spyOn(PlayerManagerModel.prototype, 'preview');
    try {
      const { enter, press, node, render, options } = fixture('players');
      await press('players-find');
      await press('players-results-table:rows');
      chooseKit(render(), 'players-tab', 'skills');
      chooseKit(render(), 'players-action-track', 'magic');
      enter('players-reason', 'Spell test for 0.102.0');
      enter('players-action-level', '30');
      await press('players-preview-set_skill_level');
      expect(preview).toHaveBeenLastCalledWith({ operation: 'set_skill_level', track: 'magic', level: 30 });
      expect(node('players-preview')?.label).toContain('set skill level');
      // Only the track that changes is listed: the others would push the commit button far down.
      expect(node('players-preview')?.label).toContain('[] → [{"id":"magic","level":30}]');
      const push = vi.spyOn(options.controller.notifications, 'push');
      preview.mockRejectedValueOnce(new Error('admin_skill_points_spent'));
      enter('players-action-level', '0');
      await press('players-preview-set_skill_level');
      expect(push).toHaveBeenCalledWith('error', 'Preview skill level failed',
        'This character has spent more points than that level gives. Reset the skill tree first.');
    } finally { preview.mockRestore(); }
  });

  it('shows a plain message for short reasons and renders skill tracks as a table instead of JSON (BUG-166)', async () => {
    const { enter, press, node, render, options } = fixture('players');
    await press('players-find');
    await press('players-results-table:rows');
    chooseKit(render(), 'players-tab', 'skills');

    const detail = node('players-tab-detail')?.label ?? '';
    expect(detail).not.toContain('[{');
    expect(detail).not.toContain('TRACKS');
    const skillsTable = node('players-skills-table');
    expect(skillsTable).toBeDefined();
    const skillRowsText = kitElements(render()).map(element => element.label).join('\n');
    expect(skillRowsText).toContain('Farming');
    expect(skillRowsText).toContain('Mining');

    const push = vi.spyOn(options.controller.notifications, 'push');
    enter('players-reason', 'test');
    await press('players-preview-set_skill_level');
    expect(push).toHaveBeenCalledWith('error', 'Preview skill level failed', 'Give a reason of at least 8 characters.');
  });

  it.each([160, 300])('keeps operator actions within a %i px drawer', async width => {
    for (const [id, select] of [
      ['objects', 'objects-results-table:rows'], ['membership', 'membership-results-table:rows'],
      ['containers', 'containers-inspect'], ['world', 'world-validate'], ['players', 'players-find'],
      ['observe', null], ['playbooks', null],
    ] as const) {
      const { render, press } = fixture(id);
      await settle();
      if (select) await press(select);
      if (id === 'players') await press('players-results-table:rows');
      const { controls, inspector } = render().kit!;
      for (const panel of [controls, inspector]) {
        if (!panel) continue;
        const root = new UiRoot({ scale: 1 });
        root.resize(width, 480);
        root.mount(ui.scrollArea({ width: 'grow', height: 'grow' }, [panel]));
        root.arrange();
        const buttons = root.entries().filter(({ element }) => element.kind === 'button');
        expect(buttons.length, id).toBeGreaterThan(0);
        for (const { element } of buttons) {
          expect(element.rect.width, element.id).toBeGreaterThan(0);
          expect(element.rect.x + element.rect.width, element.id).toBeLessThanOrEqual(width);
        }
        root.dispose();
      }
    }
  });

  it('requires the inspected entity and reviewed reason for container commits', async () => {
    const { enter, press, node } = fixture('containers');
    await press('containers-inspect');
    enter('containers-reason', 'Inspect damaged chest');
    await press('containers-preview-despawn');
    expect(node('containers-preview')?.label).toContain('despawn entity');
    expect(node('containers-commit')?.disabled).toBe(false);
    enter('containers-reason', 'Different reason');
    expect(node('containers-commit')?.disabled).toBe(true);
    enter('containers-entity', '11');
    expect(node('containers-preview-repair')?.disabled).toBe(true);
  });

  it('presents the live switch only to an owner and follows the world setting', async () => {
    const { options, node, press } = fixture('world');
    const setDeveloperMode = vi.fn(async () => {});
    let enabled = false;
    expect(node('world-developer-mode')).toBeUndefined();
    vi.spyOn(options.controller, 'liveAdapter').mockReturnValue({
      view: () => ({ developerMode: enabled }), setDeveloperMode,
    } as unknown as StudioLiveAdapter);
    await press('world-developer-mode');
    expect(setDeveloperMode).toHaveBeenLastCalledWith(true);
    enabled = true;
    await press('world-developer-mode');
    expect(setDeveloperMode).toHaveBeenLastCalledWith(false);
    options.controller.session.connected({ identity: 'test-admin', role: 'admin', contentRevision: null, mapRevision: null });
    expect(node('world-developer-mode')).toBeUndefined();
  });

  it('requires every safe world repair and leaves unsafe issues out', async () => {
    const { press, node } = fixture('world');
    await settle();
    await press('world-validate');
    expect(node('world-selection')?.label).toContain('1 of 1');
    await press('world-issues-table:rows');
    expect(node('world-preview-repair')?.disabled).toBe(true);
    await press('world-issues-table:rows');
    expect(node('world-preview-repair')?.disabled).toBe(false);
  });

  it('filters loaded observations without discarding the snapshot', async () => {
    const { enter, node } = fixture('observe');
    await settle();
    enter('observe-filter', 'absent');
    expect(node('observe-presence-table:empty')?.label).toContain('No matching');
    enter('observe-filter', 'BRAMBLE');
    expect(node('observe-presence-table:rows')).toBeDefined();
  });

  it('locks the chosen refund through preview and identifies the commit step', async () => {
    const { render, enter, node, press } = fixture('playbooks');
    chooseKit(render(), 'playbooks-kind', 'lost');
    enter('playbooks-item', 'apple');
    enter('playbooks-quantity', '0');
    await press('playbooks-start');
    expect(node('playbooks-next')).toBeUndefined();
    enter('playbooks-quantity', '3');
    await press('playbooks-start');
    expect(node('playbooks-target')?.label).toContain('3 × apple');
    expect(node('playbooks-kind')).toBeUndefined();
    await press('playbooks-next');
    await press('playbooks-next');
    expect(node('playbooks-next')?.label).toBe('Commit');
    await press('playbooks-reset');
    expect(node('playbooks-next')).toBeUndefined();
  });

  it.each([320, 900])('recovers an empty audio search at %i px', width => {
    const { options } = fixture('observe');
    const render = () => buildAudioCanvasTool({ ...options, bounds: { ...options.bounds, width } });
    const query = kitElement(render(), 'audio-query')!.props['editor'] as CanvasTextEditor;
    query.setValue('missing sound name');
    pressKit(render(), 'audio-reset');
    expect(query.snapshot().value).toBe('');
    const root = new UiRoot({ scale: 1 });
    root.resize(width, 440);
    root.mount(render().kit!.workspace!);
    root.arrange();
    for (const id of ['audio-query', 'audio-category', 'audio-sfx', 'audio-stop']) {
      const bounds = root.entries().find(entry => entry.element.id === id)!.element.rect;
      expect(bounds.width).toBeGreaterThan(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(440);
    }
    root.dispose();
  });

  it('previews the entered item and quantity, and rejects invalid numeric input before requesting a preview',async()=>{
    const controller=new StudioShellController(async()=>{throw new Error('offline');});
    controller.session.connected({identity:'test-owner',role:'owner',contentRevision:null,mapRevision:null});
    const options=context(controller,'players');let surface=buildOperateObserveCanvasTool(options);
    const settle=()=>new Promise<void>(resolve=>setTimeout(resolve,0));
    pressKit(surface,'players-find');await settle();surface=buildOperateObserveCanvasTool(options);
    pressKit(surface,'players-results-table:rows');await settle();surface=buildOperateObserveCanvasTool(options);
    chooseKit(surface,'players-tab','inventory');surface=buildOperateObserveCanvasTool(options);
    const field=(id:string)=>kitElements(surface).find(node=>node.id===id)!.props['editor'] as CanvasTextEditor;
    field('players-reason').setValue('Investigating a reported missing stack');
    field('players-action-itemKind').setValue('apple');field('players-action-quantity').setValue('7');
    const preview=vi.spyOn(PlayerManagerModel.prototype,'preview');
    try {
      pressKit(surface,'players-preview-give_items');await settle();
      expect(preview).toHaveBeenCalledWith({operation:'give_items',stacks:[{itemKind:'apple',quantity:7}]});
      preview.mockClear();field('players-action-quantity').setValue('not a number');
      pressKit(surface,'players-preview-give_items');await settle();expect(preview).not.toHaveBeenCalled();
    }finally{preview.mockRestore();}
  });
  it('grants and revokes the selected domain through kit Membership controls', async () => {
    const controller = new StudioShellController(async () => { throw new Error('offline'); });
    controller.session.connected({ identity: 'test-owner', role: 'owner', contentRevision: null, mapRevision: null });
    const options = context(controller, 'membership');
    const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));
    buildOperateObserveCanvasTool(options); await settle();
    let surface = buildOperateObserveCanvasTool(options);
    const query = kitElements(surface).find(node => node.id === 'membership-query')!.props['editor'] as CanvasTextEditor;
    query.setValue('bea'); pressKit(surface, 'membership-find'); await settle();
    surface = buildOperateObserveCanvasTool(options); pressKit(surface, 'membership-results-table:rows');
    surface = buildOperateObserveCanvasTool(options);
    const reason = kitElements(surface).find(node => node.id === 'membership-reason')!.props['editor'] as CanvasTextEditor;
    reason.setValue('Delegate object authoring');
    chooseKit(surface, 'membership-scope', 'objects');
    surface = buildOperateObserveCanvasTool(options);
    const preview = vi.spyOn(MembershipManagerModel.prototype, 'preview');
    const commit = vi.spyOn(MembershipManagerModel.prototype, 'commit');
    try {
      pressKit(surface, 'membership-grant-scope'); await settle();
      expect(preview).toHaveBeenLastCalledWith({ operation: 'set_scope', scope: 'objects', granted: true });
      surface = buildOperateObserveCanvasTool(options); pressKit(surface, 'membership-commit'); await settle();
      expect(commit).toHaveBeenCalledOnce();
      surface = buildOperateObserveCanvasTool(options);
      expect(kitElements(surface).find(node => node.id === 'membership-current-scopes')?.label).toContain('objects');
      pressKit(surface, 'membership-revoke-scope'); await settle();
      expect(preview).toHaveBeenLastCalledWith({ operation: 'set_scope', scope: 'objects', granted: false });
      surface = buildOperateObserveCanvasTool(options); pressKit(surface, 'membership-commit'); await settle();
      surface = buildOperateObserveCanvasTool(options);
      expect(kitElements(surface).find(node => node.id === 'membership-current-scopes')?.label).toBe('SCOPES: None');
    } finally { preview.mockRestore(); commit.mockRestore(); }
  });
  it.each(IDS)('%s composes real kit controls and virtual tables without legacy nodes', id => {
    const controller = new StudioShellController(async () => { throw new Error('not_connected'); });
    const surface = buildOperateObserveCanvasTool(context(controller,id));

    const root = new UiRoot({ scale:1 }); root.resize(900,620);
    root.mount(ui.flex({direction:'row',width:'grow',height:'grow',gap:8},[
      ui.scrollArea({width:uiFixed(250),height:'grow'},[surface.kit!.controls!]),surface.kit!.workspace!,
    ])); root.arrange();
    const elements=root.entries().map(({element})=>element);
    const tables=elements.filter(element=>element.kind==='table');
    if(id==='containers') expect(elements.some(element=>element.label==='Inspect a container to load its slots')).toBe(true);
    else expect(tables.length > 0 || elements.some(element => element.id.endsWith(':empty'))).toBe(true);
    for(const table of tables) expect(table.props['mode']).toBe('virtual');
    expect(elements.filter(element=>element.focusable).length).toBeGreaterThan(0);
    expect(elements.length).toBeLessThan(1000);
    expect(elements.some(element=>element.kind==='text'&&element.label.length>0)).toBe(true);
    root.dispose();
  });
  it('routes keyboard table selection into the retained object model', async () => {
    const controller=new StudioShellController(async()=>{throw new Error('not_connected');}), options=context(controller,'objects');
    buildOperateObserveCanvasTool(options); await new Promise<void>(resolve=>setTimeout(resolve,0));
    const surface=buildOperateObserveCanvasTool(options), root=new UiRoot({scale:1});root.resize(700,620);root.mount(surface.kit!.workspace!);root.arrange();
    const list=root.entries().find(({element})=>element.id==='objects-results-table:rows')!.element;
    const first=root.entries().find(({element})=>element.kind==='list-row')!.element.label;
    root.focus.set(list);root.key({key:'Enter'});expect(controller.selection.current()).toMatchObject({kind:'entity',id:first});root.dispose();
  });
  it('uses kit table and input factories with no DOM or old rendering boundary', () => {
    const source=readFileSync(new URL('./operate-canvas.ts',import.meta.url),'utf8');
    expect(source).not.toMatch(/document\.|createElement|HTMLElement|HTMLInputElement|SVGElement|innerHTML|SurfaceComposer|StudioCanvasShellNode|layoutStudioCanvasTable/u);
    expect(source).toContain('kit.table<OperateRow>');expect(source).toContain('kit.input(');expect(source).not.toMatch(/layoutUi/u);
  });
});
