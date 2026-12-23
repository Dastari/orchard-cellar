import { CanvasTextEditor, ui, uiFixed, type UiElement, type UiStudioPictureSource } from '@orchard/ui/studio';
import type { StudioFrameApp } from './app.js';
import { JOB_SAMPLES, MAP_JOBS, PAINT_SETS } from './sets.js';

interface Found { readonly name: string; readonly words: string; readonly kind: string; readonly picture?: UiStudioPictureSource; readonly go: () => void }
/** "Find or do anything": jobs, things, places and tools by their plain names, each with its picture. */
export class StudioFinder {
  open = false; #at = 0; #editor: CanvasTextEditor;
  constructor(readonly app: StudioFrameApp) { this.#editor = new CanvasTextEditor({ maxLength: 60, onChange: () => { this.#at = 0; app.refresh(); } }); }
  show(value: string): void { this.#editor = new CanvasTextEditor({ value, maxLength: 60, onChange: () => { this.#at = 0; this.app.refresh(); } }); this.#at = 0; this.open = true; this.app.refresh(); setTimeout(() => { this.app.root.arrange(); const field = this.app.root.entries().find(({ element }) => element.props['editor'] === this.#editor)?.element; if (field) this.app.root.focus.set(field, 'pointer'); }, 0); }
  close(): void { if (!this.open) return; this.open = false; this.app.refresh(); }
  toggle(): void { if (this.open) this.close(); else this.show(''); }
  key(key: string): boolean {
    if (key === 'Escape') { this.close(); return true; }
    if (key === 'ArrowDown' || key === 'ArrowUp') { this.#at = Math.max(0, Math.min(this.#found().length - 1, this.#at + (key === 'ArrowDown' ? 1 : -1))); this.app.refresh(); return true; }
    if (key === 'Enter') { const found = this.#found()[this.#at]; if (found) { this.close(); found.go(); } return true; } return false;
  }
  #all(): Found[] {
    const { app } = this, { pictures } = app, map = app.map!, { session } = map, open = (act: () => void) => () => { app.go('map'); act(); };
    return [
      ...PAINT_SETS.map((set): Found => ({ name: set.name, words: set.words, kind: 'Paint', picture: () => pictures.terrain(set.sample), go: open(() => session.chooseSet(set.id)) })),
      ...MAP_JOBS.map((job): Found => ({ name: job.name, words: job.words, kind: 'Job', picture: () => { const sample = JOB_SAMPLES[job.id]; return sample ? pictures.terrain(sample) : { icon: job.id === 'check' ? 'warn' : 'search' }; }, go: open(() => map.job(job.id)) })),
      { name: 'Undo', words: session.undoName ?? 'Nothing to take back', kind: 'Do', picture: { glyph: 'undo' }, go: () => session.undo() }, { name: 'Publish', words: `${session.steps.length} changes wait`, kind: 'Do', picture: { icon: 'load' }, go: open(() => map.togglePanel('publish')) },
      { name: 'Layers', words: 'Show, hide and lock', kind: 'Do', picture: { glyph: 'layers' }, go: open(() => map.togglePanel('layers')) },
      { name: 'Items', words: 'Tool', kind: 'Open', picture: () => pictures.frame('icon_tool_iron_pickaxe'), go: () => app.go('items') }, { name: 'Talk', words: 'What people say', kind: 'Open', picture: { icon: 'list' }, go: () => app.go('talk') },
      ...[['Creatures', 'Looks, moves, what they drop'], ['Quests', 'Who asks, for what, for what reward'], ['Players and world', 'Who is here, help somebody'], ['Crops', 'How they grow'], ['Shops', 'Who sells what'], ['Sounds and music', 'Listen and place'], ['Tile sets', 'What the brushes are made of'], ['Game rules', 'Numbers of the whole world']].map(([name, words]): Found => ({ name: name!, words: words!, kind: 'Later', picture: { icon: 'box' }, go: () => { app.go('map'); map.session.news = { state: 'ready', title: `${name} come later`, words: 'This trial shows the map, the items and the talk.' }; app.refresh(); } })),
      ...map.places().map((place): Found => ({ name: place.name, words: 'Go there', kind: 'Place', picture: { icon: 'dot' }, go: open(() => map.goTo(place.at, 2)) })),
      ...map.things().slice(0, 500).map((entry): Found => ({ name: entry.name, words: `${entry.count} on this map`, kind: 'Thing', picture: () => pictures.prefab(entry.prefab), go: open(() => map.chooseThing(entry.prefab)) })),
      ...[...(app.registry?.items.values() ?? [])].map((item): Found => ({ name: item.displayName, words: 'Item', kind: 'Item', picture: () => pictures.frame(item.icon.asset, item.icon.animation), go: () => { app.itemId = item.id; app.go('items'); } })),
    ];
  }
  #found(): Found[] {
    const words = this.#editor.snapshot().value.toLowerCase().trim().split(/\s+/u).filter(Boolean), rank = (found: Found) => (words.length > 0 && found.name.toLowerCase().startsWith(words[0]!) ? 0 : 1);
    return this.#all().map((found, index) => ({ found, index })).filter(({ found }) => words.every(word => `${found.name} ${found.words} ${found.kind}`.toLowerCase().includes(word))).sort((a, b) => rank(a.found) - rank(b.found) || a.index - b.index).slice(0, 9).map(({ found }) => found);
  }
  page(): UiElement {
    const found = this.#found(), { viewport } = this.app.root, width = Math.min(300, viewport.width - 24);
    return ui.stack({ position: 'absolute', inset: { left: 0, right: 0, top: 0, bottom: 0 }, zLayer: 'floating' }, [
      ui.window({ id: 'finder', title: 'Find or do anything', frame: 'glass', onClose: () => this.close(), layout: { width: uiFixed(width), gap: 4 }, children: [
        ui.input({ id: 'finder.field', label: 'What do you want?', placeholder: 'Try river, barrel, publish', editor: this.#editor, layout: { width: 'grow' } }),
        ...(found.length === 0 ? [ui.text('Nothing has that name.', { layout: { height: uiFixed(20) } })] : found.map((entry, index) => ui.studio.row({ id: `finder.${index}`, label: entry.name, words: entry.words, after: entry.kind, picture: entry.picture, chosen: index === this.#at, onPress: () => { this.close(); entry.go(); } }))),
      ] }).setStyle({ position: 'absolute', inset: { left: uiFixed(Math.round((viewport.width - width - 16) / 2)), top: uiFixed(24) }, alignSelf: 'start' }),
    ]);
  }
}
