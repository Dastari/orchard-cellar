import { named, sceneEnds } from './scene-way.js';
import type { ContentRegistry } from '@orchard/sim';
import { isQuestFigure, isQuestOwn, QUEST_OWN } from '@orchard/sim/quest-engine';
import type { QuestConditionContent, QuestContentDefinition, QuestEffectContent, QuestGoalContent, QuestItemAmountContent, QuestLineContent, QuestRewardContent } from '@orchard/sim/quest-engine';
import type { UiStudioBoardCard } from '@orchard/ui/studio';

export type QuestIcon = UiStudioBoardCard['rows'][number]['icon'];
export interface Said { readonly icon: QuestIcon; readonly text: string }
type Names = Pick<ContentRegistry, 'items' | 'npcs' | 'quests' | 'crops' | 'creatures' | 'resources' | 'statistics' | 'spells' | 'recipes' | 'places' | 'enemies' | 'guilds'>;

/** Work that is counted, as an author picks it: only what the world really counts today. `of` says what it is done with. */
export interface CountedWork { readonly id: string; readonly verb: string; readonly of: 'item' | 'crop' | 'creature' | 'resource' | 'enemy' | 'spell' | null; readonly what?: string }
export const COUNTED_WORK: readonly CountedWork[] = [
  { id: 'crops_harvested', verb: 'Harvest', of: 'crop' }, { id: 'crops_planted', verb: 'Plant', of: 'crop' }, { id: 'items_crafted', verb: 'Make', of: 'item' }, { id: 'food_cooked', verb: 'Cook', of: 'item' },
  { id: 'fish_caught', verb: 'Catch', of: 'item' }, { id: 'animals_hunted', verb: 'Hunt', of: 'creature' }, { id: 'enemies_defeated', verb: 'Defeat', of: 'enemy' }, { id: 'spells_cast', verb: 'Cast', of: 'spell' }, { id: 'ore_nodes_depleted', verb: 'Mine', of: 'resource' }, { id: 'resources_gathered', verb: 'Gather', of: 'resource' },
  { id: 'items_sold', verb: 'Sell', of: 'item' }, { id: 'items_bought', verb: 'Buy', of: 'item' }, { id: 'placeables_placed', verb: 'Put down', of: 'item' }, { id: 'trees_cut_down', verb: 'Cut down', of: null, what: 'trees' }, { id: 'rocks_broken', verb: 'Break', of: null, what: 'rocks' },
  { id: 'press_cycles_completed', verb: 'Press fruit', of: null, what: 'times' }, { id: 'bottles_produced', verb: 'Age', of: null, what: 'bottles' }, { id: 'farm_tiles_tilled', verb: 'Till', of: null, what: 'fields' }, { id: 'farm_tiles_watered', verb: 'Water', of: null, what: 'fields' },
  { id: 'creatures_driven_off', verb: 'Drive off', of: 'creature' }, { id: 'horse_mounts', verb: 'Mount a horse', of: null, what: 'times' }, { id: 'chests_opened', verb: 'Open', of: null, what: 'chests' },
];
export const ANY = { item: 'thing', crop: 'crop', creature: 'animal', resource: 'thing', enemy: 'enemy', spell: 'spell' } as const;
const FURNITURE = { seat: 'a seat', table: 'a table', lamp: 'a lamp', rug: 'a rug' } as const;
export const plain = (id: string): string => { const words = id.replace(/^[a-z]+:/u, '').replaceAll('_', ' '); return `${words[0]?.toUpperCase() ?? ''}${words.slice(1)}`; };
const listed = (parts: readonly string[]): string => parts.length < 2 ? parts[0] ?? 'nothing' : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)!}`;
export function money(bronze: number): string {
  const parts = [[Math.floor(bronze / 10_000), 'gold'], [Math.floor(bronze / 100) % 100, 'silver'], [bronze % 100, 'bronze']] as const, shown = parts.filter(([many]) => many > 0).map(([many, name]) => `${many} ${name}`);
  return shown.length ? shown.join(' ') : 'no money';
}
/** So long, as somebody says it. */
const span = (seconds: number): string => { const minutes = Math.floor(seconds / 60), rest = seconds % 60; return [minutes ? `${minutes} minute${minutes > 1 ? 's' : ''}` : '', rest ? `${rest} second${rest > 1 ? 's' : ''}` : ''].filter(Boolean).join(' and '); };
const clock = (minute: number): string => `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, '0')}`;

/** The words of the answer that takes this way. */
const spoken = (line: QuestLineContent, quest: QuestContentDefinition | undefined): string | undefined => {
  const stage = quest?.stages.find(({ lines }) => lines.some(({ id }) => id === line.id)), said = stage?.talks?.flatMap(({ pages }) => pages.flatMap(({ answers = [] }) => answers)).find(({ pulls }) => pulls?.kind === 'choice' && line.trigger.kind === 'choice' && pulls.choice === line.trigger.choice);
  return said && `"${said.label}"`;
};
/** Says every part of a quest the way a person would. The registry only gives the names. */
export class QuestWords {
  constructor(readonly registry: Names, readonly own: ReadonlyMap<string, string> = new Map()) {}
  /** The same words, which also know the people this quest brings along. */
  of(quest: QuestContentDefinition): QuestWords {
    const own = new Map(quest.stages.flatMap(({ shows }) => shows === undefined || typeof shows === 'string' ? [] : shows).filter(isQuestFigure).map(({ id, name }) => [`${QUEST_OWN}${id}`, name]));
    return new QuestWords(this.registry, own);
  }
  item(id: string): string { return this.registry.items.get(id)?.displayName ?? plain(id); }
  person(id: string): string { return this.registry.npcs.get(id)?.displayName ?? this.own.get(id) ?? (isQuestOwn(id) ? 'Somebody of this quest' : plain(id)); }
  quest(id: string): string { return this.registry.quests.get(id)?.title ?? plain(id); }
  place(id: string): string { return this.registry.places.get(id)?.name ?? plain(id); }
  guild(id: string): string { return this.registry.guilds?.get(id)?.displayName ?? plain(id); }
  guildRank(guildId: string, rankId: string): string { return this.registry.guilds?.get(guildId)?.ranks.find(({ id }) => id === rankId)?.name ?? plain(rankId); }
  things(items: readonly QuestItemAmountContent[]): string { return listed(items.map(({ item, count }) => `${count} ${this.item(item)}`)); }
  /** What counted work is done with. */
  subject(statistic: string, subject: string): string {
    const work = COUNTED_WORK.find(({ id }) => id === statistic); if (work?.of === null) return work.what ?? '';
    if (work?.of === 'crop') return this.registry.crops.get(`crop:${subject}`)?.displayName ?? plain(subject);
    if (work?.of === 'item') return this.item(`item:${subject}`);
    if (work?.of === 'enemy') return this.registry.enemies.get(`enemy:${subject}`)?.displayName ?? plain(subject);
    if (work?.of === 'spell') return this.registry.spells.get(`spell:${subject}`)?.name ?? plain(subject);
    return plain(subject);
  }
  goal(goal: QuestGoalContent): Said {
    switch (goal.kind) {
      case 'collect': return { icon: 'bag', text: `Bring ${this.things(goal.items)}` };
      case 'talk': return { icon: 'info', text: `Talk to ${goal.npcs.map(id => this.person(id)).join(' or ')}${goal.count > 1 ? `, ${goal.count} times` : ''}` };
      case 'location': return { icon: 'search', text: goal.label };
      case 'equipment': return { icon: 'lock', text: goal.category === 'weapon' ? 'Hold a weapon' : 'Wear body armour' };
      case 'furnishing': return { icon: 'box', text: `Put ${FURNITURE[goal.category]} in your room` };
      case 'action': return { icon: 'flame', text: goal.count > 1 ? `${goal.label}, ${goal.count} times` : goal.label };
      case 'statistic': {
        const work = COUNTED_WORK.find(({ id }) => id === goal.statisticKind), where = goal.place === undefined ? '' : ` at ${this.place(goal.place)}`;
        if (goal.anySubject === true && work?.of) return { icon: 'tools', text: `${work.verb} ${goal.count === 1 ? `any ${ANY[work.of]}` : work.of === 'spell' ? `any spell ${goal.count} times` : `${goal.count} ${ANY[work.of].replace(/y$/u, 'ie')}s of any kind`}${where}` };
        const many = this.subject(goal.statisticKind, goal.subjectKind), what = work?.of === null && goal.count === 1 ? many.replace(/s$/u, '') : many;
        return { icon: 'tools', text: work === undefined ? `${plain(this.registry.statistics.get(`statistic:${goal.statisticKind}`)?.name ?? goal.statisticKind)}: ${goal.count}${where}` : `${work.of === 'spell' ? `${work.verb} ${what}${goal.count > 1 ? ` ${goal.count} times` : ''}` : `${work.verb} ${goal.count} ${what}`.trim()}${where}` };
      }
      case 'give': return { icon: 'load', text: `Give ${goal.count} ${this.item(goal.item)} to ${goal.npcs.map(id => this.person(id)).join(' or ')}${goal.store === undefined ? '' : ', all players together'}` };
      case 'work': return { icon: 'tools', text: `${goal.steps.map(({ does, takes = [] }) => takes.length ? `${does} (${this.things(takes)})` : does).join(', then ')} at ${this.person(goal.thing)}` };
      case 'stay': return { icon: 'clock', text: `Stay at ${this.place(goal.place)} for ${span(goal.seconds)}` };
      case 'condition': return { icon: 'clock', text: this.condition(goal.when) };
      case 'days': return { icon: 'clock', text: `${goal.label}, on ${goal.days} days` };
    }
  }
  condition(asks: QuestConditionContent): string {
    if ('allOf' in asks) return asks.allOf.map(part => this.condition(part)).join(', and ');
    if ('anyOf' in asks) return asks.anyOf.map(part => this.condition(part)).join(', or ');
    if ('not' in asks) return `not: ${this.condition(asks.not)}`;
    if ('memory' in asks) return `remembers ${plain(asks.memory.key)}${asks.memory.equals === undefined ? '' : ` as ${String(asks.memory.equals)}`}`;
    if ('questState' in asks) return `${this.quest(asks.questState.quest)} is ${{ available: 'not begun', active: 'open', complete: 'ready to hand in', turned_in: 'done' }[asks.questState.state]}`;
    if ('questEnding' in asks) return `${this.quest(asks.questEnding.quest)} ended as ${plain(asks.questEnding.ending)}`;
    if ('guild' in asks) return `${this.guild(asks.guild.id)}: ${asks.guild.rankAtLeast !== undefined ? `at least ${this.guildRank(asks.guild.id, asks.guild.rankAtLeast)}` : asks.guild.membership ?? 'member'}`;
    if ('noGuild' in asks) return 'not in a guild';
    if ('standing' in asks) return `standing with ${asks.standing.with.startsWith('guild:') ? this.guild(asks.standing.with) : plain(asks.standing.with)} ${asks.standing.atLeast === undefined ? `up to ${asks.standing.atMost ?? 0}` : `at least ${asks.standing.atLeast}`}`;
    if ('knowsSpell' in asks) return `knows ${plain(asks.knowsSpell)}`;
    if ('knowsRecipe' in asks) return `knows how to make ${plain(asks.knowsRecipe)}`;
    if ('wears' in asks) return `wears ${this.item(asks.wears)}`;
    if ('hasItem' in asks) return `carries ${this.things([asks.hasItem])}`;
    if ('bronzeAtLeast' in asks) return `has ${money(asks.bronzeAtLeast)}`;
    if ('skillRank' in asks) return `${plain(asks.skillRank.skill)} at least ${asks.skillRank.atLeast}`;
    if ('statisticAtLeast' in asks) return `${plain(asks.statisticAtLeast.kind)} at least ${asks.statisticAtLeast.value}`;
    if ('timeOfDay' in asks) return `${clock(asks.timeOfDay.fromMinute)} to ${clock(asks.timeOfDay.toMinute)}`;
    if ('season' in asks) return `in ${asks.season}`;
    if ('weather' in asks) return `weather: ${asks.weather}`;
    if ('moon' in asks) return `moon: ${plain(asks.moon)}`;
    if ('partySizeAtLeast' in asks) return `${asks.partySizeAtLeast} players together`;
    if ('storeHolds' in asks) return `at least ${this.things([{ item: asks.storeHolds.item, count: asks.storeHolds.atLeast }])} from all players together`;
    return `is at ${this.place(asks.inPlace)}`;
  }
  effect(does: QuestEffectContent): Said {
    switch (does.kind) {
      case 'giveItems': return { icon: 'collect', text: `Gives ${this.things(does.items)}` };
      case 'takeItems': return { icon: 'load', text: `Takes ${this.things(does.items)}` };
      case 'removeQuestItems': return { icon: 'load', text: `Takes back ${this.things(does.items)}` };
      case 'placeSurfaceItem': return { icon: 'box', text: `Lays ${this.item(does.item)} on a table, only for this player` };
      case 'reward': return { icon: 'collect', text: this.reward(does.reward).map(({ text }) => text).join(', ') || 'Pays nothing' };
      case 'remember': return { icon: 'check', text: `Remembers ${plain(does.key)}` };
      case 'changeStanding': return { icon: 'plus', text: `${does.with.startsWith('guild:') ? this.guild(does.with) : plain(does.with)} ${does.amount < 0 ? '' : '+'}${does.amount}${does.duty === true ? ' (duty)' : ''}` };
      case 'joinGuild': return { icon: 'plus', text: `Joins ${this.guild(does.guild)}` };
      case 'leaveGuild': return { icon: 'cross', text: `Leaves ${this.guild(does.guild)}` };
      case 'finishGuild': return { icon: 'check', text: `Has finished ${this.guild(does.guild)}` };
      case 'setGuildRank': return { icon: 'up', text: `${this.guild(does.guild)}: ${this.guildRank(does.guild, does.rank)}` };
      case 'learnSpell': return { icon: 'plus', text: `Learns ${plain(does.spell)}` };
      case 'learnRecipe': return { icon: 'plus', text: `Learns to make ${plain(does.recipe)}` };
      case 'learnMixture': return { icon: 'plus', text: `Learns to mix ${plain(does.mixture)}` };
      case 'say': return { icon: 'info', text: `Thinks: "${does.body}"` };
    }
  }
  reward(pays: QuestRewardContent): readonly Said[] {
    return [
      ...(pays.bronze > 0 ? [{ icon: 'bag', text: money(pays.bronze) } as const] : []), ...(pays.items.length > 0 ? [{ icon: 'box', text: this.things(pays.items) } as const] : []),
      ...pays.experience.map(({ skill, amount }): Said => ({ icon: 'plus', text: `${plain(skill)} +${amount}` })), ...(pays.homesteadSizeTier === undefined ? [] : [{ icon: 'up', text: `A larger home, size ${pays.homesteadSizeTier}` } as const]),
    ];
  }
  /** What makes a player go this way, or nothing when it is simply the way on. */
  way(line: QuestLineContent, quest?: QuestContentDefinition): string | undefined {
    const { trigger } = line, asks = line.conditions?.map(part => this.condition(part)).join(', and ');
    const said = trigger.kind === 'handIn' ? 'Handed in' : trigger.kind === 'choice' ? spoken(line, quest) ?? plain(trigger.choice) : trigger.kind === 'timeout' ? 'Too late' : trigger.kind === 'scene' ? sceneEnd(trigger.ends, quest, line) : trigger.kind === 'event' ? `${plain(trigger.counter.statisticKind)}${trigger.place === undefined ? '' : ` at ${this.place(trigger.place)}`}` : undefined;
    return asks ? said === undefined ? `${asks[0]!.toUpperCase()}${asks.slice(1)}` : `${said}, if ${asks}` : said;
  }
}
/** What was answered in the scene to come to this end, or only that it is over. */
function sceneEnd(ends: string | undefined, quest: QuestContentDefinition | undefined, line: QuestLineContent): string {
  const scene = quest?.stages.find(({ lines }) => lines.some(({ id }) => id === line.id))?.scene, said = ends === undefined || scene === undefined || typeof scene === 'string' ? [] : sceneEnds(named(scene)).filter(entry => entry.ends === ends).map(({ after }) => after);
  return said.length === 0 || said.includes('') ? 'After the scene' : said.join(' or ');
}
export const stageTitle = (quest: QuestContentDefinition, id: string): string => {
  const stage = quest.stages.find(entry => entry.id === id), ending = quest.endings.find(entry => entry.id === id);
  if (stage) return stage.title ?? (quest.stages.length === 1 ? 'What to do' : quest.title);
  return ending ? ending.title ?? (ending.outcome === 'success' ? 'Done' : ending.outcome === 'failure' ? 'Failed' : 'Left open') : plain(id);
};
