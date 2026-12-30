import { questSceneIssues, type QuestContentDefinition, type QuestShownFigure } from '@orchard/sim/quest-engine';
import { ui, uiFixed, type UiDialogueElement, UI_STUDIO_SCENE_HEAD, UI_STUDIO_SCENE_ROW, UI_STUDIO_SHELF, type UiElement, type UiRect, type UiStudioPictureSource, type UiStudioSceneView } from '@orchard/ui/studio';
import { count, type QuestDesk } from '../quests/desk.js';
import { newScene, sceneOf, setScene } from '../quests/scene-edit.js';
import { QuestSceneDesk, SCENE_BLOCKS, sceneIn, type SceneNow, type SceneSpot } from '../quests/scene-desk.js';
import { ScenePlayer, sceneStill, type SceneFigure } from '../quests/scene-play.js';
import { CAMERA_ROW, HELD_ROW, SCREEN_ROW, stillTick, stretchEffect } from '../quests/scene-effects.js';
import { DOOR_ROW, followed, lineUp, LIGHT_ROW, placesAt, saidSeconds, sceneFault, SAYS_NOTHING, SILENCE, SOUND_ROW, type SceneAnswers } from '../quests/scene-way.js';
import { stageTitle } from '../quests/words.js';
import type { StudioFrameApp } from './app.js';
import { QuestSceneStage, type SceneSight } from './quest-screen-stage.js';

/** `TALK` is the room that the game's talk window takes, `ENOUGH` what the window on the right needs to end above the line, `FRAME` its wood and the room around it. */
const HURRY_TICKS = 60, CONTROLS = 24, TALK = 142, ENOUGH = 230, FRAME = 60;
/** A page lower than this has room for the picture or for the line, not for both. */
const SMALL = 380;
/** Where the scene that is being tried is remembered, in the drafts of this visit. */
const TRIED = 'studio.scene.tried';
/** Why the world did not begin a trial, in words for a writer. */
function tryFault(error: unknown): string {
  const code = String(error);
  return code.includes('scene_place_blocked') ? 'Nobody can stand near the scene. Move it to free ground, or let it begin from further away.' : code.includes('scene_place_not_there') ? 'The place of this scene is not in the world now.'
    : code.includes('scene_not_finished') ? 'The scene is not finished yet. "To mend" on the right says what is missing.' : code.includes('scene_too_long') ? 'The scene is too long to be tried.'
      : code.includes('Content changed') ? 'The content of the game has changed meanwhile. Go back to the game and open Studio again.' : 'The game did not let you try this now. Go back to the game, open Studio again and try once more.';
}
export interface QuestScenesHost {
  readonly app: StudioFrameApp; readonly desk: QuestDesk; readonly writable: () => boolean; readonly change: (was: QuestContentDefinition, name: string, quest: QuestContentDefinition, more?: boolean) => boolean; readonly say: (words: string) => void;
}
/** The scenes of a quest: the real place, the line of moments under it, and everything about what is chosen on the right. */
export class QuestScenes {
  spot: SceneSpot = { at: 'scene' }; stageId: string | null = null; readonly stage: QuestSceneStage; readonly panels: QuestSceneDesk;
  #answers: SceneAnswers = new Map(); #player: ScenePlayer | null = null; #playing: string | null = null; readonly #views = new Map<string, UiStudioSceneView>(); #now: SceneNow | null = null; #for = '';
  constructor(readonly host: QuestScenesHost) {
    const { app, desk } = host;
    this.stage = new QuestSceneStage(app, tile => { if (this.#now) this.panels.put(this.#now, this.spot, tile); });
    this.panels = new QuestSceneDesk({ desk, writable: host.writable, refresh: () => app.refresh(), change: host.change, go: spot => this.go(spot), face: entry => this.face(entry), answerOf: step => { const found = this.#now?.scene.steps.find(({ id }) => id === step); return found?.ask ? followed(found, this.#answers) : SILENCE; }, say: host.say });
  }
  get playing(): boolean { return this.#player !== null; }
  /** Somebody of a scene as a picture: their face, or the thing itself. */
  face(entry: QuestShownFigure): UiStudioPictureSource {
    const { app } = this.host; if (entry.kind === 'person') return () => app.pictures.somebody({ actorAsset: '', outfit: entry.outfit } as never); const { look } = entry; if ('item' in look) return app.pictures.item(look.item);
    const sprite = app.registry?.objects.get(look.object)?.components.sprite as { readonly asset?: string; readonly animationByState?: Readonly<Record<string, string>> } | undefined; return sprite?.asset ? () => app.pictures.frame(sprite.asset!, sprite.animationByState?.['default']) : { icon: 'box' };
  }
  go(spot: SceneSpot): void { const { desk, app } = this.host; desk.settle(); desk.picking = null; desk.open = null; this.stop(false); this.spot = spot; app.refresh(); }
  stop(refresh = true): void { if (!this.#player) return; const { step } = this.#player; this.#answers = this.#player.answers(this.#answers); this.#player = null; this.#playing = null; this.spot = { at: 'moment', step }; if (refresh) this.host.app.refresh(); }
  /** One thing less lies open. False when the whole scene is shown already. */
  back(): boolean { if (this.#player) { this.stop(); return true; } if (this.spot.at === 'scene') return false; this.go(this.spot.at === 'move' ? { at: 'moment', step: this.spot.step } : { at: 'scene' }); return true; }
  leave(): void { this.stop(false); }
  /** The scene as the page shows it now. */
  current(): SceneNow | null { return this.#now; }

  /** The scene that is worked on: that of the chosen stage, else the first one of the quest. */
  #look(quest: QuestContentDefinition): SceneNow | null {
    const stages = quest.stages.filter(stage => sceneOf(stage)), stage = stages.find(({ id }) => id === this.stageId) ?? stages[0]; if (!stage) { this.#now = null; return null; }
    const key = `${quest.id} ${stage.id}`; if (key !== this.#for) { this.#for = key; this.#answers = new Map(); this.#player = null; this.spot = { at: 'scene' }; this.stage.reset(); } this.stageId = stage.id;
    const scene = sceneIn(quest, stage.id)!, chosen = this.spot.at === 'move' ? `${this.spot.step}.${this.spot.index}` : null; let line = lineUp(scene, this.#answers, chosen);
    // What is chosen may stand on another way than the one that is shown.
    if ('step' in this.spot && !line.moments.some(({ id }) => id === (this.spot as { step: string }).step)) { const way = this.#wayTo(scene, this.spot.step); if (way) { this.#answers = way; line = lineUp(scene, way, chosen); } else this.spot = { at: 'scene' }; }
    return this.#now = { quest, stage: stage.id, scene, line };
  }
  #wayTo(scene: SceneNow['scene'], step: string): SceneAnswers | null {
    const asks = scene.steps.filter(({ ask }) => ask), tries = (index: number, made: SceneAnswers): SceneAnswers | null => {
      if (lineUp(scene, made, null).moments.some(({ id }) => id === step)) return made; const here = asks[index]; if (!here) return null;
      for (const answer of [...here.ask!.answers.map(({ id }) => id), SILENCE]) { const found = tries(index + 1, new Map([...made, [here.id, answer]])); if (found) return found; } return null;
    }; return asks.length > 6 ? null : tries(0, this.#answers);
  }
  play(): void {
    const now = this.#now; if (!now) return; if (this.#player) { this.stop(); return; } this.host.desk.settle(); const from = 'step' in this.spot ? now.line.path.findIndex(index => now.scene.steps[index]!.id === (this.spot as { step: string }).step) : 0;
    this.#player = new ScenePlayer(now.scene, now.line.path.slice(0, Math.max(0, from) + 1), performance.now()); this.#playing = this.#player.step; this.host.app.refresh();
  }
  #trying = false;
  /** Plays the scene as it lies here in the running game, only for whoever wrote it, from the chosen moment on. */
  async try(): Promise<void> {
    const now = this.#now, { app, desk, say } = this.host, tryScene = app.controller.liveAdapter()?.tryScene; if (!now || this.#trying) return; this.stop(false); desk.settle();
    if (!app.game || !tryScene) { say('Open Studio inside the game for this: press F4 while you play, and choose Quests. The scene then plays at its real place, only for you.'); return; }
    const fault = questSceneIssues(now.scene)[0]; if (fault !== undefined) { say(`First mend this: ${sceneFault(fault, now.scene).words}`); return; }
    const { spot } = this, at = 'step' in spot ? now.line.path.findIndex(index => now.scene.steps[index]!.id === spot.step) : 0; this.#trying = true; app.refresh();
    try { await tryScene(JSON.stringify(now.scene), now.line.path.slice(0, Math.max(0, at) + 1)); }
    catch (error) { say(tryFault(error)); return; } finally { this.#trying = false; }
    app.game.drafts.setItem(TRIED, JSON.stringify({ quest: now.quest.id, stage: now.stage, spot })); app.game.back();
  }
  /** Back from a trial: the page lies open as it was. */
  again(): void {
    const { app } = this.host, kept = app.game?.drafts.getItem(TRIED); if (!app.game || !kept) return; app.game.drafts.removeItem(TRIED);
    const { quest, stage, spot } = JSON.parse(kept) as { readonly quest: string; readonly stage: string; readonly spot: SceneSpot }; app.goTo('/author/quests'); app.quests.show(quest, 'scenes'); this.stageId = stage; this.#for = `${quest} ${stage}`; this.spot = spot; app.refresh();
  }
  answer(id: string): void { if (this.#player?.answer(id, performance.now())) this.host.app.refresh(); }

  /** What the picture shows at this very moment. */
  #sight(now: SceneNow): SceneSight {
    const { scene, line } = now, { spot } = this, base = { spaceId: scene.spaceId, middle: scene };
    if (this.#player) return { ...base, still: sceneStill(scene, this.#player.path, this.#player.tick(performance.now())), faint: [], ways: [], names: [] };
    const cast = scene.cast.map((entry): SceneFigure => ({ entry, tileX: entry.tileX, tileY: entry.tileY, facing: entry.kind === 'person' ? entry.facing : 'down', moving: false, ...(entry.kind === 'thing' && 'object' in entry.look ? { ...(entry.look.lit === undefined ? {} : { lit: entry.look.lit }), ...(entry.look.open === undefined ? {} : { open: entry.look.open }) } : {}) })), mark = this.panels.mark(now, spot);
    if (!('step' in spot)) return { ...base, still: { figures: cast, doors: [], light: 100, said: [], ticks: 0 }, faint: [], ways: [], ...(mark ? { mark } : {}), ...(spot.at === 'scene' ? { near: { at: scene, tiles: scene.withinTiles } } : {}), names: cast.map(({ entry }) => ({ text: entry.name, at: entry, chosen: spot.at === 'cast' && spot.who === entry.id })) };
    const at = line.path.findIndex(index => scene.steps[index]!.id === spot.step), index = line.path[at]!, step = scene.steps[index]!, still = sceneStill(scene, line.path.slice(0, at + 1), stillTick(step, spot.at === 'move' ? step.does[spot.index] : undefined)), places = placesAt(scene, line.path, index), asks = step.ask ? [{ who: step.ask.who, text: step.ask.body }] : [];
    return { ...base, still: still && { ...still, said: [...still.said, ...asks] }, faint: [], ...(mark ? { mark } : {}), ways: step.does.flatMap((move, place) => { const from = move.kind === 'walk' ? places.get(move.who) : undefined; return move.kind === 'walk' && from ? [{ from, to: move, chosen: spot.at === 'move' && spot.index === place }] : []; }), names: [] };
  }

  // ---------- the page ----------
  /** How much of the page the line and its buttons take. On a small page it is folded away while the scene plays. */
  #foot(now: SceneNow, height: number): { readonly tall: number; readonly foot: number } { const small = height < SMALL, rows = 2 + now.line.lanes + new Set(now.line.blocks.filter(({ row }) => row === CAMERA_ROW || row === HELD_ROW).map(({ row }) => row)).size + now.scene.cast.length + Math.max(1, now.line.doors.length), tall = small && this.#player ? 0 : UI_STUDIO_SCENE_HEAD + Math.min(rows, small ? 5 : 9) * UI_STUDIO_SCENE_ROW + 4; return { tall, foot: tall + CONTROLS }; }
  /** What stays free under the window on the right, so that the end of the line can be seen. On a small page nothing does: there the line is pulled out from under it. */
  under(quest: QuestContentDefinition, height: number): number { const now = this.#look(quest), foot = now ? this.#foot(now, height).foot : 0; return height - foot >= ENOUGH ? foot : 0; }
  /** The picture and everything that lies over it. `across` is what the window on the right covers. */
  page(quest: QuestContentDefinition, across: number, width: number, height: number): readonly UiElement[] {
    const { app } = this.host, { studio } = ui, now = this.#look(quest); if (!now) return [ui.flex({ position: 'absolute', inset: { left: 0, right: 0, top: 0, bottom: 0 }, align: 'center', justify: 'center' }, [ui.studio.pane({ id: 'scene.none', title: 'No scene yet', layout: { width: uiFixed(230), gap: 4 }, children: [ui.text('A scene plays in the world, before the eyes of one player: somebody comes, the light sinks, words are said.', { wrap: true, layout: { width: 'grow' } }), ui.button({ id: 'scene.new.first', label: 'New scene', icon: 'plus', tone: 'success', size: 'md', disabled: !this.host.writable(), layout: { width: 'grow' }, onPress: () => this.add(quest) })] })])];
    const { scene, line } = now, player = this.#player; if (player) this.#keepPlaying();
    const doors = line.doors, cast = scene.cast, used = (row: string) => line.blocks.some(block => block.row === row), rows = [{ id: SCREEN_ROW, label: 'Screen', picture: { glyph: 'screen' } as const, lanes: line.lanes }, ...(used(CAMERA_ROW) ? [{ id: CAMERA_ROW, label: 'Camera', picture: { glyph: 'camera' } as const }] : []), ...(used(HELD_ROW) ? [{ id: HELD_ROW, label: 'The player', picture: { glyph: 'held' } as const }] : []), { id: LIGHT_ROW, label: 'Light', picture: { glyph: 'sun' } as const }, ...cast.map(entry => ({ id: entry.id, label: entry.name, picture: this.face(entry), chosen: this.spot.at === 'cast' && this.spot.who === entry.id })), ...(doors.length ? doors : ['door_1']).map((id, index) => ({ id: `${DOOR_ROW}${id}`, label: index ? `Door of light ${index + 1}` : 'Door of light', picture: { glyph: 'gate' } as const })), { id: SOUND_ROW, label: 'Sound', picture: { glyph: 'note' } as const }];
    const left = width - across, small = height < SMALL, { tall, foot } = this.#foot(now, height), chosen = player ? player.step : 'step' in this.spot ? this.spot.step : undefined, view = this.#view(`${quest.id} ${now.stage}`);
    const asked = line.moments.filter(({ ask }) => ask), here = line.moments.findIndex(({ id }) => id === chosen), question = asked.findLast(({ id }) => line.moments.findIndex(entry => entry.id === id) <= here) ?? asked[0];
    const over = player && asked.length ? TALK : 0, covered = this.under(quest, height) ? 0 : across;
    const room = (bounds: UiRect): UiRect => { const { scale } = app.root; return { x: bounds.x, y: bounds.y + (small ? 22 : 26) * scale, width: Math.max(1, bounds.width - across * scale), height: Math.max(1, bounds.height - (foot + over + (small ? 22 : 26)) * scale) }; };
    const talk = player ? this.#talk() : null, stages = quest.stages.filter(stage => sceneOf(stage));
    return [
      this.stage.page(() => this.#sight(now), room, this.host.writable() && !player, bounds => ({ x: bounds.x, y: bounds.y, width: Math.max(1, bounds.width - across * app.root.scale), height: Math.max(1, bounds.height - foot * app.root.scale) })),
      ui.flex({ position: 'absolute', inset: { left: uiFixed(6), top: uiFixed(6) } }, [small ? studio.slip({ parts: () => [stageTitle(quest, now.stage), `${count(line.moments.length, 'moment')}, ${saidSeconds(line.seconds)}`], layout: { width: uiFixed(Math.max(60, left - 20)) } }) : ui.studio.pane({ id: 'scene.strip', title: stageTitle(quest, now.stage), frame: 'glass', layout: { minWidth: uiFixed(Math.min(180, 16 + 6 * stageTitle(quest, now.stage).length)), direction: 'row', gap: 4, align: 'center' }, children: [studio.quiet(`${count(line.moments.length, 'moment')}, ${saidSeconds(line.seconds)}`), ...(stages.length > 1 ? [ui.button({ id: 'scene.all', label: 'All scenes', icon: 'list', size: 'sm', onPress: () => this.all(quest) })] : [])] })]),
      ...(talk ? [ui.flex({ position: 'absolute', inset: { left: 0, bottom: uiFixed(foot + 4) }, width: uiFixed(left), align: 'center' }, [talk])] : question ? [ui.flex({ position: 'absolute', inset: { left: uiFixed(6), bottom: uiFixed(foot + 4) } }, [this.#ways(question.step)])] : []),
      ui.flex({ position: 'absolute', inset: { left: 0, right: 0, bottom: 0 }, height: uiFixed(foot) }, [
        studio.band({ id: 'scene.controls', edge: 'bottom', layout: { width: 'grow', height: uiFixed(CONTROLS), padding: { left: 4, right: 4, top: 2 }, gap: 4 }, children: [
          ui.button({ id: 'scene.play', label: player ? 'Stop' : this.spot.at === 'scene' || this.spot.at === 'cast' ? 'Play it' : 'Play from here', icon: player ? 'stop' : 'play', tone: 'primary', size: 'md', onPress: () => this.play() }),
          ui.button({ id: 'scene.try', label: 'Try it in the game', icon: 'swap', tone: 'success', size: 'md', disabled: this.#trying || !this.host.writable(), onPress: () => { void this.try(); } }),
          ...(left > 420 ? [studio.slip({ parts: () => [player ? `It plays: moment ${here + 1} of ${line.moments.length}` : 'Press a free place to add something', ...(player || left < 640 ? [] : ['Pull the end of a moment to make it longer'])], layout: { width: uiFixed(Math.min(left - 180, 400)) } })] : [])] }),
        ...(tall === 0 ? [] : [studio.sceneLine({ id: 'scene.line', label: `The moments of ${stageTitle(quest, now.stage)}`, rows, moments: line.moments, blocks: line.blocks, view, ...(chosen ? { chosen } : {}), covered, names: small ? 78 : 96, layout: { height: uiFixed(tall) },
          playhead: () => this.#player ? { moment: this.#player.step, part: this.#player.tick(performance.now()) / (scene.steps.find(({ id }) => id === this.#player!.step)?.ticks ?? 1) } : null,
          onRow: id => { if (cast.some(entry => entry.id === id)) this.go({ at: 'cast', who: id }); }, onMoment: step => this.go({ at: 'moment', step }), onBlock: id => { const cut = id.lastIndexOf('.'), step = id.slice(0, cut); this.go({ at: 'move', step, index: Number(id.slice(cut + 1)) }); },
          ...(this.host.writable() ? { onFree: (at: string, step: string) => this.panels.free(now, at, step), onStretch: (block: string, end: 'from' | 'to', moment: string) => { const made = stretchEffect(scene, line.path, block, end, moment); if (made && this.host.change(quest, 'how long it lasts', setScene(quest, now.stage, made.scene))) this.go({ at: 'move', step: made.step, index: made.index }); }, onLength: (step: string, seconds: number) => { this.host.change(quest, 'length', this.#long(now, step, seconds)); } } : {}) })])]),
    ];
  }
  #long({ quest, stage, scene }: SceneNow, step: string, seconds: number): QuestContentDefinition { return { ...quest, stages: quest.stages.map(entry => entry.id === stage ? { ...entry, scene: { ...scene, steps: scene.steps.map(one => one.id === step ? { ...one, ticks: Math.round(seconds * 20) } : one) } } : entry) }; }
  #view(key: string): UiStudioSceneView { let view = this.#views.get(key); if (!view) { view = { x: 0, y: 0 }; this.#views.set(key, view); } return view; }
  /** The line shows one way at a time; here one chooses which. */
  #ways(step: SceneNow['scene']['steps'][number]): UiElement {
    const ask = step.ask!, at = followed(step, this.#answers), take = (answer: string) => { this.#answers = new Map([...this.#answers, [step.id, answer]]); this.go({ at: 'move', step: step.id, index: -1 }); };
    return ui.flex({ direction: 'row', gap: 4, align: 'center' }, [ui.studio.slip({ parts: () => ['They answer'], layout: { width: uiFixed(68) } }), ...[...ask.answers, { id: SILENCE, label: SAYS_NOTHING }].map(({ id, label }) => ui.button({ id: `scene.way.${id}`, label, size: 'sm', ...(id === at ? { tone: 'primary' as const, icon: 'check' as const } : {}), onPress: () => take(id) }))]);
  }
  /** While it plays a question stands there as the game shows it, with the time that is left. */
  #talk(): UiElement | null {
    const { scene } = this.#player!, model = this.#asked(); if (!model) { this.#window = null; return null; } const ask = scene.steps.find(({ id }) => id === model.id)!.ask!, who = scene.cast.find(({ id }) => id === ask.who);
    return this.#window = ui.studio.talk({ model, face: who ? this.face(who) : { icon: 'info' }, onChoose: id => this.answer(id), onClose: () => this.stop() });
  }
  #window: UiDialogueElement | null = null;
  #asked() {
    const { scene, step: here } = this.#player!, step = scene.steps.find(({ id }) => id === here)!, { ask } = step; if (!ask) return null; const left = step.ticks - this.#player!.tick(performance.now());
    return { id: step.id, speaker: scene.cast.find(({ id }) => id === ask.who)?.name ?? '', body: ask.body, choices: ask.answers.map(({ id, label }) => ({ id, label })), time: { left: Math.max(0, left / step.ticks), hurry: left <= HURRY_TICKS } };
  }
  #frame = 0;
  #keepPlaying(): void {
    if (this.#frame) return; const { app } = this.host;
    this.#frame = requestAnimationFrame(() => {
      this.#frame = 0; const player = this.#player; if (!player) return; player.update(performance.now()); if (player.over) { this.stop(); return; }
      this.#answers = player.answers(this.#answers);
      if (player.step !== this.#playing) { this.#playing = player.step; app.refresh(); } else { const model = this.#asked(); if (model) this.#window?.updateDialogue(model); } app.root.invalidate(); this.#keepPlaying();
    });
  }
  /** The window on the right. While it plays the picture has all the room. */
  side(quest: QuestContentDefinition, height: number): { readonly title: string; readonly children: UiElement[] } | null { const now = this.#look(quest); return !now || this.#player ? null : { title: this.panels.title(now, this.spot), children: this.panels.page(now, this.spot, Math.max(80, height - this.under(quest, height) - FRAME)) }; }
  has(quest: QuestContentDefinition): boolean { return quest.stages.some(stage => sceneOf(stage)); }

  // ---------- around it ----------
  all(quest: QuestContentDefinition): void {
    const { desk } = this.host, stages = quest.stages.filter(stage => sceneOf(stage));
    desk.pick({ title: 'The scenes of this quest', ...(this.stageId ? { chosen: this.stageId } : {}), all: [...stages.map(({ id }) => ({ id, name: stageTitle(quest, id), words: `${count(sceneOf(quest.stages.find(stage => stage.id === id))!.steps.length, 'moment')}`, picture: { icon: 'play' } as const })), ...(stages.length < quest.stages.length ? [{ id: '@new', name: 'New scene', picture: { icon: 'plus' } as const }] : [])], pick: id => { if (id === '@new') this.add(quest); else { this.stageId = id; this.go({ at: 'scene' }); } } });
  }
  /** A stage has one scene at most. It begins at a place that is chosen, with nobody in it. */
  add(quest: QuestContentDefinition): void {
    const { desk } = this.host, free = quest.stages.filter(stage => stage.scene === undefined), where = (stage: string) => desk.pick(desk.aPlace('Where does it play?', place => { if (this.host.change(quest, 'new scene', newScene(quest, stage, place))) { this.stageId = stage; this.go({ at: 'scene' }); } }));
    if (free.length === 0) { this.host.say('Every stage has its scene already. Add a stage first.'); return; } if (free.length === 1) { where(free[0]!.id); return; }
    desk.pick({ title: 'In which stage?', all: free.map(({ id }) => ({ id, name: stageTitle(quest, id), words: 'It begins when they come near while this stage lasts', picture: { icon: 'right' } as const })), pick: where });
  }
  shelf(quest: QuestContentDefinition, room: number): UiElement {
    const { studio } = ui, size = { width: uiFixed(46) }, now = this.#look(quest), all = quest.stages.filter(stage => sceneOf(stage)).length, writable = this.host.writable() && now !== null && !this.#player, fit = Math.max(3, Math.min(SCENE_BLOCKS.length, Math.floor((room - 96) / 48))), shown = fit >= SCENE_BLOCKS.length ? SCENE_BLOCKS : SCENE_BLOCKS.slice(0, fit - 1);
    const picture = (block: typeof SCENE_BLOCKS[number]): UiStudioPictureSource => ({ glyph: block.glyph }), put = (id: typeof SCENE_BLOCKS[number]['id']) => { if (now) this.panels.block(now, id, this.spot); };
    return studio.band({ id: 'scene.shelf', edge: 'bottom', layout: { width: 'grow', height: uiFixed(UI_STUDIO_SHELF), padding: { left: 6, right: 6, top: 4 }, gap: 2, overflow: 'clip', ...(room > 900 ? { justify: 'center' as const } : {}) }, children: [
      ui.flex({ width: uiFixed(80), gap: 4, shrink: 0 }, [studio.word({ id: 'scene.shelf.all', label: count(all, 'scene'), bold: true, after: 'v', layout: { width: 'grow' }, onPress: () => this.all(quest) }), studio.word({ id: 'scene.new', label: 'New scene', picture: { icon: 'plus' }, disabled: !this.host.writable(), layout: { width: 'grow' }, onPress: () => this.add(quest) })]), studio.gap(),
      ...shown.map(block => studio.choice({ id: `scene.block.${block.id}`, label: block.name, picture: picture(block), fit: 'contain', disabled: !writable, layout: size, onPress: () => put(block.id) })),
      ...(shown.length < SCENE_BLOCKS.length ? [studio.choice({ id: 'scene.block.more', label: 'More', picture: { icon: 'list' }, disabled: !writable, layout: size, onPress: () => this.host.desk.pick({ title: 'What happens?', all: SCENE_BLOCKS.map(block => ({ id: block.id, name: block.name, picture: picture(block) })), pick: id => put(id as 'walk') }) })] : [])] });
  }
}
