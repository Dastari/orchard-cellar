import { CanvasTextEditor, ui, uiFixed, UI_STUDIO_TOP, type UiElement, type UiStudioPictureSource } from '@orchard/ui/studio';
import type { StudioFrameApp } from './app.js';
import { everybody } from './people-session.js';
import { studioTools as allTools } from './tools.js';
import { gameCanOpen } from './embedded-tools.js';
import { HOUSE_PICTURE } from './houses.js';
import { JOB_SAMPLES, MAP_JOBS, PAINT_SETS } from './sets.js';

interface Found { readonly name: string; readonly words: string; readonly kind: string; readonly picture?: UiStudioPictureSource; readonly go: () => void }
/** In the game only the pages it has. */
const studioTools = (app: StudioFrameApp) => allTools(app).filter(({ path }) => gameCanOpen(app, path));
/** "Find or do anything": jobs, things, places and tools by their plain names, each with its picture. */
export class StudioFinder {
  open = false; /** Only the tools, all of them. */ #tools = false; #at = 0; #editor: CanvasTextEditor;
  constructor(readonly app: StudioFrameApp) { this.#editor = new CanvasTextEditor({ maxLength: 60, onChange: () => { this.#at = 0; app.refresh(); } }); }
  show(value: string, tools = false): void { if (this.app.map === null) return; this.#tools = tools; this.#editor = new CanvasTextEditor({ value, maxLength: 60, onChange: () => { this.#at = 0; this.app.refresh(); } }); this.#at = 0; this.open = true; this.app.refresh(); setTimeout(() => { this.app.root.arrange(); const field = this.app.root.entries().find(({ element }) => element.props['editor'] === this.#editor)?.element; if (field) this.app.root.focus.set(field, 'pointer'); }, 0); }
  close(): void { if (!this.open) return; this.open = false; this.app.refresh(); }
  toggle(): void { if (this.open) this.close(); else this.show(''); }
  key(key: string): boolean {
    if (key === 'Escape') { this.close(); return true; }
    if (key === 'ArrowDown' || key === 'ArrowUp') { this.#at = Math.max(0, Math.min(this.#found().length - 1, this.#at + (key === 'ArrowDown' ? 1 : -1))); this.app.refresh(); return true; }
    if (key === 'Enter') { const found = this.#found()[this.#at]; if (found) { this.close(); found.go(); } return true; } return false;
  }
  #open(): Found[] {
    const { app } = this, map = app.map!;
    return [{ name: 'Main island', words: 'Paint the land, put things down, go live', kind: 'Open', picture: () => app.pictures.terrain(JOB_SAMPLES.ground!), go: () => app.go('map') },
      ...studioTools(app).map((tool): Found => ({ name: tool.name, words: tool.words, kind: 'Open', picture: tool.picture(app), go: () => { if (tool.name === 'Items') app.go('items'); else if (tool.name === 'Talk') app.go('talk'); else if (tool.name === 'People') app.go('people'); else if (tool.name === 'Quests') app.go('quests'); else if (tool.name === 'Names') app.go('names'); else if (tool.name === 'Rooms') app.go('rooms'); else app.goTo(tool.path); } })),
      { name: 'Maps before', words: 'What was live, and the way back', kind: 'Open', picture: { icon: 'turn' }, go: () => { app.go('map'); if (map.panel !== 'before') map.togglePanel('before'); } }];
  }
  #all(): Found[] {
    if (this.#tools) return this.#open();
    const { app } = this, { pictures } = app, map = app.map!, { session } = map, waits = (app.content ? app.content.session?.changes ?? [] : session.changes).length, open = (act: () => void) => () => { app.go('map'); act(); };
    return [
      ...PAINT_SETS.map((set): Found => ({ name: set.name, words: set.words === set.name ? 'Ground, plants and cliffs of this land' : set.words, kind: 'Paint', picture: () => pictures.terrain(set.sample), go: open(() => session.chooseSet(set.id)) })),
      ...MAP_JOBS.map((job): Found => ({ name: job.name, words: job.words, kind: 'Job', picture: () => { const sample = JOB_SAMPLES[job.id]; return sample ? pictures.terrain(sample) : job.id === 'houses' ? pictures.frame(HOUSE_PICTURE.asset, 'base', HOUSE_PICTURE.frame) : { icon: job.id === 'check' ? 'warn' : 'search' }; }, go: open(() => map.job(job.id)) })),
      { name: 'Undo', words: (app.content ? app.content.session?.undoName : session.undoName) ?? 'Nothing to take back', kind: 'Do', picture: { glyph: 'undo' }, go: () => { if (app.content) app.content.session?.undo(); else session.undo(); } }, { name: 'Publish', words: waits === 0 ? 'Nothing waits' : waits === 1 ? '1 change waits' : `${waits} changes wait`, kind: 'Do', picture: { icon: 'load' }, go: app.content ? () => app.content?.toggle('publish') : open(() => map.togglePanel('publish')) },
      { name: 'Layers', words: 'Show, hide and lock', kind: 'Do', picture: { glyph: 'layers' }, go: open(() => map.togglePanel('layers')) },
      ...this.#open(),
      ...map.places().map((place): Found => ({ name: place.name, words: 'Go there', kind: 'Place', picture: { icon: 'dot' }, go: open(() => map.goTo(place.at, 2)) })),
      ...map.things().slice(0, 500).map((entry): Found => ({ name: entry.name, words: `${entry.count} on this map`, kind: 'Thing', picture: () => pictures.prefab(entry.prefab), go: open(() => map.chooseThing(entry.prefab)) })),
      ...(studioTools(app).some(({ path }) => path === '/author/dialogue') ? app.talk.session?.people() ?? [] : []).map((person): Found => ({ name: person.displayName, words: 'What they say', kind: 'Talk', picture: () => pictures.somebody(person), go: () => { app.talk.show(person.id); app.go('talk'); } })),
      ...(app.people.session && studioTools(app).some(({ path }) => path === '/author/npcs') ? everybody(app.people.session) : []).map((person): Found => ({ name: person.displayName, words: 'Looks, place and day', kind: 'Person', picture: () => pictures.somebody(person), go: () => { app.people.show(person.id); app.go('people'); } })),
      ...(studioTools(app).some(({ path }) => path === '/author/quests') ? app.quests.quests() : []).map((quest): Found => ({ name: quest.title, words: 'Its stages, letters and rewards', kind: 'Quest', picture: () => pictures.frame('icon_cf_quest_offer'), go: () => { app.quests.show(quest.id); app.go('quests'); } })),
      ...[...(app.registry?.items.values() ?? [])].map((item): Found => ({ name: item.displayName, words: 'Item', kind: 'Item', picture: pictures.item(item.id), go: () => { app.items.show(item.id); app.go('items'); } })).filter(() => studioTools(app).some(({ path }) => path === '/author/items')),
    ];
  }
  #found(): Found[] {
    const words = this.#editor.snapshot().value.toLowerCase().trim().split(/\s+/u).filter(Boolean), rank = (found: Found) => (words.length > 0 && found.name.toLowerCase().startsWith(words[0]!) ? 0 : 1);
    return this.#all().map((found, index) => ({ found, index })).filter(({ found }) => words.every(word => `${found.name} ${found.words} ${found.kind}`.toLowerCase().includes(word))).sort((a, b) => rank(a.found) - rank(b.found) || a.index - b.index).slice(0, this.#tools ? 40 : Math.max(3, Math.min(9, Math.floor((this.app.root.viewport.height - UI_STUDIO_TOP - 66) / 30)))).map(({ found }) => found);
  }
  page(): UiElement {
    const found = this.#found(), { viewport } = this.app.root, width = Math.min(300, viewport.width - 24);
    const rows = found.map((entry, index) => ui.studio.row({ id: `finder.${index}`, label: entry.name, words: entry.words, ...(this.#tools ? {} : { after: entry.kind }), picture: entry.picture, chosen: index === this.#at, onPress: () => { this.close(); entry.go(); } }));
    return ui.stack({ position: 'absolute', inset: { left: 0, right: 0, top: 0, bottom: 0 }, zLayer: 'floating' }, [
      ui.studio.pane({ id: 'finder', title: this.#tools ? 'All tools' : 'Find or do anything', width: width + 16, onClose: () => this.close(), children: [
        ui.input({ id: 'finder.field', label: 'What do you want?', placeholder: this.#tools ? 'Try quests, players' : 'Try river, barrel, publish', editor: this.#editor, layout: { width: 'grow' } }),
        ...(found.length === 0 ? [ui.text('Nothing has that name.', { layout: { height: uiFixed(20) } })] : this.#tools ? [ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(found.length * 26, Math.max(104, viewport.height - 156))) }, rows)] : rows),
      ] }).setStyle({ position: 'absolute', inset: { left: uiFixed(Math.round((viewport.width - width - 16) / 2)), top: uiFixed(UI_STUDIO_TOP + 4) }, alignSelf: 'start' }),
    ]);
  }
}
