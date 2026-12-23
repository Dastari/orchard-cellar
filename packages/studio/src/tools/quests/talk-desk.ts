import type { QuestContentDefinition, QuestTalkAnswerContent, QuestTalkContent, QuestTalkPageContent } from '@orchard/sim/quest-engine';
import { ui, uiFixed, type UiElement } from '@orchard/ui/studio';
import { count, push, row, type QuestDesk } from './desk.js';
import { addAnswer, addPage, addTalk, answersOf, changeAnswerOf, changePage, changeTalk, lineOfAnswer, ownTalk, ownTalks, pullLine, removeAnswer, removePage, type OwnTalk, type TalkAnswerPlace } from './own-talk.js';
import { stageTitle } from './words.js';

type Quest = QuestContentDefinition;
/** What lies open: a talk, a letter of it, an answer in that letter. */
export interface TalkSpot { readonly talk: string; readonly page?: string; readonly answer?: string }
export interface TalkDeskHost { readonly desk: QuestDesk; readonly writable: () => boolean; readonly refresh: () => void; readonly change: (was: Quest, name: string, quest: Quest, more?: boolean) => boolean }

const wide = { width: 'grow' } as const, ENDS = '@ends', MENU = 'menu', NEW = '@new';
const WHEN = [['always', 'As long as this stage lasts'], ['open', 'While it is not all done'], ['done', 'When all is done']] as const;
const short = (words: string, most = 34): string => words.length <= most ? words : `${words.slice(0, most - 2).trimEnd()}..`;

/** The talk that is written in the quest: a list of letters, one letter, or one answer, whichever is open. */
export class QuestTalkDesk {
  spot: TalkSpot | null = null;
  constructor(readonly host: TalkDeskHost) {}
  go(spot: TalkSpot | null): void { const { desk } = this.host; desk.settle(); desk.open = null; this.spot = spot; this.host.refresh(); }
  /** One step out. False when nothing lies open. */
  back(): boolean { const { spot } = this; if (!spot) return false; this.go(spot.answer ? { talk: spot.talk, page: spot.page! } : null); return true; }

  /** The rows of one stage, or of the offer. */
  list(quest: Quest, stage?: string): UiElement[] {
    const { desk } = this.host, { words } = desk, all = ownTalks(quest).filter(entry => entry.stage === stage);
    const when = ({ goals, conditions }: QuestTalkContent) => [goals === 'open' ? 'while it is not done' : goals === 'done' ? 'when all is done' : '', conditions?.length ? `if ${conditions.map(part => words.condition(part)).join(', and ')}` : ''].filter(Boolean).join(', ');
    return [...all.map(({ talk }) => ui.studio.row({ id: `quest.talks.${talk.id}`, label: `${words.person(talk.npc)}${when(talk) ? `, ${when(talk)}` : ''}`, words: talk.pages[0]!.body, picture: desk.host.face(talk.npc), after: count(talk.pages.length, 'letter'), onPress: () => this.go({ talk: talk.id }) })),
      ...(stage === undefined ? [] : [desk.add(`quest.talks.${stage}.add`, all.length ? 'Somebody else speaks' : 'Somebody speaks', () => desk.aPerson('Who speaks?', npc => { const made = addTalk(quest, stage, npc); if (this.host.change(quest, 'somebody speaks', made.quest)) this.go({ talk: made.id }); }, quest.giver))])];
  }
  /** What lies open, or null for the list. */
  page(quest: Quest): UiElement[] | null {
    const { spot } = this, found = spot && ownTalk(quest, spot.talk); if (!found) { this.spot = null; return null; }
    const page = found.talk.pages.find(({ id }) => id === spot.page) ?? found.talk.pages[0]!, answer = page.answers?.find(({ id }) => id === spot.answer);
    return answer ? this.#answer(quest, found, page, answer) : this.#letter(quest, found, page);
  }

  #out(id: string, label: string, spot: TalkSpot | null): UiElement { return ui.button({ id, label, icon: 'left', size: 'sm', onPress: () => this.go(spot) }); }
  #letter(quest: Quest, { talk, stage }: OwnTalk, page: QuestTalkPageContent): UiElement[] {
    const { desk } = this.host, { words } = desk, first = talk.pages[0]!, begins = page === first, key = `quest.say.${talk.id}.${page.id}`, name = words.person(talk.npc);
    const onTalk = (what: string, make: (was: QuestTalkContent) => QuestTalkContent, more?: boolean) => this.host.change(quest, what, changeTalk(quest, talk.id, make), more), onPage = (what: string, make: (was: QuestTalkPageContent) => QuestTalkPageContent, more?: boolean) => this.host.change(quest, what, changePage(quest, talk.id, page.id, make), more);
    const variants = page.variants ?? [], variant = (at: number, make: (was: typeof variants[number]) => typeof variants[number]) => ({ variants: variants.map((entry, index) => index === at ? make(entry) : entry) });
    return [row([this.#out('quest.say.out', 'All talk', null), ...(begins ? [] : [this.#out('quest.say.first', 'First letter', { talk: talk.id })])]),
      ...(begins ? [desk.pickButton(`${key}.who`, 'Speaks', name, () => desk.aPerson('Who speaks?', npc => onTalk('who speaks', was => ({ ...was, npc })), talk.npc)),
        desk.text(`${key}.label`, 'Players say', talk.label ?? '', label => onTalk('how it begins', was => ({ ...was, label: label || undefined as never }), true), { most: 80, none: quest.title }),
        ...(stage === undefined ? [] : [row([ui.text('When', { layout: { width: uiFixed(58) } }), ui.select({ id: `${key}.when`, label: 'When', value: talk.goals ?? 'always', size: 'md', disabled: !this.host.writable(), options: WHEN.map(([value, label]) => ({ value, label })), layout: wide, onChange: goals => onTalk('when they speak', was => ({ ...was, goals: goals === 'always' ? undefined as never : goals as 'open' })) })])]),
        ...desk.conditions(`${key}.if`, talk.conditions ?? [], quest.id, (what, conditions, more) => onTalk(what, was => ({ ...was, conditions }), more))]
        : [desk.pickButton(`${key}.who`, 'Speaks', page.speaker ?? name, () => desk.aPerson('Who says it?', npc => onPage('who says it', was => ({ ...was, speaker: npc === talk.npc ? undefined as never : words.person(npc) }))))]),
      ui.heading(`What ${page.speaker ?? name} says`), desk.letter(`${key}.body`, `What ${page.speaker ?? name} says`, page.body, body => onPage('letter', was => ({ ...was, body }), true), 5),
      ...variants.flatMap((entry, at) => [ui.studio.quiet(`Other words${variants.length > 1 ? ` ${at + 1}` : ''}, if`), ...desk.conditions(`${key}.other.${at}`, entry.conditions, quest.id, (what, conditions, more) => onPage(what, was => ({ ...was, ...(conditions.length ? variant(at, old => ({ ...old, conditions })) : { variants: variants.filter((_, index) => index !== at) }) }), more)),
        desk.letter(`${key}.other.${at}.body`, 'Other words', entry.body, body => onPage('letter', was => ({ ...was, ...variant(at, old => ({ ...old, body })) }), true), 3)]),
      desk.add(`${key}.other.add`, 'Other words, if something is so', () => desk.aCondition('What must be so?', quest.id, part => onPage('other words', was => ({ ...was, variants: [...variants, { conditions: [part], body: page.body }] })))),
      ui.heading(page.answers?.length ? 'What the player can say' : 'The talk ends here'),
      ...(page.answers ?? []).map(answer => ui.studio.row({ id: `${key}.answer.${answer.id}`, label: answer.label, words: this.#leads(quest, { talk, ...(stage === undefined ? {} : { stage }) }, answer), picture: { icon: answer.pulls ? 'check' : answer.effects?.length ? 'collect' : answer.to ? 'right' : 'dot' }, after: 'Change', onPress: () => this.go({ talk: talk.id, page: page.id, answer: answer.id }) })),
      ui.button({ id: `${key}.answer.add`, label: 'One more answer', icon: 'plus', size: 'sm', disabled: !this.host.writable(), layout: wide, onPress: () => { const made = addAnswer(quest, talk.id, page.id, 'Tell me more.'); if (this.host.change(quest, 'new answer', made.quest)) this.go({ talk: talk.id, page: page.id, answer: made.id }); } }),
      ...(begins && talk.pages.length > 1 ? [ui.heading('Letters that follow'), ...talk.pages.slice(1).map(other => ui.studio.row({ id: `${key}.page.${other.id}`, label: short(other.body), words: this.#after(talk, other.id), picture: { icon: 'info' }, onPress: () => this.go({ talk: talk.id, page: other.id }) }))] : []),
      row([push(), desk.drop(`${key}.away`, begins ? 'Take the talk away' : 'Take the letter away', () => { const less = begins ? changeTalk(quest, talk.id, null) : removePage(quest, talk.id, page.id); if (this.host.change(quest, begins ? 'talk taken away' : 'letter taken away', less)) this.go(begins ? null : { talk: talk.id }); })])];
  }
  #after(talk: QuestTalkContent, page: string): string { const before = answersOf(talk).filter(({ to }) => to === page).map(({ label }) => `"${label}"`); return before.length ? `After ${short(before.join(' or '), 60)}` : 'No answer leads here'; }
  /** What an answer does, in a line. */
  #leads(quest: Quest, { talk, stage }: OwnTalk, answer: QuestTalkAnswerContent): string {
    const { words } = this.host.desk, does = this.#does(quest, stage, answer), to = answer.to === undefined ? 'The talk ends' : answer.to === MENU ? 'Back to everything else' : `Then "${short(talk.pages.find(({ id }) => id === answer.to)?.body ?? 'A letter that is gone', 40)}"`;
    return [...(does ? [does] : []), ...(answer.effects ?? []).map(effect => words.effect(effect).text), ...(answer.conditions?.length ? [`Only if: ${answer.conditions.map(part => words.condition(part)).join(', and ')}`] : []), to].join('. ');
  }
  #does(quest: Quest, stage: string | undefined, answer: QuestTalkAnswerContent): string {
    if (!answer.pulls) return ''; if (answer.pulls.kind === 'accept') return 'Takes the quest'; const line = lineOfAnswer(quest.stages.find(({ id }) => id === stage), answer);
    return answer.pulls.kind === 'handIn' ? 'Hands it in' : line ? `On to ${stageTitle(quest, line.to)}` : 'A way that is gone';
  }
  #answer(quest: Quest, own: OwnTalk, page: QuestTalkPageContent, answer: QuestTalkAnswerContent): UiElement[] {
    const { desk } = this.host, { talk } = own, place: TalkAnswerPlace = { talk: talk.id, page: page.id, answer: answer.id }, key = `quest.say.${talk.id}.${page.id}.${answer.id}`, stage = quest.stages.find(({ id }) => id === own.stage), back: TalkSpot = { talk: talk.id, page: page.id };
    const set = (what: string, make: (was: QuestTalkAnswerContent) => QuestTalkAnswerContent, more?: boolean) => this.host.change(quest, what, changeAnswerOf(quest, place, make), more), next = talk.pages.find(({ id }) => id === answer.to), line = lineOfAnswer(stage, answer);
    const leads = () => ({ title: 'What comes then?', chosen: answer.to ?? ENDS, all: [{ id: NEW, name: 'A new letter', picture: { icon: 'plus' } as const }, { id: ENDS, name: 'The talk ends', picture: { icon: 'cross' } as const }, { id: MENU, name: 'Back to everything else', words: 'What this person has to say otherwise', picture: { icon: 'list' } as const }, ...talk.pages.map(({ id, body }) => ({ id, name: short(body, 40), words: id === page.id ? 'This letter again' : 'A letter of this talk', picture: { icon: 'info' } as const }))],
      pick: (to: string) => { if (to === NEW) { const made = addPage(quest, place); if (this.host.change(quest, 'new letter', made.quest)) this.go({ talk: talk.id, page: made.id }); } else set('where it leads', was => ({ ...was, to: to === ENDS ? undefined as never : to })); } });
    const does = () => ({ title: 'What does it do?', chosen: answer.pulls === undefined ? ENDS : answer.pulls.kind === 'accept' ? 'accept' : line?.id ?? '', all: [{ id: ENDS, name: 'Nothing, it is only talk', picture: { icon: 'info' } as const }, ...(stage === undefined ? [{ id: 'accept', name: 'Takes the quest', picture: { icon: 'check' } as const }] : stage.lines.map(({ id, to, trigger }) => ({ id, name: `${trigger.kind === 'handIn' ? 'Hands it in, on to' : 'On to'} ${stageTitle(quest, to)}`, words: trigger.kind === 'done' ? 'This way opens by itself now. Then it waits for the answer.' : trigger.kind === 'choice' ? 'A way that waits for an answer' : 'When all is done', picture: { icon: 'swap' } as const })))],
      pick: (what: string) => { if (what === 'accept') set('what it does', was => ({ ...was, pulls: { kind: 'accept' }, tone: 'accept' })); else this.host.change(quest, 'what it does', pullLine(quest, place, what === ENDS ? null : what)); } });
    return [row([this.#out('quest.say.out', 'Back to the letter', back)]), ui.studio.quiet(`${page.speaker ?? desk.words.person(talk.npc)}: ${short(page.body, 70)}`, { layout: wide }),
      ui.heading('The player says'), desk.letter(`${key}.label`, 'What the player says', answer.label, label => set('answer', was => ({ ...was, label: label.replace(/\s+/gu, ' ').trim().slice(0, 120) }), true), 2),
      desk.pickButton(`${key}.to`, 'Then', answer.to === undefined ? 'The talk ends' : answer.to === MENU ? 'Back to everything else' : next ? short(next.body, 24) : 'A letter that is gone', leads), ...(next && next !== page ? [ui.studio.row({ id: `${key}.next`, label: 'Read that letter', picture: { icon: 'right' }, onPress: () => this.go({ talk: talk.id, page: next.id }) })] : []),
      desk.pickButton(`${key}.does`, 'It does', this.#does(quest, own.stage, answer) || 'Nothing more', does),
      ...(stage === undefined ? [] : [ui.heading('What happens'), ...desk.effects(`${key}.do`, answer.effects ?? [], (what, effects, more) => set(what, was => ({ ...was, effects }), more))]),
      ui.heading('Who can say it'), ...desk.conditions(`${key}.if`, answer.conditions ?? [], quest.id, (what, conditions, more) => set(what, was => ({ ...was, conditions }), more)),
      ...(answer.conditions?.length || answer.pulls && answer.pulls.kind !== 'accept' ? [desk.text(`${key}.lacks`, 'If not', answer.lacks ?? '', lacks => set('the reason', was => ({ ...was, lacks: lacks || undefined as never }), true), { most: 80, none: 'It is not shown' }), ui.studio.quiet(answer.lacks ? 'It is grey and says this.' : 'Write a reason, and it is grey and says why.')] : []),
      row([push(), desk.drop(`${key}.away`, 'Take the answer away', () => { if (this.host.change(quest, 'answer taken away', removeAnswer(quest, place))) this.go(back); })])];
  }
}
