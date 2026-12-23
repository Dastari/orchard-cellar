import '../src/shell/shell.css';
import { bootstrapContentDefinitions, buildContentRegistry, contentDefinitionTransportValue, definitionSlug } from '@orchard/sim';
import { loadUiKitArt, ui, uiFixed, UiRoot, UI_STUDIO_TOP, type UiElement } from '@orchard/ui/studio';
import type { StudioFrameApp } from '../src/tools/paint/index.js';
import { ItemSession } from '../src/tools/paint/item-session.js';
import { StudioPictures } from '../src/tools/paint/pictures.js';
import * as edit from '../src/tools/quests/edit.js';
import { QuestScreen } from '../src/tools/paint/quest-screen.js';
import { createItemsContentHeadSnapshot, createItemsTool } from '../src/tools/items/model.js';
import { STORY_DRAFT_KEY, STORY_DRAFT_KINDS } from '../src/tools/narrative/story-model.js';

/** Development only: the quest page on the content of this checkout. No world, no sign-in, and nothing can go live from it. */
if (!import.meta.env.DEV) throw new Error('quest_trial_is_for_development');
const canvas = document.querySelector<HTMLCanvasElement>('#studio')!, scale = Number(new URLSearchParams(location.search).get('scale')) || 2, definitions = bootstrapContentDefinitions();
const { registry } = buildContentRegistry(definitions.map(entry => ({ id: entry.id, kind: entry.kind, slug: definitionSlug(entry.id) ?? undefined, json: contentDefinitionTransportValue(entry) })));
const root = new UiRoot({ scale: scale === 1 || scale === 3 ? scale : 2, label: 'Quests' }), session = new ItemSession(createItemsTool({ access: 'write', head: createItemsContentHeadSnapshot(definitions, 1n), kinds: STORY_DRAFT_KINDS, draftKey: STORY_DRAFT_KEY, createPublishAdapter: () => ({ publishContentChangeSet: () => Promise.reject(new Error('content_publish_unavailable')), restoreContentRevision: () => Promise.reject(new Error('content_restore_unavailable')) }) }), () => refresh());
let mounted: UiElement | null = null, waits = false, down = false;
const places = [{ name: 'Willowharbour', at: { tileX: 148, tileY: 398 }, words: 'The harbour town' }, { name: 'Lighthouse', at: { tileX: 201, tileY: 384 }, words: 'The east quay' }];
const app = { root, registry, pictures: new StudioPictures(() => refresh(), () => null, () => registry), map: { places: () => places }, refresh: () => refresh() } as unknown as StudioFrameApp;
class TrialQuests extends QuestScreen { override get session(): ItemSession { return session; } }
const quests = new TrialQuests(app);
function band(): UiElement {
  const { studio } = ui, many = session.changes.length, undo = session.undoName;
  return studio.band({ id: 'studio.top', edge: 'top', layout: { width: 'grow', height: uiFixed(UI_STUDIO_TOP), padding: { left: 4, right: 4, bottom: 4 }, gap: 2 }, children: [studio.word({ id: 'studio.home', label: 'Start', picture: { glyph: 'home' } }), studio.gap({ tall: 14 }), ...['Main island', 'Items', 'Talk'].map(label => studio.word({ label })), studio.word({ label: 'Quests', chosen: true }), ui.spacer(), studio.find({ label: 'Find or do anything', keys: 'Ctrl K', onPress: () => undefined }), ui.spacer(),
    studio.word({ id: 'studio.undo', label: undo === null ? 'Undo' : `Undo ${undo}`, picture: { glyph: 'undo' }, disabled: undo === null, onPress: () => session.undo() }), studio.word({ id: 'studio.redo', label: 'Redo', picture: { glyph: 'redo' }, disabled: session.redoName === null, onPress: () => session.redo() }),
    many === 0 ? studio.word({ id: 'studio.live', label: 'Live: change 1', picture: { icon: 'check' }, onPress: () => quests.toggle('before') }) : ui.button({ id: 'studio.publish', label: `Publish ${many} ${many === 1 ? 'change' : 'changes'}`, tone: 'success', size: 'md', onPress: () => quests.toggle('publish') })] });
}
function refresh(): void { if (waits) return; waits = true; queueMicrotask(() => { waits = false; if (!root.art || down) return; const page = ui.flex({ width: 'grow', height: 'grow' }, [band(), quests.page()]), old = mounted, focus = root.focus.current?.id; root.mount(page); mounted = page; if (old) { root.unmount(old); old.dispose(); } if (focus) { root.arrange(); const again = root.entries().find(({ element }) => element.id === focus)?.element; if (again) root.focus.set(again, root.focus.inputSource); } root.invalidate(true); }); }
canvas.addEventListener('pointerdown', () => { down = true; }, { capture: true }); window.addEventListener('pointerup', () => { setTimeout(() => { down = false; refresh(); }, 0); }, { capture: true });
window.addEventListener('keydown', event => { if (!(event.target instanceof HTMLTextAreaElement && root.focus.current?.props['editor']) && quests.key(event)) event.preventDefault(); }, { capture: true }); window.addEventListener('resize', () => refresh());
void loadUiKitArt().then(art => { root.art = art; root.bindCanvas(canvas); canvas.style.outline = 'none'; refresh(); });
Object.assign(window, { questTrial: { edit, quests, session, root, refresh, ready: () => root.art !== undefined && mounted !== null && app.pictures.pending === 0 } });
