import { answerTo, areaLine, mayBeThere, type AreaAnswer, type AreaConditionContent, type AreaHours, type PrivateAreaDefinition, type Welcome } from '@orchard/sim';
import { CanvasTextEditor, ui, uiFixed, type UiElement } from '@orchard/ui/studio';
import { onlyWho } from './private-rows.js';
import { paintPrivateSample, PRIVATE_SAMPLE, type PrivateLineLook } from '../map/paint-overlays.js';

/** Whom one looks at an area as. */
export const PRIVATE_EYES = [{ id: 'stranger', name: 'Stranger' }, { id: 'member', name: 'Let in' }, { id: 'new', name: 'New player' }, { id: 'kept', name: 'Kept out' }] as const;
export type PrivateEyes = typeof PRIVATE_EYES[number]['id'];
/** The answers of the game's own functions for somebody who is only imagined. */
export function privateWelcome(eyes: PrivateEyes, id: string): Welcome { const own = new Set([id]), none = new Set<string>(); return { everywhere: false, newcomer: eyes === 'new', areas: eyes === 'member' ? own : none, blocked: eyes === 'kept' ? own : none, gentle: none }; }
type PrivatePage = 'allow' | 'block' | 'belongs' | null;
type Adding = 'standing' | 'guild' | 'quest' | 'memory';
interface Choice { readonly id: string; readonly name: string; readonly words?: string }

/** What the panel needs of the screen it stands on. The map and the rooms give the same, and the panel looks the same on both. */
export interface PrivatePanelHost {
  readonly row: PrivateAreaDefinition | null; readonly writable: boolean; /** Room for the window, in logical pixels. */ readonly tall: number; /** How tall the window is, where it may not choose for itself. What does not fit is scrolled; the last row stays. */ readonly height?: number;
  /** How the land or the room is painted: on the ground or on a deck, the whole room or a part. */ readonly place: readonly UiElement[];
  /** Whether it needs a place to lead people to, because no door of a house does it. */ readonly needsOut: boolean; /** The next press on the picture is that place. */ readonly pointing: boolean;
  standings(): readonly Choice[]; guilds(): readonly (Choice & { readonly ranks: readonly Choice[] })[]; quests(): readonly Choice[]; memories(): readonly Choice[]; people(): readonly Choice[];
  change(name: string, row: PrivateAreaDefinition, more?: boolean): void;
  /** Back to the list. */ leave(): void; pointOut(): void; /** Out of the door again, when another place was chosen for a room. */ noOut?(): void; /** Whether its people know of somebody they have not seen. Only a whole house with a door in it has this. */ unseen?(): void; wayOut(): void; remove(): void; refresh(): void;
}

export const PRIVATE_ANSWERS: readonly { readonly id: AreaAnswer; readonly name: string; readonly words: string }[] = [
  { id: 'guard', name: 'Call the guard', words: 'They ask you to leave, then call the guard.' }, { id: 'throw_out', name: 'Throw out', words: 'They ask you to leave, then lead you out.' }, { id: 'strike', name: 'Attack', words: 'On sight, without a word.' }];
const WIDE = 244, wide = { width: 'grow' } as const, DAY = 24;
const row = (children: UiElement[], gap: 2 | 4 | 8 = 4): UiElement => ui.flex({ direction: 'row', gap, width: 'grow', align: 'center', shrink: 0 }, children);
const named = (list: readonly Choice[], id: string): string => list.find(entry => entry.id === id)?.name ?? id;
const hours = ({ from, to }: AreaHours): string => from === 0 && to === DAY ? 'all day' : `${from} to ${to}`;
const samples = new Map<PrivateLineLook, HTMLCanvasElement>();
function sampleOf(line: PrivateLineLook): HTMLCanvasElement { let canvas = samples.get(line); if (!canvas) { canvas = document.createElement('canvas'); paintPrivateSample(canvas, line); samples.set(line, canvas); } return canvas; }
const sample = (line: PrivateLineLook): UiElement => ui.studio.picture({ label: '', picture: () => { const image = sampleOf(line), { width, height } = image; return { image, frame: { x: 0, y: 0, width, height }, density: PRIVATE_SAMPLE.density }; }, layout: { width: uiFixed(PRIVATE_SAMPLE.width), height: uiFixed(PRIVATE_SAMPLE.height) } });

/** An entry of a list in words: "Farmers' Union, from Grower". */
export function privateEntryWords(host: Pick<PrivatePanelHost, 'standings' | 'guilds' | 'quests' | 'memories'>, entry: AreaConditionContent): string {
  if ('localStanding' in entry) return `${named(host.standings(), entry.localStanding.holder)}, from ${entry.localStanding.atLeast}`;
  if ('owesTown' in entry) return 'Whoever owes the town'; if ('memory' in entry) return `Remembers: ${named(host.memories(), entry.memory.key)}`;
  if ('questState' in entry) return `${named(host.quests(), entry.questState.quest)}, ${entry.questState.state === 'active' ? 'on the way' : 'done'}`;
  if ('guild' in entry) { const { id, rankAtLeast } = entry.guild, guild = host.guilds().find(one => one.id === id); return rankAtLeast === undefined ? `Members of ${guild?.name ?? id}` : `${guild?.name ?? id}, from ${named(guild?.ranks ?? [], rankAtLeast)}`; }
  return 'Something else';
}

/** The one panel of the Private tool. It writes the row of the game and nothing besides it. */
export class PrivatePanel {
  page: PrivatePage = null; eyes: PrivateEyes = 'stranger'; hour = 12; /** The stage shows the line as a player sees it. */ looking = false; sure = false;
  #adding: Adding | null = null; #name: { readonly editor: CanvasTextEditor; readonly id: string; told: string } | null = null; #find: CanvasTextEditor;
  constructor(readonly host: () => PrivatePanelHost) { this.#find = this.#finder(); }
  #finder(): CanvasTextEditor { return new CanvasTextEditor({ maxLength: 40, onChange: () => this.host().refresh() }); }
  rest(): void { this.page = null; this.#adding = null; this.sure = this.looking = false; }
  open(page: PrivatePage): void { this.page = page; this.#adding = null; this.#find = this.#finder(); this.sure = false; this.host().refresh(); }
  #editor(area: PrivateAreaDefinition): CanvasTextEditor {
    if (this.#name?.id !== area.id || this.#name.told !== area.name) this.#name = { id: area.id, told: area.name, editor: new CanvasTextEditor({ value: area.name, maxLength: 40, onChange: () => { const own = this.#name!, host = this.host(), now = host.row, name = own.editor.snapshot().value.trim(); if (now?.id === own.id && name !== '' && name !== now.name) { own.told = name; host.change('its name', { ...now, name }, true); } } }) };
    return this.#name.editor;
  }
  /** What the one who is looked as finds there at the chosen hour, and in which line. */
  seen(area: PrivateAreaDefinition): { readonly line: PrivateLineLook | null; readonly words: string } {
    const welcome = privateWelcome(this.eyes, area.id), answer = answerTo(area, welcome); if (mayBeThere(area, this.hour, welcome)) return { line: null, words: this.eyes === 'new' ? 'Nobody minds somebody new. No line.' : 'Welcome now. No line.' };
    // The game looks for somebody of the place who is awake in it; they come, and do what they always do.
    if (area.withoutWitness) return { line: areaLine(answer), words: `They know, even if nobody sees you, when one of them is awake in here. ${answer === 'guard' ? 'They ask you to leave, and call the guard.' : answer === 'throw_out' ? 'They ask you to leave, and lead you out.' : 'They attack.'}` };
    return { line: areaLine(answer), words: answer === 'guard' ? 'Nothing, until somebody sees you. Then they ask you to leave, and call the guard.' : answer === 'throw_out' ? 'Nothing, until somebody sees you. Then they ask you to leave, and lead you out.' : 'Nothing, until somebody sees you. Then they attack.' };
  }

  window(): UiElement {
    const host = this.host(), { row: area } = host, frame = (title: string, onClose: () => void, children: UiElement[]) => ui.studio.pane({ id: 'private.panel', title, width: WIDE, onClose, layout: { gap: host.tall < 330 ? 2 : 4 }, ...(host.height === undefined ? { children } : { height: host.height, children: [ui.scrollArea({ width: 'grow', height: 'grow', gap: host.tall < 330 ? 2 : 4 }, children.slice(0, -1)), ...children.slice(-1)] }) });
    if (area === null) return frame('Private', () => host.leave(), [ui.text('Choose an area, or make a new one.', { wrap: true, layout: wide })]); if (this.page === null) return frame('Private', () => host.leave(), this.#main(host, area));
    return frame(this.page === 'allow' ? 'Who may come in' : this.page === 'block' ? 'Who may never come in' : 'Whose place it is', () => this.open(null), [...(this.page === 'allow' ? [...this.#hours(host, area), ...this.#list(host, area, 'allow')] : this.page === 'block' ? this.#list(host, area, 'block') : this.#people(host, area)), ui.button({ id: 'private.back', label: 'Done', icon: 'check', size: 'md', layout: wide, onPress: () => this.open(null) })]);
  }

  #main(host: PrivatePanelHost, area: PrivateAreaDefinition): UiElement[] {
    const { studio } = ui, answer = PRIVATE_ANSWERS.find(({ id }) => id === area.answer)!, line = areaLine(area.answer), low = host.tall < 330, alone = area.belongs.length === 0;
    const allow = [...area.open.map(span => `Everybody, ${hours(span)}`), ...area.allow.map(entry => privateEntryWords(host, entry))], block = area.block.map(entry => privateEntryWords(host, entry)), people = area.belongs.map(id => named(host.people(), id));
    const fact = (id: string, label: string, words: string, onPress: () => void, tone?: 'warn' | 'accent', children: UiElement[] = []) => studio.row({ id: `private.${id}`, label, ...(low ? { after: words } : { words, after: '>' }), ...(tone ? { tone } : {}), onPress, ...(children.length > 0 ? { children } : {}) }), seen = this.looking ? this.seen(area) : null;
    return [
      ui.input({ id: 'private.name', label: 'Its name, as the sign says it', placeholder: 'the store room', editor: this.#editor(area), layout: wide }),
      ...(host.place.length > 0 ? [row([...host.place])] : []),
      row(PRIVATE_ANSWERS.map(({ id, name }) => studio.word({ id: `private.answer.${id}`, label: name, chosen: area.answer === id, disabled: !host.writable || (alone && id !== 'guard'), onPress: () => host.change(name.toLowerCase(), { ...area, answer: id }) })), 2),
      row([sample(line), studio.quiet(alone ? 'Without an owner only the guards mind it.' : answer.words, { layout: wide })]),
      ...(host.unseen ? [row([studio.word({ id: 'private.unseen', label: 'Knows without seeing you', chosen: area.withoutWitness === true, disabled: !host.writable, onPress: () => host.unseen!() })])] : []),
      fact('allow', 'Who may come in', allow.join('. ') || onlyWho(area), () => this.open('allow')), fact('block', 'Who may never come in', block.join('. ') || 'Nobody on this list', () => this.open('block')),
      fact('belongs', 'Whose place it is', people.join(', ') || (area.minds === 'guards' ? 'The guards' : 'Choose somebody'), () => this.open('belongs')),
      fact('out', 'Where you end up', host.pointing ? 'Press the place on the map' : area.out ? `${area.out.tileX}, ${area.out.tileY}` : host.needsOut ? 'Choose a place' : 'The door of the house', () => host.pointOut(), host.pointing ? 'accent' : host.needsOut && !area.out ? 'warn' : undefined, host.noOut ? [studio.word({ id: 'private.out.away', label: 'x', bold: true, disabled: !host.writable, onPress: () => host.noOut!() })] : []),
      row([ui.text('See it as', { role: 'header', layout: wide }), ...this.#steps('private.hour', `at ${this.hour}`, by => { this.hour = (this.hour + by + DAY) % DAY; this.looking = true; host.refresh(); })], 2),
      row(PRIVATE_EYES.filter(({ id }) => id !== 'kept' || area.block.length > 0).map(({ id, name }) => studio.word({ id: `private.as.${id}`, label: name, chosen: this.looking && this.eyes === id, onPress: () => { this.looking = !(this.looking && this.eyes === id); this.eyes = id; host.refresh(); } })), 2),
      ...(seen ? [row([...(seen.line ? [sample(seen.line)] : []), ui.text(seen.words, { wrap: true, layout: wide })])] : []),
      row([ui.button({ id: 'private.way', label: 'Can you get out?', size: 'md', layout: wide, onPress: () => host.wayOut() }), ui.button({ id: 'private.away', label: this.sure ? 'Yes, delete' : 'Delete', tone: this.sure ? 'danger' : 'neutral', size: 'md', disabled: !host.writable, onPress: () => { if (this.sure) { this.rest(); host.remove(); } else { this.sure = true; host.refresh(); } } })]),
    ];
  }
  #steps(id: string, label: string, onPress: (by: 1 | -1) => void): UiElement[] {
    const { studio } = ui; return [studio.word({ id: `${id}.less`, label: '-', bold: true, onPress: () => onPress(-1) }), ui.text(label, { layout: { width: uiFixed(label.length < 3 ? 12 : 26) } }), studio.word({ id: `${id}.more`, label: '+', bold: true, onPress: () => onPress(1) })];
  }
  /** The hours at which everybody may be there. There may be two spans, with a break at noon between them. */
  #hours(host: PrivatePanelHost, area: PrivateAreaDefinition): UiElement[] {
    const { studio } = ui, put = (open: readonly AreaHours[], more = false) => host.change('open hours', { ...area, open }, more), day = area.open.some(({ from, to }) => from === 0 && to === DAY);
    // A span that ends when it begins is none, so a step jumps over it.
    const step = (at: number, end: 'from' | 'to', by: 1 | -1) => { const span = area.open[at]!, turn = (value: number) => end === 'from' ? (value + by + DAY) % DAY : (value - 1 + by + DAY) % DAY + 1; let value = turn(span[end]); if (value % DAY === span[end === 'from' ? 'to' : 'from'] % DAY) value = turn(value); put(area.open.map((other, index) => index === at ? { ...span, [end]: value } : other), true); };
    return [studio.quiet('Everybody, at these hours:'),
      ...area.open.map((span, at) => row([...(span.from === 0 && span.to === DAY ? [ui.text('All day', { layout: wide })] : [studio.quiet('from'), ...this.#steps(`private.open.${at}.from`, String(span.from), by => step(at, 'from', by)), studio.quiet('to'), ...this.#steps(`private.open.${at}.to`, String(span.to), by => step(at, 'to', by)), ui.flex({ width: 'grow' }, [])]), studio.word({ id: `private.open.${at}.away`, label: 'x', bold: true, disabled: !host.writable, onPress: () => put(area.open.filter(other => other !== span)) })], 2)),
      ...(day || area.open.length >= 2 ? [] : [row([studio.word({ id: 'private.open.add', label: 'Hours', picture: { icon: 'plus' }, disabled: !host.writable, onPress: () => put([...area.open, area.open.length === 0 ? { from: 7, to: 21 } : { from: 22, to: DAY }]) }),
        // Open all day says something only where a list keeps somebody out.
        ...(area.block.length > 0 && area.open.length === 0 ? [studio.word({ id: 'private.open.day', label: 'All day', picture: { icon: 'plus' }, disabled: !host.writable, onPress: () => put([{ from: 0, to: DAY }]) })] : [])], 2)])];
  }
  /** One list, to let in or to keep out. An entry is added the same way to both. */
  #list(host: PrivatePanelHost, area: PrivateAreaDefinition, side: 'allow' | 'block'): UiElement[] {
    const { studio } = ui, list = area[side], put = (entries: readonly AreaConditionContent[], name: string) => { this.#adding = null; host.change(name, { ...area, [side]: entries, ...(side === 'block' && entries.length === 0 ? { open: area.open.filter(({ from, to }) => from !== 0 || to !== DAY) } : {}) }); };
    const add = (kind: Adding, label: string) => studio.word({ id: `private.${side}.add.${kind}`, label, picture: { icon: 'plus' }, chosen: this.#adding === kind, disabled: !host.writable, onPress: () => { this.#adding = this.#adding === kind ? null : kind; this.#find = this.#finder(); host.refresh(); } });
    const from = this.#adding === 'standing' ? host.standings() : this.#adding === 'guild' ? host.guilds() : this.#adding === 'quest' ? host.quests() : this.#adding === 'memory' ? host.memories() : [], words = this.#find.snapshot().value.trim().toLowerCase(), found = from.filter(({ name }) => name.toLowerCase().includes(words));
    const made = (id: string): AreaConditionContent => this.#adding === 'standing' ? { localStanding: { holder: id, atLeast: 'Friend' } } : this.#adding === 'guild' ? { guild: { id: id as `guild:${string}`, membership: 'member' } } : this.#adding === 'quest' ? { questState: { quest: id as `quest:${string}`, state: 'active' } } : { memory: { key: id, equals: true } };
    return [studio.quiet(side === 'allow' ? 'At any hour, one of these is enough:' : 'One of these is enough, and it always wins:'),
      ...(list.length === 0 ? [ui.text('Nobody yet.')] : list.map((entry, at) => { const next = this.#next(host, entry); return studio.row({ id: `private.${side}.${at}`, label: privateEntryWords(host, entry), picture: { icon: 'guild' in entry ? 'bag' : 'questState' in entry ? 'list' : 'owesTown' in entry ? 'warn' : 'info' }, disabled: !host.writable,
        // A press goes through the ranks of a guild, or from "on the way" to "done".
        ...(next ? { onPress: () => put(list.map(other => other === entry ? next : other), privateEntryWords(host, next)) } : {}), children: [studio.word({ id: `private.${side}.${at}.away`, label: 'x', bold: true, disabled: !host.writable, onPress: () => put(list.filter(other => other !== entry), 'one less on the list') })] }); })),
      ...(side === 'allow' ? [row([add('standing', 'Standing')])] : []),
      row([add('guild', 'Guild'), add('quest', 'Quest'), add('memory', 'Invitation')], 2), ...(side === 'block' && !list.some(entry => 'owesTown' in entry) ? [row([studio.word({ id: 'private.block.add.debt', label: 'Whoever owes the town', picture: { icon: 'plus' }, disabled: !host.writable, onPress: () => put([...list, { owesTown: true }], 'whoever owes the town') })])] : []),
      ...(this.#adding === null ? [] : from.length === 0 ? [ui.text(this.#adding === 'memory' ? 'None yet. A quest writes one down when it invites somebody.' : 'There is none yet.', { wrap: true, layout: wide })] : [...(from.length > 6 ? [ui.input({ id: 'private.find', label: 'Find', placeholder: 'part of the name', editor: this.#find, layout: wide })] : []), ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(5, Math.max(1, found.length)) * 20) }, found.slice(0, 60).map(({ id, name }) => studio.row({ id: `private.pick.${id}`, label: name, onPress: () => put([...list, made(id)], name) })))]),
    ];
  }
  #next(host: PrivatePanelHost, entry: AreaConditionContent): AreaConditionContent | null {
    if ('localStanding' in entry) {
      const { holder, atLeast } = entry.localStanding;
      return { localStanding: { holder, atLeast: atLeast === 'Known' ? 'Friend' : atLeast === 'Friend' ? 'One of ours' : 'Known' } };
    }
    if ('questState' in entry) return { questState: { ...entry.questState, state: entry.questState.state === 'active' ? 'turned_in' : 'active' } }; if (!('guild' in entry)) return null;
    const { rankAtLeast, ...guild } = entry.guild, ranks = host.guilds().find(({ id }) => id === guild.id)?.ranks ?? [], next = ranks[rankAtLeast === undefined ? 0 : ranks.findIndex(({ id }) => id === rankAtLeast) + 1]; return { guild: { ...guild, ...(next ? { rankAtLeast: next.id } : {}) } };
  }
  /** Without anybody it is the guards who mind it, and nobody is there to throw out or to attack. */
  #people(host: PrivatePanelHost, area: PrivateAreaDefinition): UiElement[] {
    const { studio } = ui, words = this.#find.snapshot().value.trim().toLowerCase(), people = host.people(), has = (id: string) => area.belongs.some(other => other === id), list = [...people.filter(({ id }) => has(id)), ...people.filter(({ id, name }) => !has(id) && name.toLowerCase().includes(words))].slice(0, 60);
    const put = (belongs: PrivateAreaDefinition['belongs']) => host.change('whose place it is', { ...area, belongs, minds: belongs.length === 0 ? area.minds === 'own' ? 'guards' : area.minds : area.belongs.length === 0 && area.minds === 'guards' ? 'own' : area.minds, ...(belongs.length === 0 ? { answer: 'guard' as const } : {}) });
    const mind = (minds: PrivateAreaDefinition['minds'], label: string) => studio.word({ id: `private.minds.${minds}`, label, chosen: area.minds === minds, disabled: !host.writable || (minds === 'own' && area.belongs.length === 0), onPress: () => host.change('who minds it', { ...area, minds }) });
    return [ui.input({ id: 'private.find', label: 'Find somebody', placeholder: 'part of the name', editor: this.#find, layout: wide }), ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(6, Math.max(1, list.length)) * 26) }, list.map(({ id, name, words: work }) => studio.row({ id: `private.person.${id}`, label: name, ...(work ? { words: work } : {}), chosen: has(id), after: has(id) ? 'Yes' : '', disabled: !host.writable, onPress: () => put(has(id) ? area.belongs.filter(other => other !== id) : [...area.belongs, id as `npc:${string}`]) }))),
      studio.quiet('Who minds it? Guards always do.'), row([mind('own', 'These'), mind('anybody', 'Anybody'), mind('guards', 'Only guards')], 2)];
  }
}
