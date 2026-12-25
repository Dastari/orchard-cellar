import type { UiStudioPictureSource } from '@orchard/ui/studio';
import { STUDIO_OLD_ITEMS_PATH, STUDIO_OLD_MAP_PATH, STUDIO_OLD_PEOPLE_PATH } from '../../shell/studio-host.js';
import type { StudioFrameApp } from './app.js';

/** A tool that still stands in the old frame, by the name of what one does there. */
export interface StudioToolEntry { readonly path: string; readonly name: string; readonly words: string; readonly picture: (app: StudioFrameApp) => UiStudioPictureSource }
const frame = (asset: string) => (app: StudioFrameApp): UiStudioPictureSource => () => app.pictures.frame(asset);
const person = (asset: string) => (app: StudioFrameApp): UiStudioPictureSource => () => app.pictures.person(asset);
const icon = (name: 'list' | 'box' | 'bag' | 'search' | 'load' | 'gear' | 'wrench' | 'play' | 'tools' | 'lock' | 'info') => (): UiStudioPictureSource => ({ icon: name });
export const STUDIO_TOOLS: readonly StudioToolEntry[] = [
  { path: '/author/items', name: 'Items', words: 'Things to carry, and how they are made', picture: frame('icon_tool_iron_pickaxe') },
  { path: '/author/dialogue', name: 'Talk', words: 'What people say', picture: person('npc_cf_farmer_bob') },
  { path: '/author/npcs', name: 'People', words: 'How they look, where they stand, their day', picture: person('npc_cf_chef_chloe') },
  { path: '/author/quests', name: 'Quests', words: 'Who asks, for what, for what reward', picture: frame('icon_cf_quest_offer') },
  { path: '/author/rooms', name: 'Rooms', words: 'Inside of houses: walls, floors, furniture, lamps and doors', picture: frame('prop_old_house_armchair') },
  { path: '/author/names', name: 'Names', words: 'Every name in one list, and another name for one', picture: icon('list') },
  { path: '/author/rules', name: 'Rules', words: 'Shops and prices, loot, enemies, animals, crops, numbers', picture: icon('gear') },
  { path: '/author/world-tables', name: 'Creatures and rules', words: 'The tables of before: guilds, trails of spells, packs', picture: frame('wildlife_cf_chicken_01') },
  { path: '/author/living-world', name: 'Town life', words: 'Where people work, sleep and walk', picture: icon('list') },
  { path: '/build/object', name: 'Things', words: 'Build a thing from its pieces', picture: frame('prop_cf_hearth_streetlamp') },
  { path: '/build/tiles', name: 'Tile sets', words: 'What the brushes are made of', picture: icon('box') },
  { path: '/author/character', name: 'Player looks', words: 'Bodies, hair, clothes', picture: icon('bag') },
  { path: '/author/audio', name: 'Sounds and music', words: 'Listen to them', picture: icon('play') },
  { path: '/operate/players', name: 'Players', words: 'Who is here, help somebody', picture: icon('search') },
  { path: '/operate/playbooks', name: 'Help step by step', words: 'Somebody is stuck, something is lost', picture: icon('wrench') },
  { path: '/operate/containers', name: 'Chests and machines', words: 'Look into them', picture: icon('box') },
  { path: '/operate/objects', name: 'Things in the world', words: 'Put one down, take one away', picture: icon('tools') },
  { path: '/operate/npcs', name: 'People and animals in the world', words: 'Where they are now', picture: icon('info') },
  { path: '/operate/world', name: 'The world', words: 'Look after it and mend it', picture: icon('gear') },
  { path: '/observe/world', name: 'What happens now', words: 'Connections, records', picture: icon('info') },
  { path: '/operate/membership', name: 'Who may do what', words: 'Let somebody in, give rights', picture: icon('lock') },
  { path: '/author/pack', name: 'Packs', words: 'Take content in and out', picture: icon('load') },
  { path: '/author/ui-lab', name: 'Parts of the screens', words: 'Buttons, windows, slots', picture: icon('tools') },
  { path: STUDIO_OLD_MAP_PATH, name: 'Map editor of before', words: 'Names on the map, live people and things, exact tiles', picture: icon('wrench') },
  { path: STUDIO_OLD_ITEMS_PATH, name: 'Item editor of before', words: 'Every fact, machines, what happens on use', picture: icon('wrench') },
  { path: STUDIO_OLD_PEOPLE_PATH, name: 'People editor of before', words: 'Health, orders for the village, recipes in exchange', picture: icon('wrench') },
];
/** The tools this person may open. */
export function studioTools(app: StudioFrameApp): readonly StudioToolEntry[] { const role = app.controller.session.snapshot().role; return STUDIO_TOOLS.filter(({ path }) => app.controller.tools.resolve(path === STUDIO_OLD_MAP_PATH ? '/build/map' : path === STUDIO_OLD_ITEMS_PATH ? '/author/items' : path === STUDIO_OLD_PEOPLE_PATH || path === '/author/names' || path === '/author/rooms' ? '/author/npcs' : path === '/author/rules' ? '/author/world-tables' : path, role) !== null); }
