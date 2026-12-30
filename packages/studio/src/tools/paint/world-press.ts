import type { SupportedContentDefinition } from '@orchard/sim';
import { ui, uiFixed, type UiElement, type UiStudioPictureSource } from '@orchard/ui/studio';
import type { MapEditorLiveMarker } from '../map/editor-controller.js';
import type { StudioFrameApp } from './app.js';
import { definitionName } from './content-session.js';
import { gameCanOpen } from './embedded-tools.js';
import { everybody } from './people-session.js';
import { KIND_NAMES } from './rules-groups.js';

/** One thing of the world that somebody pointed at, and the pages that hold something of it. */
export interface Pointed { readonly id: string; readonly name: string; readonly picture: UiStudioPictureSource; readonly pages: readonly { readonly id: string; readonly name: string; readonly words: string; readonly open: () => void }[]; /** Why nothing of it can be changed. */ readonly why?: string }
type Marker = Pick<MapEditorLiveMarker, 'id' | 'entityKind' | 'kind' | 'definitionId' | 'species' | 'tileX' | 'tileY' | 'ownership'>;

/** Every definition that somebody standing or lying there may come from, the surest first. */
export const markerIds = ({ kind, definitionId, species }: Marker): readonly string[] => [...(definitionId ? [definitionId] : []), ...(species ? [`creature:${species}`] : []), ...['creature', 'enemy', 'object', 'resource'].map(word => `${word}:${kind}`)];
/** Who is meant by a press on this tile: whoever stands on it, else somebody whose head is there. Things that lie flat come last. */
export function markerAt<Kind extends Marker>(markers: readonly Kind[], tile: { readonly tileX: number; readonly tileY: number }): Kind | null {
  const order = ['npc', 'combat-target', 'player', 'placeable', 'chest', 'resource', 'homestead'], at = (down: number, kinds: readonly string[]) => markers.filter(marker => kinds.includes(marker.entityKind) && marker.tileX === tile.tileX && marker.tileY === tile.tileY + down).sort((a, b) => order.indexOf(a.entityKind) - order.indexOf(b.entityKind))[0];
  return at(0, order) ?? at(1, ['npc', 'combat-target', 'player']) ?? null;
}
const lootOf = (value: unknown): string[] => typeof value === 'string' ? /^loot:/u.test(value) ? [value] : [] : typeof value === 'object' && value !== null ? Object.values(value).flatMap(lootOf) : [];

/** What can be changed about it. Null: nothing that stands on a page of the game. */
export function pointedAt(app: StudioFrameApp, marker: Marker): Pointed | null {
  if (marker.entityKind === 'player') return { id: 'player', name: 'A player', picture: { icon: 'lock' }, pages: [], why: 'Nothing here changes a player. To help somebody, open Players on the Studio site.' };
  if (marker.entityKind === 'homestead') return { id: 'homestead', name: 'Somebody\'s farm', picture: { icon: 'lock' }, pages: [], why: 'It belongs to a player. Nothing here touches it.' };
  const people = app.talk.session, all = people?.definitions; if (!all) return null;
  const find = (id: string): SupportedContentDefinition | undefined => app.rules.rules?.definitions.get(id) ?? all.get(id);
  const rule = (id: string, name: string, words: string): Pointed['pages'] => find(id) && gameCanOpen(app, '/author/rules') ? [{ id: `rule.${id}`, name, words, open: () => { if (app.rules.show(id)) app.go('rules'); } }] : [];
  if (marker.entityKind === 'npc') {
    const person = everybody(people).find(entry => entry.id === marker.definitionId || entry.runtimeId === marker.id);
    if (person) {
      const quests = [...all.values()].filter(entry => entry.kind === 'quest' && entry.giver === person.id && entry.retired !== true), may = gameCanOpen(app, '/author/npcs');
      return { id: person.id, name: person.displayName, picture: () => app.pictures.somebody(person), pages: [
        ...(may ? ([['looks', 'Looks', 'Name, face and clothes'], ['place', 'Place', 'Where they stand and live'], ['day', 'Day', 'Hours, bed and work']] as const).map(([job, name, words]) => ({ id: job, name, words, open: () => { app.people.show(person.id, job); app.go('people'); } })) : []),
        ...(gameCanOpen(app, '/author/dialogue') ? [{ id: 'talk', name: 'Talk', words: 'What they say', open: () => { app.talk.show(person.id); app.go('talk'); } }] : []),
        ...(person.shop ? rule(person.shop, 'Shop', 'What they sell and for how much') : []),
        ...(gameCanOpen(app, '/author/quests') ? quests.slice(0, 3).map(quest => ({ id: quest.id, name: 'Quest', words: definitionName(quest, quest.id), open: () => { app.quests.show(quest.id); app.go('quests'); } })) : []),
      ] };
    }
  }
  const found = markerIds(marker).map(find).find(entry => entry !== undefined && entry.kind !== 'npc'); if (!found) return null;
  const rules = [...app.rules.rules?.definitions.values() ?? []], loot = [...new Set([found, ...rules.filter(entry => entry.kind === 'encounter' && JSON.stringify(entry).includes(`"${found.id}"`))].flatMap(lootOf))];
  return { id: found.id, name: definitionName(found, found.id), picture: app.rules.picture(found), pages: [
    ...rule(found.id, KIND_NAMES[found.kind] ?? 'Rules', 'Its numbers and every other fact'),
    ...rules.filter(entry => entry.kind === 'spawn' && entry.target === found.id || entry.kind === 'encounter' && entry.id !== found.id && JSON.stringify(entry).includes(`"${found.id}"`)).slice(0, 3).flatMap(entry => rule(entry.id, KIND_NAMES[entry.kind]!, app.rules.nameOf(entry))),
    ...loot.slice(0, 3).flatMap(id => rule(id, 'Loot', definitionName(find(id), id))),
  ] };
}

/** The little window beside the thing one pressed. */
export function pointedWindow(app: StudioFrameApp, pointed: Pointed): UiElement {
  return ui.studio.pane({ id: 'world.pointed', title: pointed.name, frame: 'notice', onClose: () => app.point(null), layout: { width: uiFixed(200), gap: 4 }, children: pointed.pages.length === 0 ? [ui.text(pointed.why ?? 'Your rights hold no page for this.', { wrap: true, layout: { width: 'grow' } })]
    : pointed.pages.map((page, index) => ui.studio.row({ id: `world.pointed.${index}`, label: page.name, words: page.words, ...(index === 0 ? { picture: pointed.picture } : { picture: { icon: 'right' as const } }), onPress: () => { app.point(null); page.open(); } })) });
}
