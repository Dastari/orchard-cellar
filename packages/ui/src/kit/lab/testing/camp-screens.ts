import { vi, type Mock } from 'vitest';
import { bootstrapContentRegistry, runtimePlayerAppearanceCatalog, type ItemStack } from '@orchard/sim';
import { APPEARANCE_CHOICES, APPEARANCE_FIELDS } from '@orchard/sim/appearance';
import {
  accountScreen, CanvasTextEditor, cardScreen, chooseScreen, createScreen, deleteScreen, loadingScreen, looksChoices, noteScreen,
  renameScreen, type Backdrop, type CampCharacter, type CampChooseModel, type CampHost, type CampLooksModel, type CampScreen,
} from '../../camp/index.js';
import { arrivalScreen, signInScreen, type CampFrameRoom } from '../../camp/signin.js';
import type { CampTestWindow } from './camp.js';

/** Every camp screen with something in it, and the windows they have to fit. */
export const looks = (hairKind: string, shirtKind: string) => ({ hairKind, shirtKind, pantsKind: 'farmer_blue', shoesKind: 'brown' });
export const stack = (itemKind: string, quantity = 1): ItemStack => ({ itemKind, quantity });
const sheet = {
  health: [86, 100], vigour: [64, 90], hunger: [71, 100], purse: 12_840n,
  skills: ['farming', 'magic', 'explorer', 'combat'].map((track, n) => ({ name: ['Farming', 'Magic', 'Exploring', 'Combat'][n]!, level: 14 - n, picture: `icon_skill_${track}_root` })),
  held: [stack('hoe'), stack('turnip_seeds', 24), null], worn: [{ slot: 'head', label: 'Head', stack: null }, { slot: 'backpack', label: 'Pack', stack: stack('backpack') }],
} as const;
export const wren: CampCharacter = { number: 0, name: 'Wren', level: 14, title: 'Farmer', looks: looks('hair_4_ginger', 'farmer_red'), where: 'Willow Creek', seen: '2 hours ago', sheet };
export const tam: CampCharacter = { number: 1, name: 'Wilhelmina Longname', level: 33, title: 'Fighter', looks: looks('hair_1_brown', 'farmer_blue'), where: 'On the farm', seen: 'Yesterday', sheet };
export const fresh: CampCharacter = { number: 2, name: 'Bram', level: 0, title: 'Farmer', looks: looks('hair_5_grey', 'farmer_purple'), where: '', seen: 'Never played' };
export const gone: CampCharacter = { ...tam, number: 3, name: 'Odette', daysLeft: 12 };
export const six = [wren, tam, fresh, ...[4, 5, 6].map(number => ({ ...wren, number, name: `Farmer ${number}` }))];
type Spies<T extends string> = Record<T, Mock<() => void>>;
const spies = <T extends string>(...names: T[]): Spies<T> => Object.fromEntries(names.map(name => [name, vi.fn<() => void>()])) as Spies<T>;
export const chooseDeeds = () => spies('select', 'turn', 'enter', 'make', 'looks', 'rename', 'remove', 'restore', 'settings', 'signOut', 'open');
export const looksDeeds = () => spies('tab', 'part', 'pick', 'turn', 'random', 'undo', 'save', 'back', 'settings');
export const accountDeeds = () => spies('signIn', 'register', 'recover', 'enter', 'signOut', 'toggleLocal', 'select', 'playLocal');
export const box = () => spies('go', 'cancel');
export const choose = (model: Partial<CampChooseModel> = {}, deeds = chooseDeeds()) => (back: Backdrop) => chooseScreen(back, { characters: [wren, tam, gone], selected: 0, facing: 'down', limit: 6, account: 'wren_player', ...model }, deeds);
const catalogue = runtimePlayerAppearanceCatalog(bootstrapContentRegistry())!;
export const choices = Object.fromEntries(APPEARANCE_FIELDS.map(part => [part, looksChoices(catalogue[APPEARANCE_CHOICES[part]])])) as unknown as CampLooksModel['choices'];
export const written = (value = '') => new CanvasTextEditor({ value, maxLength: 20 });
export const make = (model: Partial<CampLooksModel> = {}, deeds = looksDeeds()) => (back: Backdrop) => createScreen(back, { looks: wren.looks, facing: 'down', tab: 'hair', part: 'hairKind', choices, name: written('Mara'), account: 'wren_player', ...model }, deeds);
const hero = { looks: wren.looks, name: 'Wren', line: 'To Willow Creek' }, version = 'Version 1.2.3', run = (): void => undefined;

/** Where the last form was asked to lie. */
export const form: { room: CampFrameRoom | null } = { room: null };
export const SCREENS: Readonly<Record<string, (back: Backdrop) => CampScreen>> = {
  choose: choose(), many: choose({ characters: six, selected: 3 }), nobody: choose({ characters: [], selected: 0 }), new: choose({ characters: [fresh] }),
  deleted: choose({ selected: 2 }), full: choose({ characters: [...six, gone], selected: 6 }), elsewhere: choose({ characters: [{ ...wren, away: true }] }),
  away: choose({ away: true }), busy: choose({ busy: 'Opening the gate' }), problem: choose({ problem: 'The server did not answer. Try again in a moment.' }),
  menu: choose({ open: 'menu' }), sheet: choose({ open: 'sheet' }),
  create: make(), clothes: make({ tab: 'clothes', part: 'shirtKind' }), shoes: make({ tab: 'clothes', part: 'shoesKind' }), colour: make({ part: 'hairColour' }), beard: make({ tab: 'face', part: 'beard' }), skin: make({ tab: 'body', part: 'skin' }), eyes: make({ tab: 'face', part: 'eyes' }), taken: make({ taken: 'Mara' }), looks: make({ change: tam }),
  rename: back => renameScreen(choose()(back), { character: tam, name: written(tam.name) }, box()),
  delete: back => deleteScreen(choose({ selected: 1 })(back), { character: tam, typed: written(tam.name) }, box()),
  signin: back => accountScreen(back, { configured: true, canSwitch: true, version }, accountDeeds()),
  arrival: back => arrivalScreen(back, { words: 'Looking for your characters…', since: -Infinity }),
  form: back => signInScreen(back, { name: 'sign-in-login', title: 'Sign in', version, form: { height: 340, place: room => { form.room = room; } } }),
  'long form': back => signInScreen(back, { name: 'sign-in-register', title: 'Create account', version, form: { height: 520, place: room => { form.room = room; } } }),
  'form over the world': back => signInScreen(back, { name: 'sign-in-login', title: 'Sign in again', bare: true, form: { height: 340, place: room => { form.room = room; } } }),
  'no form': back => signInScreen(back, { name: 'sign-in-refused-frame', title: 'Sign in', version, problem: { says: 'trouble', title: 'The form did not open here', text: 'Your browser may block it. It also has a page of its own.' },
    main: { id: 'go', label: 'Open the page', run }, other: { id: 'again', label: 'Try again', run } }),
  wait: back => signInScreen(back, { name: 'sign-in-wait', title: 'Sign in', version, wait: 'One moment…' }),
  refused: back => accountScreen(back, { configured: true, version, problem: 'The account page gave no answer. Try again in a moment.' }, accountDeeds()),
  welcome: back => accountScreen(back, { configured: true, version, signedIn: 'a_very_long_account_name' }, accountDeeds()),
  local: back => accountScreen(back, { configured: true, canSwitch: true, version, local: { names: ['Wren', 'Tam', 'Mara', 'Odette', 'Finch', 'Bram', 'Isolde'], selected: 5, editor: written() } }, accountDeeds()),
  unset: back => accountScreen(back, { configured: false, version }, accountDeeds()),
  loading: back => loadingScreen(back, { step: 'Growing your island', value: 78, hero, hour: 'dawn', account: 'wren_player', version }),
  slow: back => loadingScreen(back, { step: 'Growing your island', value: 78, hero, hour: 'dawn', slow: true, version }, { back: run }),
  start: back => loadingScreen(back, { step: 'Opening the orchard', value: 8, version }),
  lost: back => cardScreen(back, { name: 'lost', hero, low: true, title: 'Connection lost', version, notice: { says: 'refused', title: 'No answer from the world', text: 'Your farm is safe. Check your connection, or just wait.' },
    wait: { text: 'Trying again in 5 seconds', value: .4 }, main: { id: 'go', label: 'Try now', run }, other: { id: 'out', label: 'Sign out', run } }),
  note: () => noteScreen('Arriving', 'Loading the land around you.'),
};
export const WINDOWS: Readonly<Record<string, CampTestWindow>> = {
  'phone upright': { width: 390, height: 844, dpr: 3 }, 'phone sideways': { width: 844, height: 390, dpr: 3 }, laptop: { width: 1280, height: 720, dpr: 2 }, desk: { width: 1920, height: 1080 },
  'small phone': { width: 360, height: 600 }, 'low window': { width: 1366, height: 600 }, 'lowest desk': { width: 1280, height: 620 }, ultrawide: { width: 3440, height: 1270 }, 'very wide': { width: 4096, height: 1464, dpr: 1.25 }, 'twice as wide': { width: 5120, height: 1440 },
};
/** Controls lie inside the window, on whole points, and never over each other. */
export function faults(host: CampHost): string[] {
  const { width, height } = host.design, all = host.controls().filter(({ disabled, id }) => !(disabled && host.controls().some(other => other.id === 'go-box' || other.id === 'cancel' || other.id.startsWith('menu-'))) || id === 'go-box');
  const people = (id: string) => id === 'figure' || id === 'menu-close' || id.startsWith('person-') || id.startsWith('back-'), found: string[] = [];
  for (const part of all) {
    if (part.x < 0 || part.y < 0 || part.x + part.w > width + 1 || part.y + part.h > height + 1) found.push(`${part.id} leaves the window`);
    if ([part.x, part.y, part.w, part.h].some(value => value % 2 !== 0)) found.push(`${part.id} lies between two points`);
    if (part.kind !== 'slot' && part.label === '') found.push(`${part.id} has no name to read out`);
  }
  const solid = all.filter(({ id }) => !people(id));
  if (!solid.some(({ id }) => id.startsWith('menu-'))) for (const [n, a] of solid.entries()) for (const b of solid.slice(n + 1)) {
    if (a.kind === 'slot' && b.kind === 'slot') continue;
    if (Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 2 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 2) found.push(`${a.id} lies over ${b.id}`);
  }
  return found;
}
