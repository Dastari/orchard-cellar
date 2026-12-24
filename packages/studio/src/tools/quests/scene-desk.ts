import { questSceneIssues, type QuestContentDefinition, type QuestSceneMove, type QuestShownFigure, type QuestShownPerson } from '@orchard/sim/quest-engine';
import { ui, uiFixed, type UiElement, type UiStudioPictureSource } from '@orchard/ui/studio';
import { dressed, PLAIN_LOOKS, READY_OUTFITS } from '../paint/people-session.js';
import type { Pick, QuestDesk } from './desk.js';
import { push, row } from './desk.js';
import { addAnswer, addCast, addMoment, addMove, addQuestion, canSwap, changeAnswer, changeAsk, changeCast, changeMoment, changeMove, endWith, freeDoor, leadTo, lineAfter, moveScene, removeAnswer, removeCast, removeMoment, removeMove, sceneOf, setScene, setSeconds, swapMoments } from './scene-edit.js';
import { addEffect, CAMERA_ROW, effectChoices, effectPicture, effectWords, HELD_ROW, isEffect, removeEffect, SCREEN_ROW } from './scene-effects.js';
import { DOOR_ROW, isPerson, LIGHT_ROW, momentName, moveWords, named, placesAt, plainSound, saidSeconds, sceneEnds, sceneFault, secondsOf, SILENCE, SAYS_NOTHING, SOUND_ROW, sceneWay, steps, type NamedScene, type SceneLineUp, type ScenePlace, type SceneStep } from './scene-way.js';
import { stageTitle } from './words.js';

type Quest = QuestContentDefinition;
/** What lies open beside the picture: the scene as a whole, somebody in it, a moment, or one thing in a moment. `index` -1 is the question. */
export type SceneSpot = { readonly at: 'scene' } | { readonly at: 'cast'; readonly who: string } | { readonly at: 'moment'; readonly step: string } | { readonly at: 'move'; readonly step: string; readonly index: number };
export interface SceneDeskHost {
  readonly desk: QuestDesk; readonly writable: () => boolean; readonly refresh: () => void; readonly change: (was: Quest, name: string, quest: Quest, more?: boolean) => boolean;
  readonly go: (spot: SceneSpot) => void; readonly face: (entry: QuestShownFigure) => UiStudioPictureSource; readonly answerOf: (step: string) => string; readonly say: (words: string) => void;
}
export interface SceneNow { readonly quest: Quest; readonly stage: string; readonly scene: NamedScene; readonly line: SceneLineUp }
const wide = { width: 'grow' } as const, NAME = { width: uiFixed(58) } as const, FACINGS = [['down', 'To us'], ['up', 'Away from us'], ['left', 'To the left'], ['right', 'To the right']] as const;
/** Somebody who runs faster than this looks as if they slid. */
const FAST = 4.5;
const SOUNDS = ['travel_portal_open', 'travel_portal_close', 'travel_stone_wake', 'travel_stone_touch', 'spell_thunderclap', 'spell_frost', 'spell_fire', 'spell_daybreak', 'spell_mend', 'wind_gust', 'bird_chirp_1', 'tool_clink'] as const;
export const SCENE_BLOCKS = [
  { id: 'walk', name: 'Walk', glyph: 'steps' }, { id: 'turn', name: 'Turn', glyph: 'turn' }, { id: 'say', name: 'Say', glyph: 'say' }, { id: 'show', name: 'Appear', glyph: 'come' }, { id: 'hide', name: 'Go', glyph: 'gone' }, { id: 'set', name: 'Change', glyph: 'change' },
  { id: 'light', name: 'Light', glyph: 'sun' }, { id: 'screen', name: 'Screen', glyph: 'screen' }, { id: 'camera', name: 'Camera', glyph: 'camera' }, { id: 'held', name: 'Hold still', glyph: 'held' }, { id: 'door', name: 'Door', glyph: 'gate' }, { id: 'sound', name: 'Sound', glyph: 'note' }, { id: 'ask', name: 'Ask', glyph: 'ask' }, { id: 'moment', name: 'Moment', glyph: 'more' },
] as const;
export type SceneBlock = typeof SCENE_BLOCKS[number]['id'];

/** The windows of a scene: everything about what is chosen, in fields, and what the blocks at the foot put into a moment. */
export class QuestSceneDesk {
  constructor(readonly host: SceneDeskHost) {}
  #set({ quest, stage }: SceneNow, name: string, scene: NamedScene, more?: boolean): boolean { return this.host.change(quest, name, setScene(quest, stage, scene), more); }
  #figure(now: SceneNow, who: string): QuestShownFigure | undefined { return now.scene.cast.find(({ id }) => id === who); }
  #name(now: SceneNow, who: string): string { return this.#figure(now, who)?.name ?? 'Somebody'; }

  title(now: SceneNow, spot: SceneSpot): string {
    if (spot.at === 'scene') return 'The scene'; if (spot.at === 'cast') return this.#name(now, spot.who); const at = now.line.moments.findIndex(({ id }) => id === spot.step), moment = `Moment ${at + 1}`; if (spot.at === 'moment') return moment;
    const move = now.scene.steps.find(({ id }) => id === spot.step)?.does[spot.index]; return spot.index < 0 ? 'A question' : move ? { show: 'Appear', hide: 'Go', walk: 'Walk', turn: 'Turn', set: 'Change', say: 'Say', light: 'Light', door: 'Door of light', sound: 'Sound', cover: 'The screen', look: 'The screen', flash: 'The screen', words: 'Words on the screen', camera: 'The camera', hold: 'The player' }[move.kind] : moment;
  }
  page(now: SceneNow, spot: SceneSpot, most?: number): UiElement[] {
    const step = 'step' in spot ? now.scene.steps.find(({ id }) => id === spot.step) : undefined;
    const parts = spot.at === 'cast' ? this.#cast(now, spot.who) : !step || spot.at === 'scene' ? this.#whole(now) : spot.at === 'moment' ? this.#moment(now, step) : spot.index < 0 ? this.#question(now, step) : step.does[spot.index] ? this.#move(now, step, spot.index, step.does[spot.index]!) : this.#moment(now, step);
    return [this.host.desk.scroll(`scene.${spot.at}.${'who' in spot ? spot.who : 'step' in spot ? spot.step : ''}`, parts, most)];
  }

  // ---------- the whole ----------
  #whole(now: SceneNow): UiElement[] {
    const { desk } = this.host, { quest, stage, scene } = now, issues = questSceneIssues(scene), locked = !this.host.writable();
    return [
      ...(issues.length ? issues.slice(0, 2).map((message, index) => { const fault = sceneFault(message, scene); return ui.studio.row({ id: `scene.fault.${index}`, label: 'To mend', words: fault.words, lines: Math.min(4, Math.ceil(fault.words.length / 34)), picture: { icon: 'warn' }, ...(fault.step ? { onPress: () => this.host.go({ at: 'moment', step: fault.step! }) } : {}) }); }) : []),
      desk.pickButton('scene.where', 'Where', this.#where(now), () => desk.aPlace('Where does it play?', place => this.#set(now, 'place of the scene', moveScene(scene, place)))), ui.studio.quiet('Or press the map: everybody moves along.'),
      desk.amount('scene.near', 'How near, in tiles', scene.withinTiles, withinTiles => this.#set(now, 'how near', { ...scene, withinTiles: Math.min(13, withinTiles) }, true)),
      ...desk.conditions('scene.when', scene.when ?? [], quest.id, (name, when, more) => { const { when: _was, ...rest } = scene; void _was; this.#set(now, name, when.length ? { ...rest, when } : rest, more); }),
      ui.heading('Who and what is in it'), ...scene.cast.map(entry => ui.studio.row({ id: `scene.cast.${entry.id}`, label: entry.name, picture: this.host.face(entry), after: 'Change', onPress: () => this.host.go({ at: 'cast', who: entry.id }) })),
      row([ui.button({ id: 'scene.cast.person', label: 'Somebody', icon: 'plus', size: 'sm', disabled: locked, layout: wide, onPress: () => this.addSomebody(now) }), ui.button({ id: 'scene.cast.thing', label: 'A thing', icon: 'plus', size: 'sm', disabled: locked, layout: wide, onPress: () => this.#addThing(now) })]),
      ui.heading('What follows'), ...this.#ends(now), row([push(), desk.drop('scene.away', 'Take the scene away', () => { this.host.change(quest, 'scene taken away', setScene(quest, stage, null)); this.host.go({ at: 'scene' }); })]),
    ];
  }
  #where({ scene }: SceneNow): string { const near = this.host.desk.host.places().filter(({ spaceId }) => spaceId === scene.spaceId).map(place => ({ place, far: steps(place, scene) })).sort((a, b) => a.far - b.far)[0]; return near && near.far <= 1 ? near.place.name : near && near.far < 24 ? `Near ${near.place.name}` : 'On the map'; }
  #cards(quest: Quest): readonly Pick[] { return [...quest.stages.map(({ id }) => ({ id, name: stageTitle(quest, id), words: 'A stage', picture: { icon: 'right' } as const })), ...quest.endings.map(({ id, outcome }) => ({ id, name: stageTitle(quest, id), words: outcome === 'success' ? 'An ending' : 'A bad ending', picture: { icon: outcome === 'success' ? 'check' : 'cross' } as const }))]; }
  /** Every end of the scene and the card it leads to. */
  #ends(now: SceneNow, only?: string): UiElement[] {
    const { desk } = this.host, { quest, scene } = now, stage = quest.stages.find(({ id }) => id === now.stage)!, ends = sceneEnds(scene).filter(({ step }) => only === undefined || step === only);
    return ends.flatMap(({ step, ends: name, after }) => {
      const line = lineAfter(stage, name), to = line ? stageTitle(quest, line.to) : stage.lines.some(({ trigger }) => trigger.kind === 'scene') ? 'Nowhere yet' : 'The stage goes on';
      return [...(after && (ends.length > 1 || only) ? [ui.studio.quiet(`After: ${after}`)] : []), desk.pickButton(`scene.end.${step}`, 'Leads to', to, () => ({ title: 'Where does it lead?', ...(line ? { chosen: line.to } : {}), all: this.#cards(quest).filter(({ id }) => id !== now.stage), pick: card => this.host.change(quest, 'what follows', endWith(quest, now.stage, step, card)) }))];
    });
  }

  // ---------- a moment ----------
  #seconds(now: SceneNow, step: SceneStep, name = 'It lasts'): UiElement {
    const locked = !this.host.writable(), seconds = secondsOf(step), to = (next: number) => { this.#set(now, 'length', setSeconds(now.scene, step.id, Math.min(60, next)), true); };
    return row([ui.text(name, { layout: wide }), ui.button({ id: 'scene.shorter', label: '', ariaLabel: `${name}: less`, icon: 'minus', size: 'sm', disabled: locked || seconds <= .5, onPress: () => to(seconds - .5) }), ui.text(saidSeconds(seconds), { layout: { width: uiFixed(36) }, align: 'center' }), ui.button({ id: 'scene.longer', label: '', ariaLabel: `${name}: more`, icon: 'plus', size: 'sm', disabled: locked, onPress: () => to(seconds + .5) })]);
  }
  #moment(now: SceneNow, step: SceneStep): UiElement[] {
    const { desk } = this.host, { scene, line } = now, locked = !this.host.writable(), at = line.moments.findIndex(({ id }) => id === step.id), before = line.moments[at - 1]?.id, after = line.moments[at + 1]?.id, last = sceneEnds(scene).some(entry => entry.step === step.id), blocks = line.blocks.filter(({ moment }) => moment === step.id);
    return [this.#seconds(now, step), ui.heading(blocks.length ? 'What happens' : 'Nothing happens yet'),
      ...step.does.map((move, index) => ui.studio.row({ id: `scene.does.${index}`, label: this.#who(now, move), words: blocks.find(({ id }) => id === `${step.id}.${index}`)?.label ?? moveWords(move), picture: this.#picture(now, move), after: 'Change', onPress: () => this.host.go({ at: 'move', step: step.id, index }) })), ...(step.ask ? [ui.studio.row({ id: 'scene.does.ask', label: `${this.#name(now, step.ask.who)} asks`, words: step.ask.body, picture: { glyph: 'ask' }, after: 'Change', onPress: () => this.host.go({ at: 'move', step: step.id, index: -1 }) })] : []),
      ui.studio.quiet('Press a block at the foot to add something.'),
      ui.checkbox({ id: 'scene.mark', label: 'Goes on from here after a break', value: step.mark === true, disabled: locked, onChange: mark => { this.#set(now, 'after a break', changeMoment(scene, step.id, was => { const { mark: _was, ...rest } = was; void _was; return mark ? { ...rest, mark: true } : rest; })); } }),
      ...(last ? [ui.heading('The scene ends here'), ...this.#ends(now, step.id)] : []),
      row([ui.button({ id: 'scene.earlier', label: 'Earlier', icon: 'left', size: 'sm', disabled: locked || !before || !canSwap(scene, before, step.id), layout: wide, onPress: () => { if (this.#set(now, 'order', swapMoments(scene, before!, step.id))) this.host.go({ at: 'moment', step: before! }); } }), ui.button({ id: 'scene.later', label: 'Later', icon: 'right', size: 'sm', disabled: locked || !after || !canSwap(scene, step.id, after), layout: wide, onPress: () => { if (this.#set(now, 'order', swapMoments(scene, step.id, after!))) this.host.go({ at: 'moment', step: after! }); } })]),
      row([ui.button({ id: 'scene.moment.after', label: 'New one after it', icon: 'plus', size: 'sm', disabled: locked, layout: wide, onPress: () => this.addMoment(now, step.id) }), desk.drop('scene.moment.away', 'Take away', () => { const less = removeMoment(scene, step.id); if (less && this.#set(now, 'moment taken away', less)) this.host.go(before || after ? { at: 'moment', step: (before ?? after)! } : { at: 'scene' }); }, scene.steps.length < 2)])];
  }
  #who(now: SceneNow, move: QuestSceneMove): string { return isEffect(move) ? effectWords(move, id => this.#name(now, id)) : 'who' in move ? this.#name(now, move.who) : move.kind === 'light' ? 'The light' : move.kind === 'sound' ? 'A sound' : 'The door of light'; }
  #picture(now: SceneNow, move: QuestSceneMove): UiStudioPictureSource { const entry = 'who' in move ? this.#figure(now, move.who) : undefined; return isEffect(move) ? effectPicture(move) : entry ? this.host.face(entry) : { glyph: move.kind === 'light' ? 'sun' : move.kind === 'sound' ? 'note' : 'gate' }; }

  // ---------- one thing in a moment ----------
  #move(now: SceneNow, step: SceneStep, index: number, move: QuestSceneMove): UiElement[] {
    const { desk } = this.host, { scene, line } = now, locked = !this.host.writable(), set = (name: string, next: QuestSceneMove, more?: boolean) => { this.#set(now, name, changeMove(scene, step.id, index, () => next), more); }, at = scene.steps.indexOf(step), from = 'who' in move ? placesAt(scene, line.path, at).get(move.who) : undefined, moment = line.moments.findIndex(({ id }) => id === step.id) + 1;
    const same = scene.cast.filter(entry => isPerson(entry) || !['walk', 'turn', 'say'].includes(move.kind)), who = 'who' in move ? [desk.pickButton('scene.who', 'Who', this.#name(now, move.who), () => ({ title: 'Who?', chosen: move.who, all: same.map(entry => ({ id: entry.id, name: entry.name, picture: this.host.face(entry) })), pick: next => set('who', { ...move, who: next }) }))] : [];
    const near = (name: string, times: number, make: (next: number) => QuestSceneMove) => ui.slider({ id: 'scene.near', label: name, value: times, min: 100, max: 200, step: 10, disabled: locked, layout: wide, onChange: next => set('camera', make(next), true) }), cast = (title: string, chosen: string | undefined, pick: (id: string) => QuestSceneMove) => desk.pickButton('scene.round', title, chosen === undefined ? 'The middle' : this.#name(now, chosen), () => ({ title, ...(chosen === undefined ? {} : { chosen }), all: scene.cast.map(entry => ({ id: entry.id, name: entry.name, picture: this.host.face(entry) })), pick: id => set('who', pick(id)) }));
    const door = from && line.path.slice(0, line.path.indexOf(at) + 1).some(place => scene.steps[place]!.does.some(entry => entry.kind === 'door' && entry.open && entry.tileX === from.tileX && entry.tileY === from.tileY));
    const fields = (): UiElement[] => {
      switch (move.kind) {
        case 'say': return [desk.letter(`scene.say.${step.id}.${index}`, 'What they say', move.body, body => set('words', { ...move, body }, true), 4), ui.studio.quiet(`${move.body.length} letters. Up to 90 are easy to read.`)];
        case 'walk': { const far = from ? steps(from, move) : 0, pace = far / secondsOf(step); return [ui.text('Press the map where they go.', { wrap: true, layout: wide }), ui.fact({ icon: 'right', name: 'How far', value: `${far} ${far === 1 ? 'tile' : 'tiles'}` }), ui.fact({ icon: pace > FAST ? 'warn' : 'clock', name: 'Pace', value: pace > FAST ? 'Too fast: give it more time' : pace > 2.6 ? 'They run' : pace > .9 ? 'They walk' : 'Very slow', tone: pace > FAST ? 'bad' : 'text' })]; }
        case 'turn': return [row([ui.text('Looks', { layout: NAME }), ui.select({ id: 'scene.facing', label: 'Looks', value: move.facing, size: 'md', disabled: locked, options: FACINGS.map(([value, label]) => ({ value, label })), layout: wide, onChange: facing => set('turn', { ...move, facing: facing as 'up' }) })])];
        case 'show': return [ui.text(door ? 'They come out of the door of light that stands there.' : 'They are there at once. Open a door of light on their tile first, and they come out of it.', { wrap: true, layout: wide })];
        case 'hide': return [ui.text(door ? 'They go into the door of light that stands there.' : 'They are gone at once. Let them walk to a door of light first, and they go in.', { wrap: true, layout: wide })];
        case 'set': return [row([ui.text('It is', { layout: NAME }), ui.select({ id: 'scene.is', label: 'It is', value: move.lit !== undefined ? move.lit ? 'lit' : 'unlit' : move.open ? 'open' : 'shut', size: 'md', disabled: locked, options: this.#changes(now, move.who), layout: wide, onChange: value => set('change', value === 'lit' || value === 'unlit' ? { kind: 'set', who: move.who, lit: value === 'lit' } : { kind: 'set', who: move.who, open: value === 'open' }) })])];
        case 'light': return [ui.slider({ id: 'scene.light', label: 'How bright', value: move.level, min: 0, max: 100, step: 5, disabled: locked, layout: wide, onChange: level => set('light', { kind: 'light', level }, true) }), ui.fact({ icon: 'flame', name: 'How bright', value: move.level >= 100 ? 'As the day is' : `${move.level} of 100` }), ui.studio.quiet('It is reached when the moment ends.')];
        case 'door': return [row([ui.text('It', { layout: NAME }), ui.select({ id: 'scene.door', label: 'It', value: move.open ? 'opens' : 'shuts', size: 'md', disabled: locked, options: [{ value: 'opens', label: 'Opens' }, { value: 'shuts', label: 'Shuts' }], layout: wide, onChange: value => set('door of light', value === 'shuts' ? { kind: 'door', id: move.id, open: false } : { kind: 'door', id: move.id, open: true, ...this.#doorPlace(now, move.id) }) })]), ...(move.open ? [ui.text('Press the map where it stands. Somebody who appears on its tile comes out of it.', { wrap: true, layout: wide })] : [])];
        case 'cover': return !move.on ? [ui.text('The picture comes back.', { wrap: true, layout: wide })] : [row([ui.text('How', { layout: NAME }), ui.select({ id: 'scene.way', label: 'How', value: move.way, size: 'md', disabled: locked, options: [{ value: 'fade', label: 'It fades' }, { value: 'iris', label: 'It closes round somebody' }, { value: 'wipe', label: 'From the side' }], layout: wide, onChange: way => set('how the screen goes', { ...move, way: way as 'fade' }) })]),
          row([ui.text('To', { layout: NAME }), ui.select({ id: 'scene.colour', label: 'To', value: move.colour, size: 'md', disabled: locked, options: [{ value: 'black', label: 'Black' }, { value: 'white', label: 'White' }], layout: wide, onChange: colour => set('colour of the screen', { ...move, colour: colour as 'black' }) })]), ...(move.way === 'iris' ? [cast('Round whom?', move.round, round => ({ ...move, round }))] : []), ui.studio.quiet('Pull its ends on the line. All can change behind it.')];
        case 'look': return [ui.slider({ id: 'scene.look', label: 'How strong', value: move.level, min: 5, max: 100, step: 5, disabled: locked, layout: wide, onChange: level => set('how strong', { ...move, level }, true) }), ui.studio.quiet(move.look === 'shake' ? 'Who wants less movement sees no shaking.' : 'It comes in its first moment and goes in its last. Pull its ends on the line.')];
        case 'flash': return [ui.text('Once, and never with less movement chosen.', { wrap: true, layout: wide })];
        case 'words': return [desk.letter(`scene.words.${step.id}.${index}`, 'What stands there', move.body, body => set('words', { ...move, body }, true), 2), ui.studio.quiet('As long as the moment. Best on black.')];
        case 'camera': return 'back' in move ? [ui.text('The picture goes back to the player.', { wrap: true, layout: wide })] : [...('to' in move ? [cast('To whom?', move.to, to => ({ kind: 'camera', to, near: move.near }))] : [ui.text('Press the map where it looks.', { wrap: true, layout: wide })]), near('How near', move.near, near => ({ ...move, near }))];
        case 'hold': return [ui.text(move.on ? 'The player cannot walk away, and nothing can hurt them. Everything else in the world goes on.' : 'The player is free again.', { wrap: true, layout: wide })];
        case 'sound': return [desk.pickButton('scene.sound', 'Sound', plainSound(move.sound), () => this.#sounds(sound => set('sound', { kind: 'sound', sound }), move.sound))];
      }
    };
    return [ui.studio.quiet(`In moment ${moment}`), ...who, ...fields(), this.#seconds(now, step, 'The moment lasts'), row([ui.button({ id: 'scene.to.moment', label: `Moment ${moment}`, icon: 'left', size: 'sm', layout: wide, onPress: () => this.host.go({ at: 'moment', step: step.id }) }), desk.drop('scene.move.away', 'Take away', () => { if (this.#set(now, 'taken away', isEffect(move) ? removeEffect(scene, step.id, index) : removeMove(scene, step.id, index))) this.host.go({ at: 'moment', step: step.id }); })])];
  }
  #changes(now: SceneNow, who: string): { value: string; label: string }[] { const entry = this.#figure(now, who), look = entry?.kind === 'thing' && 'object' in entry.look ? entry.look : undefined, states = look ? this.host.desk.host.live().objects.get(look.object)?.components.states : undefined; return [...(!states || states['lit'] ? [{ value: 'lit', label: 'Alight' }, { value: 'unlit', label: 'Out' }] : []), ...(states?.['open'] ? [{ value: 'open', label: 'Open' }, { value: 'shut', label: 'Shut' }] : [])]; }
  #doorPlace({ scene }: SceneNow, id: string): ScenePlace { for (const { does } of scene.steps) for (const move of does) if (move.kind === 'door' && move.id === id && move.open) return { tileX: move.tileX, tileY: move.tileY }; return { tileX: scene.tileX + 2, tileY: scene.tileY }; }
  #sounds(pick: (sound: string) => void, chosen?: string) { return { title: 'Which sound?', ...(chosen ? { chosen } : {}), all: SOUNDS.map(id => ({ id, name: plainSound(id), picture: { glyph: 'note' } as const })), pick }; }

  // ---------- a question ----------
  #question(now: SceneNow, step: SceneStep): UiElement[] {
    const { desk } = this.host, { scene, line } = now, ask = step.ask; if (!ask) return this.#moment(now, step); const locked = !this.host.writable(), others = scene.steps.filter(({ id }) => id !== step.id), number = (id: string | undefined) => { const at = line.moments.findIndex(entry => entry.id === id); return at < 0 ? 0 : at + 1; };
    const words = (id: string | undefined): string => { const to = scene.steps.find(entry => entry.id === id); return to ? momentName(scene, to) : 'The end'; };
    const leads = (answer: string, to: string | undefined) => desk.pickButton(`scene.answer.${answer}.to`, 'Then', words(to), () => ({ title: 'What follows?', ...(to ? { chosen: to } : {}), all: others.map(({ id }) => ({ id, name: words(id), words: number(id) ? `Moment ${number(id)}` : 'On another way', picture: { icon: 'right' } as const })), pick: next => this.#set(now, 'what follows', leadTo(scene, step.id, answer, next)) }));
    const person = scene.cast.filter(isPerson);
    return [ui.studio.quiet(`Moment ${number(step.id)}`), desk.pickButton('scene.asks', 'Who asks', this.#name(now, ask.who), () => ({ title: 'Who asks?', chosen: ask.who, all: person.map(entry => ({ id: entry.id, name: entry.name, picture: this.host.face(entry) })), pick: who => this.#set(now, 'who asks', changeAsk(scene, step.id, was => ({ ...was, who }))) })),
      desk.letter(`scene.ask.${step.id}`, 'The question', ask.body, body => this.#set(now, 'question', changeAsk(scene, step.id, was => ({ ...was, body })), true), 3), this.#seconds(now, step, 'Time to answer'),
      ...ask.answers.flatMap(({ id, label, to }, index) => [ui.heading(`Answer ${index + 1}`), row([ui.input({ id: `scene.answer.${id}`, label: `Answer ${index + 1}`, readOnly: locked, editor: desk.editor(`scene.answer.${step.id}.${id}`, label, next => { if (next.trim() !== '' && next.trim() !== label) this.#set(now, 'answer', changeAnswer(scene, step.id, id, was => ({ ...was, label: next.trim() })), true); }, 60), layout: wide }), desk.drop(`scene.answer.${id}.away`, '', () => this.#set(now, 'answer taken away', removeAnswer(scene, step.id, id)), ask.answers.length < 2)], 2), leads(id, to ?? step.next ?? scene.steps[scene.steps.indexOf(step) + 1]?.id)]),
      ...(ask.answers.length < 4 ? [ui.button({ id: 'scene.answer.add', label: 'One more answer', icon: 'plus', size: 'sm', disabled: locked, layout: wide, onPress: () => this.#set(now, 'answer', addAnswer(scene, step.id)) })] : []),
      ui.heading(SAYS_NOTHING), ui.studio.quiet('When the time is up, this follows.'), leads(SILENCE, ask.silence?.to),
      row([push(), desk.drop('scene.ask.away', 'Take the question away', () => { const less = removeMoment(scene, step.id); if (less && this.#set(now, 'question taken away', less)) this.host.go({ at: 'scene' }); })])];
  }

  // ---------- somebody ----------
  #cast(now: SceneNow, who: string): UiElement[] {
    const { desk } = this.host, { scene } = now, entry = this.#figure(now, who), locked = !this.host.writable(); if (!entry) return this.#whole(now); const set = (name: string, make: (was: QuestShownFigure) => QuestShownFigure, more?: boolean) => { this.#set(now, name, changeCast(scene, who, make), more); };
    const does = now.line.blocks.filter(({ row: at }) => at === who);
    return [row([ui.studio.picture({ label: entry.name, picture: this.host.face(entry), well: true, layout: { width: uiFixed(44), height: uiFixed(50) } }), ui.flex({ width: 'grow', gap: 4 }, [ui.button({ id: 'scene.look', label: entry.kind === 'person' ? 'Looks like..' : 'Another thing', icon: 'swap', size: 'sm', disabled: locked, layout: wide, onPress: () => entry.kind === 'person' ? this.#likes(outfit => set('look', was => ({ ...was, outfit }) as QuestShownFigure)) : this.#things((name, look) => set('look', was => ({ ...was, look, ...(was.name === entry.name ? { name } : {}) }) as QuestShownFigure)) })])], 8),
      desk.text(`scene.cast.${who}.name`, 'Name', entry.name, name => set('name', was => ({ ...was, name }), true)),
      ...(entry.kind === 'person' ? [row([ui.text('Looks', { layout: NAME }), ui.select({ id: 'scene.cast.facing', label: 'Looks', value: entry.facing, size: 'md', disabled: locked, options: FACINGS.map(([value, label]) => ({ value, label })), layout: wide, onChange: facing => set('turn', was => ({ ...was, facing: facing as 'up' }) as QuestShownFigure) })])] : 'object' in entry.look && this.#changes(now, who).length ? [row([ui.text('At first', { layout: NAME }), ui.select({ id: 'scene.cast.is', label: 'At first', value: entry.look.lit !== undefined ? entry.look.lit ? 'lit' : 'unlit' : entry.look.open ? 'open' : 'shut', size: 'md', disabled: locked, options: this.#changes(now, who), layout: wide, onChange: value => set('look', was => ({ ...was, look: { object: (entry.look as { object: `object:${string}` }).object, ...(value === 'lit' || value === 'unlit' ? { lit: value === 'lit' } : { open: value === 'open' }) } }) as QuestShownFigure) })])] : []),
      ui.text(`Press the map where ${entry.kind === 'person' ? 'they are when they first appear' : 'it stands'}.`, { wrap: true, layout: wide }),
      ui.heading(does.length ? 'What they do' : 'They do nothing yet'), ...does.map(({ id, moment, label }) => ui.studio.row({ id: `scene.cast.does.${id}`, label, words: `Moment ${now.line.moments.findIndex(entry2 => entry2.id === moment) + 1}`, onPress: () => this.host.go({ at: 'move', step: moment, index: id.endsWith('.-1') ? -1 : Number(id.slice(id.lastIndexOf('.') + 1)) }) })),
      row([push(), desk.drop('scene.cast.away', 'Take out of the scene', () => { const less = removeCast(scene, who); if (!less) { this.host.say(`${entry.name} asks something. Let somebody else ask it first.`); return; } if (this.#set(now, 'taken out', less)) this.host.go({ at: 'scene' }); })])];
  }
  #likes(pick: (outfit: QuestShownPerson['outfit']) => void): void {
    const { desk } = this.host;
    const outfitOf = (id: string): QuestShownPerson['outfit'] | undefined => {
      const draft = desk.host.content().get(id);
      if (draft?.kind === 'npc' && draft.outfit) return draft.outfit;
      return desk.words.registry.npcs.get(id as `npc:${string}`)?.outfit;
    };
    const ready = READY_OUTFITS.map(entry => ({ id: `@ready:${entry.name}`, name: entry.name, outfit: dressed({ looks: PLAIN_LOOKS }, entry) }));
    const picking = desk.aPerson('Looks like whom?', id => {
      const made = ready.find(entry => entry.id === id)?.outfit ?? outfitOf(id);
      if (made) pick(made);
    });
    const people = picking.all.filter(({ id }) => outfitOf(id) !== undefined);
    desk.pick({
      ...picking,
      all: [
        ...people,
        ...ready.map(({ id, name, outfit }) => ({
          id, name, words: 'Ready clothes',
          picture: this.host.face({ id: '', kind: 'person', name, spaceId: 0, tileX: 0, tileY: 0, facing: 'down', outfit }),
        })),
      ],
    });
  }
  #things(pick: (name: string, look: Extract<QuestShownFigure, { kind: 'thing' }>['look']) => void): void {
    const { desk } = this.host, live = desk.host.live(), of = (id: string) => ({ id: id as `object:${string}`, states: live.objects.get(id as `object:${string}`)!.components.states }), objects = [...live.objects.values()].filter(({ retired, components }) => retired !== true && components.sprite && (components.states?.['lit'] || components.states?.['open']));
    desk.pick({ title: 'Which thing?', all: [...objects.map(({ id, displayName }) => ({ id: id as string, name: displayName, words: 'It can change' })), ...[...live.items.values()].filter(({ retired }) => retired !== true).map(({ id, displayName }) => ({ id: id as string, name: displayName, picture: desk.host.item(id) }))].sort((a, b) => a.name.localeCompare(b.name, 'en')),
      pick: id => { if (id.startsWith('item:')) { pick(live.items.get(id as `item:${string}`)!.displayName, { item: id as `item:${string}` }); return; } const { id: object, states } = of(id); pick(live.objects.get(object)!.displayName, { object, ...(states?.['lit'] ? { lit: true } : { open: false }) }); } });
  }
  addSomebody(now: SceneNow, then?: (scene: NamedScene, who: string) => void): void {
    this.#likes(outfit => { const { scene } = now, made = addCast(scene, id => ({ id, kind: 'person', name: 'Somebody', spaceId: scene.spaceId, tileX: scene.tileX + 2, tileY: scene.tileY, facing: 'left', outfit }), true); if (then) then(made.scene, made.id); else if (this.#set(now, 'somebody new', made.scene)) this.host.go({ at: 'cast', who: made.id }); });
  }
  #addThing(now: SceneNow): void { this.#things((name, look) => { const { scene } = now, made = addCast(scene, id => ({ id, kind: 'thing', name, spaceId: scene.spaceId, tileX: Math.max(0, scene.tileX - 2), tileY: scene.tileY, look }), false); if (this.#set(now, 'a new thing', made.scene)) this.host.go({ at: 'cast', who: made.id }); }); }

  // ---------- the blocks at the foot ----------
  addMoment(now: SceneNow, after: string): void { const made = addMoment(now.scene, after, this.host.answerOf(after)); if (this.#set(now, 'new moment', made.scene)) this.host.go({ at: 'moment', step: made.id }); }
  /** Puts a block into the moment that is open, or into the last one of this way. */
  block(now: SceneNow, kind: SceneBlock, spot: SceneSpot, wish?: string): void {
    const { desk } = this.host, { scene, line } = now, open = 'step' in spot ? spot.step : line.moments.at(-1)!.id, step = scene.steps.find(({ id }) => id === open)!; if (kind === 'moment') { this.addMoment(now, open); return; }
    // Beside a question nothing else happens: what follows it stands on the way of its answer.
    const put = (from: NamedScene, move: QuestSceneMove) => { let into = from, at = open; if (step.ask) { const made = addMoment(from, open, this.host.answerOf(open)); into = made.scene; at = made.id; } const made = addMove(into, at, move); if (this.#set(now, 'something happens', made.scene)) this.host.go({ at: 'move', step: at, index: made.index }); };
    if (kind === 'light') { put(scene, { kind, level: line.blocks.some(({ tone }) => tone === 'light') ? 100 : 40 }); return; }
    if (kind === 'screen' || kind === 'camera' || kind === 'held') {
      const lay = (move: QuestSceneMove) => { let into = scene, at = open; if (step.ask) { const made = addMoment(scene, open, this.host.answerOf(open)); into = made.scene; at = made.id; } const made = addEffect(into, sceneWay(into, new Map(line.path.flatMap(index => { const one = scene.steps[index]!; return one.ask ? [[one.id, this.host.answerOf(one.id)] as const] : []; }))), at, move); if (this.#set(now, 'something on the screen', made.scene)) this.host.go({ at: 'move', step: made.step, index: made.index }); };
      if (kind === 'held') { lay({ kind: 'hold', on: true }); return; }
      if (kind === 'screen') { const all = effectChoices(scene); desk.pick({ title: 'What happens on the screen?', all: all.map(({ id, name, words, move }) => ({ id, name, words, picture: effectPicture(move) })), pick: id => lay(all.find(choice => choice.id === id)!.move) }); return; }
      desk.pick({ title: 'Where does the camera go?', all: [...scene.cast.map(entry => ({ id: entry.id, name: `To ${entry.name}`, picture: this.host.face(entry) })), { id: '@place', name: 'To a place', words: 'Then press the map', picture: { glyph: 'camera' } as const }], pick: id => lay(id === '@place' ? { kind: 'camera', tileX: scene.tileX, tileY: scene.tileY, near: 100 } : { kind: 'camera', to: id, near: 150 }) }); return;
    }
    if (kind === 'sound') { desk.pick(this.#sounds(sound => put(scene, { kind, sound }))); return; }
    if (kind === 'door') { const doors = new Set<string>(); for (const index of line.path) { for (const move of scene.steps[index]!.does) if (move.kind === 'door') { if (move.open) doors.add(move.id); else doors.delete(move.id); } if (scene.steps[index] === step) break; } const [stands] = doors; put(scene, stands ? { kind, id: stands, open: false } : { kind, id: freeDoor(scene), open: true, tileX: scene.tileX + 2, tileY: scene.tileY }); return; }
    const fits = scene.cast.filter(entry => kind === 'show' || kind === 'hide' || (kind === 'set' ? entry.kind === 'thing' && this.#changes(now, entry.id).length > 0 : entry.kind === 'person')), mine = wish ?? (spot.at === 'cast' ? spot.who : undefined);
    const make = (from: NamedScene, who: string): void => {
      if (kind === 'ask') { const made = addQuestion(from, open, this.host.answerOf(open), who); if (this.#set(now, 'question', made.scene)) this.host.go({ at: 'move', step: made.id, index: -1 }); return; }
      const at = placesAt(from, line.path, from.steps.findIndex(({ id }) => id === open)).get(who) ?? { tileX: scene.tileX, tileY: scene.tileY };
      put(from, kind === 'walk' ? { kind, who, tileX: at.tileX, tileY: at.tileY + 1 } : kind === 'turn' ? { kind, who, facing: 'down' } : kind === 'say' ? { kind, who, body: 'What do they say?' } : kind === 'set' ? { kind, who, ...(this.#changes(now, who)[0]?.value === 'lit' ? { lit: false } : { open: true }) } : { kind, who });
    };
    if (fits.length === 0) { if (kind === 'set') { this.host.say('Nothing in this scene can change. Add a lamp or a chest first.'); return; } this.addSomebody(now, make); return; }
    const one = fits.find(({ id }) => id === mine) ?? (fits.length === 1 ? fits[0] : undefined); if (one) { make(scene, one.id); return; }
    desk.pick({ title: 'Who?', all: fits.map(entry => ({ id: entry.id, name: entry.name, picture: this.host.face(entry) })), pick: who => make(scene, who) });
  }
  /** A free place on the line of moments was pressed: what one can do there. */
  free(now: SceneNow, at: string, step: string): void {
    const spot = { at: 'moment', step } as const; if (at === LIGHT_ROW) { this.block(now, 'light', spot); return; } if (at === SOUND_ROW) { this.block(now, 'sound', spot); return; } const effect = ({ [SCREEN_ROW]: 'screen', [CAMERA_ROW]: 'camera', [HELD_ROW]: 'held' } as const)[at]; if (effect) { this.block(now, effect, spot); return; } if (at.startsWith(DOOR_ROW)) { this.block(now, 'door', spot); return; }
    const entry = this.#figure(now, at); if (!entry) return; const can = SCENE_BLOCKS.filter(({ id }) => id === 'show' || id === 'hide' || (entry.kind === 'person' ? ['walk', 'turn', 'say', 'ask'].includes(id) : id === 'set'));
    this.host.desk.pick({ title: entry.kind === 'person' ? 'What do they do?' : 'What does it do?', all: can.map(block => ({ id: block.id, name: block.name, picture: { glyph: block.glyph } })), pick: id => this.block(now, id as SceneBlock, spot, at) });
  }
  /** What a press on the map moves, and where it is now. */
  mark(now: SceneNow, spot: SceneSpot): ScenePlace | undefined {
    if (spot.at === 'scene') return now.scene; if (spot.at === 'cast') return this.#figure(now, spot.who); if (spot.at === 'moment') return undefined;
    const move = now.scene.steps.find(({ id }) => id === spot.step)?.does[spot.index]; return move && (move.kind === 'walk' || move.kind === 'camera' && 'tileX' in move || move.kind === 'door' && move.open) ? move : undefined;
  }
  put(now: SceneNow, spot: SceneSpot, { tileX, tileY }: ScenePlace): void {
    const { scene } = now; if (spot.at === 'scene') this.#set(now, 'place of the scene', moveScene(scene, { spaceId: scene.spaceId, tileX, tileY })); else if (spot.at === 'cast') this.#set(now, 'where they are', changeCast(scene, spot.who, was => ({ ...was, tileX, tileY })));
    else if (spot.at === 'move') this.#set(now, 'where to', changeMove(scene, spot.step, spot.index, move => 'tileX' in move ? { ...move, tileX, tileY } : move));
  }
}
/** The scene of a stage with a name for every moment. */
export const sceneIn = (quest: Quest, stage: string): NamedScene | null => { const scene = sceneOf(quest.stages.find(({ id }) => id === stage)); return scene ? named(scene) : null; };
