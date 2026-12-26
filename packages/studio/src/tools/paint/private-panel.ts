import { CanvasTextEditor, ui, uiFixed, type UiElement } from '@orchard/ui/studio';
import { paintPrivateSample, PRIVATE_SAMPLE } from '../map/paint-overlays.js';

/** What the Private tool sets about one area, in the words of the panel. The screens turn it into the content row and back. */
export type PrivateLine = 'yellow' | 'red';
export type PrivateAnswer = 'guard' | 'out' | 'strike';
export type PrivateEntry =
  | { readonly kind: 'guild'; readonly id: string; readonly rank?: string }
  | { readonly kind: 'quest'; readonly id: string; readonly state: 'active' | 'complete' }
  | { readonly kind: 'invitation'; readonly id: string }
  | { readonly kind: 'debt' };
export interface PrivateHours { readonly from: number; readonly to: number }
export interface PrivateRule {
  readonly name: string; readonly line: PrivateLine;
  /** Everybody may be there at these hours. Absent: at no hour. */ readonly open?: PrivateHours;
  readonly guests: readonly PrivateEntry[]; /** They never may, whatever the other list says. */ readonly never: readonly PrivateEntry[];
  readonly owners: readonly string[]; readonly answer: PrivateAnswer;
  /** Where one is led. Absent: to the door of the house. */ readonly out?: { readonly tileX: number; readonly tileY: number };
}
/** Whom one looks at the area as. */
export type PrivateEyes = 'stranger' | 'member';
export type PrivatePage = 'guests' | 'never' | 'owners' | 'answer' | null;
interface Choice { readonly id: string; readonly name: string; readonly words?: string }

/** What the panel needs of the screen it stands on. Both screens give the same. */
export interface PrivatePanelHost {
  readonly rule: PrivateRule | null; readonly writable: boolean; readonly tall: number;
  /** Beside "Up on a deck", or instead of it: "The whole room". */ readonly place: readonly UiElement[];
  /** Whether the area needs a place to lead people to, because no door of a house does it. */ readonly needsOut: boolean;
  /** What the area looks like now to whoever one looks as, in a few words. */ readonly seen: string;
  guilds(): readonly (Choice & { readonly ranks: readonly Choice[] })[]; quests(): readonly Choice[]; invitations(): readonly Choice[]; people(): readonly Choice[];
  change(name: string, rule: PrivateRule, more?: boolean): void;
  /** Goes back to the list. */ leave(): void; pointOut(): void; wayOut(): void; remove(): void; refresh(): void;
}

export const PRIVATE_LINES: readonly { readonly id: PrivateLine; readonly name: string; readonly words: string }[] = [
  { id: 'yellow', name: 'Yellow line', words: 'One is not allowed here.' }, { id: 'red', name: 'Red line', words: 'One is attacked on sight.' }];
export const PRIVATE_ANSWERS: readonly { readonly id: PrivateAnswer; readonly name: string; readonly words: string }[] = [
  { id: 'guard', name: 'Call the guard', words: 'They ask one to leave, twice. Then they call the town guard.' }, { id: 'out', name: 'Throw one out', words: 'They warn first. Then they lead one out themselves.' }, { id: 'strike', name: 'Strike', words: 'No word before it. Somebody new is led out and never struck.' }];
const WIDE = 228, wide = { width: 'grow' } as const;
const row = (children: UiElement[], gap: 2 | 4 | 8 = 4): UiElement => ui.flex({ direction: 'row', gap, width: 'grow', align: 'center', shrink: 0 }, children);
const hours = ({ from, to }: PrivateHours): string => `${from} to ${to}`;
const named = (list: readonly Choice[], id: string): string => list.find(entry => entry.id === id)?.name ?? id;

const samples = new Map<PrivateLine, HTMLCanvasElement>();
function sampleOf(line: PrivateLine): HTMLCanvasElement { let canvas = samples.get(line); if (!canvas) { canvas = document.createElement('canvas'); paintPrivateSample(canvas, line); samples.set(line, canvas); } return canvas; }
const sample = (line: PrivateLine): UiElement => ui.studio.picture({ label: '', picture: () => { const image = sampleOf(line), { width, height } = image; return { image, frame: { x: 0, y: 0, width, height }, density: PRIVATE_SAMPLE.density }; }, layout: { width: uiFixed(PRIVATE_SAMPLE.width), height: uiFixed(12) } });

/** The words of an entry of a list: "The Mages, from Adept". */
export function privateEntryWords(host: Pick<PrivatePanelHost, 'guilds' | 'quests' | 'invitations'>, entry: PrivateEntry): string {
  if (entry.kind === 'debt') return 'Whoever owes the town'; if (entry.kind === 'invitation') return `Invited by ${named(host.invitations(), entry.id)}`;
  if (entry.kind === 'quest') return `${named(host.quests(), entry.id)}, ${entry.state === 'active' ? 'on the way' : 'done'}`;
  const guild = host.guilds().find(({ id }) => id === entry.id); return entry.rank === undefined ? `Members of ${guild?.name ?? entry.id}` : `${guild?.name ?? entry.id}, from ${named(guild?.ranks ?? [], entry.rank)}`;
}

/** The one panel of the Private tool. It stands on the map and in a room alike. */
export class PrivatePanel {
  page: PrivatePage = null; eyes: PrivateEyes = 'stranger'; hour = 12; /** Whether the stage shows the line as a player sees it. */ looking = false; sure = false;
  #adding: PrivateEntry['kind'] | null = null; #name: CanvasTextEditor | null = null; #known: string | null = null; readonly #find: CanvasTextEditor;
  constructor(readonly host: () => PrivatePanelHost) { this.#find = new CanvasTextEditor({ maxLength: 40, onChange: () => this.host().refresh() }); }
  rest(): void { this.page = null; this.#adding = null; this.sure = false; this.looking = false; }
  open(page: PrivatePage): void { this.page = page; this.#adding = null; this.sure = false; this.host().refresh(); }
  #editor(rule: PrivateRule): CanvasTextEditor {
    if (this.#name === null || (this.#known !== rule.name && this.#name.snapshot().value.trim() !== rule.name)) this.#name = new CanvasTextEditor({ value: rule.name, maxLength: 40, onChange: () => { const { host } = this, now = host().rule, name = this.#name!.snapshot().value.trim(); if (now && name !== '' && name !== now.name) { this.#known = name; host().change(`name ${name}`, { ...now, name }, true); } } });
    this.#known = rule.name; return this.#name;
  }

  window(): UiElement {
    const host = this.host(), { rule } = host; if (rule === null) return ui.window({ id: 'private.panel', title: 'Private', frame: 'glass', layout: { width: uiFixed(WIDE), gap: 4 }, children: [ui.text('Choose an area, or make a new one.', { wrap: true, layout: wide })] });
    const back = (title: string, children: UiElement[]) => ui.window({ id: 'private.panel', title, frame: 'glass', onClose: () => this.open(null), layout: { width: uiFixed(WIDE), gap: 4 }, children: [...children, ui.button({ id: 'private.back', label: 'Done', icon: 'check', size: 'md', layout: wide, onPress: () => this.open(null) })] });
    if (this.page === 'guests') return back('Who may come in', this.#guests(host, rule)); if (this.page === 'never') return back('Who never may', this.#list(host, rule, 'never'));
    if (this.page === 'owners') return back('Whose place it is', this.#owners(host, rule)); if (this.page === 'answer') return back('What they do', PRIVATE_ANSWERS.map(({ id, name, words }) => ui.studio.row({ id: `private.answer.${id}`, label: name, words, lines: 2, chosen: rule.answer === id, disabled: !host.writable, onPress: () => host.change(name.toLowerCase(), { ...rule, answer: id }) })));
    return ui.window({ id: 'private.panel', title: 'Private', frame: 'glass', onClose: () => host.leave(), layout: { width: uiFixed(WIDE), gap: 4 }, children: this.#main(host, rule) });
  }

  #main(host: PrivatePanelHost, rule: PrivateRule): UiElement[] {
    const { studio } = ui, line = PRIVATE_LINES.find(({ id }) => id === rule.line)!, answer = PRIVATE_ANSWERS.find(({ id }) => id === rule.answer)!, low = host.tall < 330;
    const guests = [...(rule.open ? [`Everybody, ${hours(rule.open)}`] : []), ...rule.guests.map(entry => privateEntryWords(host, entry))], never = rule.never.map(entry => privateEntryWords(host, entry)), owners = rule.owners.map(id => named(host.people(), id));
    const fact = (page: Exclude<PrivatePage, null>, label: string, words: string, tone?: 'warn') => low ? studio.row({ id: `private.${page}`, label, after: words, ...(tone ? { tone } : {}), onPress: () => this.open(page) }) : studio.row({ id: `private.${page}`, label, words, after: '>', ...(tone ? { tone } : {}), onPress: () => this.open(page) });
    return [
      ui.input({ id: 'private.name', label: 'Its name, as the sign says it', placeholder: 'the store room', editor: this.#editor(rule), layout: wide }),
      ...(host.place.length > 0 ? [row([...host.place])] : []),
      row(PRIVATE_LINES.map(({ id, name }) => studio.word({ id: `private.line.${id}`, label: name, bold: true, chosen: rule.line === id, disabled: !host.writable, layout: { width: 'grow' }, onPress: () => host.change(name.toLowerCase(), { ...rule, line: id, answer: id === 'red' ? 'strike' : rule.answer === 'strike' ? 'guard' : rule.answer }) })), 2),
      row([sample(rule.line), studio.quiet(line.words, { layout: wide })]),
      fact('guests', 'Who may come in', guests.join('. ') || 'Nobody else'), fact('never', 'Who never may', never.join('. ') || 'Nobody on this list'),
      fact('owners', 'Whose place it is', owners.join(', ') || 'Choose somebody', owners.length === 0 ? 'warn' : undefined), fact('answer', 'What they do', answer.name),
      studio.row({ id: 'private.out', label: 'Where one is led', ...(low ? { after: this.#out(host, rule) } : { words: this.#out(host, rule), after: '>' }), ...(host.needsOut && rule.out === undefined ? { tone: 'warn' as const } : {}), onPress: () => host.pointOut() }),
      ui.text('A look at it', { role: 'header' }),
      row([studio.word({ id: 'private.as.stranger', label: 'Stranger', picture: { glyph: 'eye' }, chosen: this.looking && this.eyes === 'stranger', onPress: () => this.#look('stranger') }), studio.word({ id: 'private.as.member', label: 'Member', picture: { glyph: 'eye' }, chosen: this.looking && this.eyes === 'member', onPress: () => this.#look('member') }),
        ui.flex({ width: 'grow' }, []), ...this.#steps('private.hour', `at ${this.hour}`, by => { this.hour = (this.hour + by + 24) % 24; this.looking = true; host.refresh(); })], 2),
      ...(this.looking ? [ui.text(host.seen, { wrap: true, layout: wide })] : []),
      row([ui.button({ id: 'private.way', label: 'Does one get out?', size: 'md', layout: wide, onPress: () => host.wayOut() }), ui.button({ id: 'private.away', label: this.sure ? 'Yes, open it' : 'Open to all', tone: this.sure ? 'danger' : 'neutral', size: 'md', disabled: !host.writable, onPress: () => { if (this.sure) { this.rest(); host.remove(); } else { this.sure = true; host.refresh(); } } })]),
    ];
  }
  #out(host: PrivatePanelHost, rule: PrivateRule): string { return rule.out ? `${rule.out.tileX}, ${rule.out.tileY}` : host.needsOut ? 'Press here, then the map' : 'The door of the house'; }
  #look(eyes: PrivateEyes): void { this.looking = !(this.looking && this.eyes === eyes); this.eyes = eyes; this.host().refresh(); }
  #steps(id: string, label: string, onPress: (by: 1 | -1) => void): UiElement[] {
    const { studio } = ui; return [studio.word({ id: `${id}.less`, label: '-', bold: true, onPress: () => onPress(-1) }), ui.text(label, { layout: { width: uiFixed(label.length < 3 ? 12 : 26) } }), studio.word({ id: `${id}.more`, label: '+', bold: true, onPress: () => onPress(1) })];
  }
  #guests(host: PrivatePanelHost, rule: PrivateRule): UiElement[] {
    const { open } = rule, { studio } = ui, set = (next: PrivateHours | undefined, more: boolean) => { const { open: _open, ...rest } = rule; host.change('open hours', next ? { ...rest, open: next } : rest, more); };
    return [studio.row({ id: 'private.open', label: 'Everybody, at some hours', after: open ? 'Yes' : 'No', chosen: open !== undefined, disabled: !host.writable, onPress: () => set(open ? undefined : { from: 7, to: 21 }, false) }),
      ...(open ? [row([studio.quiet('From'), ...this.#steps('private.from', String(open.from), by => set({ ...open, from: (open.from + by + 24) % 24 }, true)), ui.flex({ width: 'grow' }, []), studio.quiet('to'), ...this.#steps('private.to', String(open.to), by => set({ ...open, to: (open.to + by + 24) % 24 }, true))], 2)] : []),
      ...this.#list(host, rule, 'guests')];
  }
  /** One list, to let in or to keep out. The two look alike, and one entry is added the same way to both. */
  #list(host: PrivatePanelHost, rule: PrivateRule, side: 'guests' | 'never'): UiElement[] {
    const { studio } = ui, list = rule[side], put = (next: readonly PrivateEntry[], name: string) => { this.#adding = null; host.change(name, { ...rule, [side]: next }); };
    const add = (kind: PrivateEntry['kind'], label: string) => studio.word({ id: `private.${side}.add.${kind}`, label, picture: { icon: 'plus' }, chosen: this.#adding === kind, disabled: !host.writable, onPress: () => { if (kind === 'debt') { if (!list.some(entry => entry.kind === 'debt')) put([...list, { kind: 'debt' }], 'whoever owes the town'); return; } this.#adding = this.#adding === kind ? null : kind; host.refresh(); } });
    const from = this.#adding === 'guild' ? host.guilds() : this.#adding === 'quest' ? host.quests() : this.#adding === 'invitation' ? host.invitations() : [], words = this.#find.snapshot().value.trim().toLowerCase(), found = from.filter(({ name }) => name.toLowerCase().includes(words));
    const entry = (id: string): PrivateEntry => this.#adding === 'quest' ? { kind: 'quest', id, state: 'active' } : { kind: this.#adding as 'guild' | 'invitation', id };
    return [
      studio.quiet(side === 'guests' ? 'One of these is enough:' : 'One of these is enough, and it always wins:'),
      ...(list.length === 0 ? [ui.text('Nobody yet.')] : list.map((one, index) => studio.row({ id: `private.${side}.${index}`, label: privateEntryWords(host, one), picture: { icon: one.kind === 'guild' ? 'bag' : one.kind === 'quest' ? 'list' : one.kind === 'debt' ? 'warn' : 'check' },
        // A press on the row goes through its ranks, or from "on the way" to "done".
        ...(one.kind === 'guild' || one.kind === 'quest' ? { onPress: () => put(list.map(other => other === one ? this.#next(host, one) : other), 'the list') } : {}), children: [studio.word({ id: `private.${side}.${index}.away`, label: 'x', bold: true, disabled: !host.writable, onPress: () => put(list.filter(other => other !== one), 'the list') })] }))),
      row([add('guild', 'Guild'), add('quest', 'Quest')], 2), row([add('invitation', 'Invitation'), ...(side === 'never' ? [add('debt', 'Owes the town')] : [])], 2),
      ...(from.length === 0 ? [] : [...(from.length > 6 ? [ui.input({ id: 'private.find', label: 'Find', placeholder: 'part of the name', editor: this.#find, layout: wide })] : []), ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(5, Math.max(1, found.length)) * 20) }, found.slice(0, 60).map(({ id, name }) => studio.row({ id: `private.pick.${id}`, label: name, onPress: () => put([...list, entry(id)], name) })))]),
    ];
  }
  #next(host: PrivatePanelHost, entry: Extract<PrivateEntry, { kind: 'guild' | 'quest' }>): PrivateEntry {
    if (entry.kind === 'quest') return { ...entry, state: entry.state === 'active' ? 'complete' : 'active' };
    const ranks = host.guilds().find(({ id }) => id === entry.id)?.ranks ?? [], next = ranks[entry.rank === undefined ? 0 : ranks.findIndex(({ id }) => id === entry.rank) + 1]; return { kind: 'guild', id: entry.id, ...(next ? { rank: next.id } : {}) };
  }
  #owners(host: PrivatePanelHost, rule: PrivateRule): UiElement[] {
    const words = this.#find.snapshot().value.trim().toLowerCase(), people = host.people(), has = (id: string) => rule.owners.includes(id), list = [...people.filter(({ id }) => has(id)), ...people.filter(({ id, name }) => !has(id) && name.toLowerCase().includes(words))].slice(0, 60);
    return [ui.input({ id: 'private.find', label: 'Find somebody', placeholder: 'part of the name', editor: this.#find, layout: wide }), ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(6, Math.max(1, list.length)) * 26) }, list.map(({ id, name, words: work }) => ui.studio.row({ id: `private.owner.${id}`, label: name, words: work ?? '', chosen: has(id), after: has(id) ? 'Yes' : '', disabled: !host.writable, onPress: () => host.change('whose place it is', { ...rule, owners: has(id) ? rule.owners.filter(other => other !== id) : [...rule.owners, id] }) })))];
  }
}
