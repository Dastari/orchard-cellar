import type { SkillTrack } from '@orchard/sim';
import type { Spell } from '@orchard/sim';
import type { SkillTreeModel } from '../../../skill-tree-ui.js';
import type { UiPoint, UiRect } from '../../../geometry.js';
import { pixelTextKey, pixelTextSurface } from '../../../pixel-ui.js';
import { placeUiWindowClose, paintUiFrameStyle, uiWindowClose } from '../window.js';
import type { UiStyle } from '../../layout/box.js';
import { UiElement, type UiElementKey } from '../../runtime/element.js';
import { UI_FRAME_SPECS } from '../../skin/frame-styles.js';
import { UI_GROUNDS } from '../../skin/grounds.js';
import { deskParts, type PageBox } from './desk.js';
import { initialRoadPose, SkillRoadCamera, type SkillRoadBounds } from './camera.js';
import { SkillMoments } from './moment.js';
import { sidewaysParts, titlePart, uprightParts } from './phone.js';
import { SkillLearner } from './plan.js';
import { skillRoadBackgroundWidth, skillRoadPlateBoxes, type SkillArtwork } from './road.js';
import { placeSkillRoad, skillLanesOf, skillRoadIds, skillRoadOfLane, skillTrackLook, skillTracksOf, type SkillRoad } from './roads.js';
import { SkillStage, type SkillPart } from './stage.js';
import { nextSkillStep, readSkillTrack, skillNodesOf, skillsToLearn, validSkillPlan, type SkillPlan, type SkillTrackState, type SkillView } from './state.js';
import { skillValueOf } from './values.js';
import type { SkillDo, SkillPageView, SkillSpell } from './view.js';

/** The skill window. It reads the skill data and the player's rows, keeps what is chosen and planned, and asks the server for one rank
 * at a time. How it looks follows from its size: the long road, the list with a sheet, or the list beside the chosen skill. */
export type SkillWindowMode = 'desk' | 'sideways' | 'upright';
export const SKILL_DESK = { width: 634, height: 397, leastWidth: 620, leastHeight: 330 } as const;
export const skillWindowMode = (width: number, height: number): SkillWindowMode => width >= SKILL_DESK.leastWidth && height >= SKILL_DESK.leastHeight ? 'desk' : width > height && width >= 320 ? 'sideways' : 'upright';
/** At a small interface a phone, or a screen that shows one pixel for each point, gets the window twice as large: its drawings have two px to a logical one. */
export function skillWindowZoom(width: number, height: number, touch: boolean): 1 | 2 { const { uiScale, dpr } = pixelTextSurface(); return (touch ? uiScale < 1.99 : uiScale * dpr < 1.5) && width >= 320 && height >= 300 ? 2 : 1; }
/** The place of the window in a viewport of its own pixels. On a phone it fills the screen. */
export function skillWindowPlace(width: number, height: number): UiRect {
  const mode = skillWindowMode(width, height), w = Math.min(width, mode === 'desk' ? SKILL_DESK.width : mode === 'sideways' ? SKILL_DESK.leastWidth : width <= 260 ? width : 240), h = Math.min(height, mode === 'desk' ? SKILL_DESK.height : mode === 'sideways' || width <= 260 ? height : 480);
  return { x: Math.floor((width - w) / 2), y: Math.floor((height - h) / 2), width: w, height: h };
}

/** What the window remembers between two openings. */
export interface SkillWindowMemory { track: string | null; listed: boolean; readonly chosen: Map<string, string>; readonly lanes: Map<string, string>; readonly plans: Map<string, SkillPlan> }
export const skillWindowMemory = (track: string | null = null): SkillWindowMemory => ({ track, listed: false, chosen: new Map(), lanes: new Map(), plans: new Map() });
/** The hotbar, for the spells a player knows. */
export interface SkillSpellBar {
  /** False when the bar is full. */ readonly put: (spell: Spell) => boolean; readonly remove: (spell: Spell) => void;
  readonly take: (spell: Spell) => void; /** The place in the window's own pixels. */ readonly dropAt: (point: UiPoint) => void; readonly putDown: () => void;
}
export interface UiSkillsOptions {
  readonly spellBar?: SkillSpellBar;
  readonly id?: string; readonly model: SkillTreeModel; readonly track?: SkillTrack; readonly artwork?: SkillArtwork; readonly memory?: SkillWindowMemory;
  /** Asks the server for one rank. A promise that rejects means the server refused it. */ readonly purchase: (nodeId: string) => void | Promise<void>;
  readonly reset: (track: SkillTrack) => void; readonly prioritize?: (nodeId: string) => void;
  readonly onKey?: (key: string, repeat: boolean) => boolean; readonly onClose?: () => void; readonly layout?: UiStyle;
}
export interface UiSkillsElement extends UiElement {
  readonly selectedTrack: SkillTrack; selectTrack(track: SkillTrack): void; updateSkills(model: SkillTreeModel): void;
  /** Whether the window fills the screen, so its frame may run out of the picture. */ setBleed(bleed: boolean): void;
  /** The element that should have the focus when the window opens. */ focusTarget(): UiElement | null;
}
const modelKey = (model: SkillTreeModel): string => [model.tracks.map(row => `${row.track}:${row.experience}:${row.spentPoints}:${row.bonusPoints}:${row.respecCount}`).join(), model.ranks.map(row => `${row.nodeId}:${row.rank}`).join(), model.balanceBronze, model.skillPriority?.join() ?? '', model.spells?.map(entry => `${entry.spell}:${entry.slot}`).join() ?? '',
  Object.entries(model.equipmentSkills?.bonuses ?? {}).filter(([, value]) => value > 0).join(), Object.entries(model.equipmentSkills?.maximums ?? {}).join()].join(';');

export function uiSkills(options: UiSkillsOptions): UiSkillsElement {
  let { model } = options, bleed = false, sheet = false, more = false, asking = false, query = '', notice: string | null = null, textKey = pixelTextKey(), size = '', disposed = false;
  let reveal: { readonly id: string; readonly glide?: boolean } | null = null, marks: ReadonlyMap<string, number> = new Map(), current: SkillPageView | null = null;
  const memory = options.memory ?? skillWindowMemory(), moments = new SkillMoments(), roads = new Map<string, SkillRoad>();
  /** Each tree remembers its pan/zoom pose while the Skills window stays open. */
  const roadCameras = new Map<string, SkillRoadCamera>();
  let activeCamera: { readonly road: SkillRoad; readonly camera: SkillRoadCamera } | null = null;
  const getActiveCamera = () => activeCamera;
  let reducedMotion = false;
  const roadCameraFor = (page: SkillPageView, viewSize: { readonly w: number; readonly h: number }): SkillRoadCamera => {
    const road = page.road!;
    const bounds: SkillRoadBounds = { viewW: viewSize.w, viewH: viewSize.h, bgW: skillRoadBackgroundWidth(road), bgH: road.height };
    let camera = roadCameras.get(road.id);
    if (!camera) {
      camera = new SkillRoadCamera(bounds, initialRoadPose(road, page.state, page.chosen, bounds));
      roadCameras.set(road.id, camera);
    } else {
      camera.resize(bounds);
    }
    activeCamera = { road, camera };
    return camera;
  };
  const syncRoadCamera = (): void => {
    if (!activeCamera) return;
    const { road, camera } = activeCamera;
    const area = stage.element('skills.road');
    if (!area) return;
    const s = camera.scrollTarget();
    area.scroll.maxX = s.maxX;
    area.scroll.maxY = s.maxY;
    area.scroll.x = s.x;
    area.scroll.y = s.y;
    area.setProps({ zoom: camera.target.zoom }, false);
    stage.syncLayout('skills.road', { w: s.pageW, h: s.pageH }, skillRoadPlateBoxes(road, camera.target.zoom));
    area.invalidate();
  };
  let nodes = skillNodesOf(model), key = modelKey(model), tracks = skillTracksOf(nodes);
  const first = () => tracks.includes(options.track ?? '') ? options.track! : tracks.includes(memory.track ?? '') ? memory.track! : tracks[0] ?? options.track ?? 'combat';
  let track = first() as string;
  for (const [of, plan] of memory.plans) memory.plans.set(of, validSkillPlan(model, of, plan));
  const planOf = (of: string): SkillPlan => learner.busyTrack === of ? learner.waiting : memory.plans.get(of) ?? [];
  const learner = new SkillLearner({ purchase: options.purchase, changed: () => { settle(); refresh(); } });
  /** Takes over what the server decided: what is learnt leaves the plan, what is refused stays in it with a word about why. */
  const settle = () => { const { result } = learner; if (!result || learner.busy) return; memory.plans.set(learningTrack, learner.waiting);
    const name = result.refused ? model.nodes.find(node => node.id === result.refused!.id)?.name ?? 'This skill' : '';
    notice = !result.refused ? null : result.silent ? `No answer about ${name} yet. Your plan is kept.` : `${name} could not be learnt. ${learner.waiting.length > 1 ? 'The rest was not sent and stays planned.' : 'It stays planned.'}`; learner.forget(); };
  let learningTrack = track;
  const mode = () => skillWindowMode(element.rect.width, element.rect.height), upright = () => mode() === 'upright';
  const roadOf = (id: SkillRoad['id']) => { let road = roads.get(id); if (!road) roads.set(id, road = placeSkillRoad(id, nodes, model.nodes)); return road; };
  const stateOf = (of: string) => readSkillTrack(model, of, planOf(of));
  /** The choice a track opens with: what is started, else something to learn on its first road. */
  const chosenOf = (state: SkillTrackState): SkillView | null => { const known = state.skills.get(memory.chosen.get(state.track) ?? ''); if (known) return known;
    const all = [...state.skills.values()]; const learn = skillsToLearn(state), near = skillRoadIds(state.track, nodes).map(id => learn.find(skill => (roadOf(id).lanes).includes(skill.lane ?? ''))).find(skill => skill !== undefined);
    return learn.find(skill => skill.rank > 0) ?? near ?? all.filter(skill => skill.rank > 0).sort((a, b) => b.level - a.level)[0] ?? all.find(skill => skill.kind !== 'root') ?? all[0] ?? null; };
  const view = (): SkillPageView => {
    const look = skillTrackLook(track), ground = UI_FRAME_SPECS[look.frame].ground, states = new Map(tracks.map(of => [of, stateOf(of)])), state = states.get(track) ?? stateOf(track), lanes = skillLanesOf(track, nodes), ids = skillRoadIds(track, nodes);
    const chosen = chosenOf(state), split = ids.length > 1 || lanes.some(lane => lane.later), wanted = memory.lanes.get(track) ?? chosen?.lane ?? lanes[0]?.id, lane = split ? lanes.find(entry => entry.id === wanted) ?? lanes[0] ?? null : null, desk = mode() === 'desk';
    const id = lane ? skillRoadOfLane(track, lane.id, nodes) : ids[0] ?? null, gear = model.equipmentSkills;
    return { model, nodes, tracks, states, track, look, ground, g: UI_GROUNDS[ground], state, plan: planOf(track), lanes, lane: desk ? null : lane, road: id ? roadOf(id) : null, chosen: upright() && !sheet ? null : chosen, skillIcons: options.artwork, moments,
      value: skill => { const node = nodes.find(entry => entry.id === skill); return node ? skillValueOf(node, { ranks: gear?.effective ?? state.ranks, nodes }) : null; },
      busy: learner.busy, notice, asking, affordable: model.balanceBronze >= state.respecCost, listed: memory.listed, more, sheet, query,
      priority: skill => !options.prioritize || skill.rank === 0 || (skill.node as { readonly gearBoostable?: boolean }).gearBoostable !== true ? null : model.skillPriority?.[0] === skill.id ? 'first' : 'later', spell: spellOf, do: actions };
  };
  const spellOf = (skill: SkillView): SkillSpell | null => { const trains = skill.node.capabilities; if (!options.spellBar || !trains) return null;
    const known = model.spells?.find(entry => entry.row.training.some(({ capability }) => trains.includes(capability))); return known ? { spell: known.spell, name: known.row.name, slot: known.slot } : null; };
  const actions: SkillDo = {
    track: next => { if (next === track || !tracks.includes(next)) return; track = next; memory.track = next; sheet = false; more = false; asking = false; notice = null; reveal = null; resetScroll(); refresh(); },
    lane: lane => { const state = stateOf(track), here = [...state.skills.values()].filter(skill => skill.lane === lane); memory.lanes.set(track, lane); more = false; if (!upright()) { const best = skillsToLearn(state, lane)[0] ?? here.filter(skill => skill.rank > 0).sort((a, b) => b.level - a.level)[0] ?? here.sort((a, b) => a.level - b.level)[0]; if (best) { memory.chosen.set(track, best.id); reveal = { id: best.id }; } } if (mode() !== 'desk') resetScroll(); refresh(); },
    choose: (id, show = false) => { const node = nodes.find(entry => entry.id === id); if (!node || node.track !== track) return; if (node.track === track && memory.chosen.get(track) !== id) asking = false; memory.chosen.set(track, id);
      if (show) { const lane = stateOf(track).skills.get(id)?.lane; if (lane) memory.lanes.set(track, lane); reveal = { id }; } if (upright()) sheet = true; refresh(); },
    open: id => { const again = current?.chosen?.id === id; if (mode() === 'desk' && again && memory.chosen.get(track) === id && stateOf(track).skills.get(id)?.fits) { actions.add(id); return; } actions.choose(id, sheet); },
    closeSheet: () => { sheet = false; refresh(); },
    add: id => { if (learner.busy) return; const plan = planOf(track), step = nextSkillStep(model, track, plan, id); if (!step) return; memory.plans.set(track, [...plan, step]); if (!upright() || sheet) memory.chosen.set(track, id); notice = null; asking = false; refresh(); },
    undo: () => { if (learner.busy) return; memory.plans.set(track, planOf(track).slice(0, -1)); notice = null; refresh(); },
    learn: () => { notice = null; learningTrack = track; learner.start(track, planOf(track), model); settle(); sheet = false; refresh(); },
    askBack: next => { asking = next; refresh(); },
    takeBack: () => { asking = false; notice = null; if (learner.busy) return; memory.plans.delete(track); options.reset(track as SkillTrack); refresh(); },
    bar: id => { const skill = stateOf(track).skills.get(id), known = skill && spellOf(skill); if (!known) return; notice = null;
      if (known.slot >= 0) options.spellBar?.remove(known.spell); else if (options.spellBar?.put(known.spell) === false) notice = 'Your bar is full. Take something off it first.'; refresh(); },
    carry: spell => ({ take: () => options.spellBar?.take(spell), drop: point => options.spellBar?.dropAt(point), cancel: () => options.spellBar?.putDown() }),
    prioritize: id => { options.prioritize?.(id); }, list: () => { memory.listed = !memory.listed; const chosen = chosenOf(stateOf(track)); if (chosen) reveal = { id: chosen.id }; refresh(); }, more: () => { more = true; refresh(); },
    find: text => { if (text === query) return; query = text; if (!text) { const editor = searchField(); if (editor && editor.props['value'] !== '') editor.setProps({ value: '' }, false); } refresh(); },
    resetRoad: () => { if (activeCamera && activeCamera.camera.reset(reducedMotion)) syncRoadCamera(); },
    close: () => options.onClose?.(),
  };
  const searchField = (): UiElement | undefined => { const find = (node: UiElement): UiElement | undefined => node.id === 'skills.find' ? node : node.children.map(find).find(found => found !== undefined); const field = stage.element('skills.search'); return field && find(field); };
  /** The plan and the actions stand on the page itself or, on a phone, on the sheet. */
  const deep = <T>(read: (stage: SkillStage) => T | undefined): T | undefined => read(stage) ?? [stage.stage('skills.sheet'), stage.stage('skills.sheet')?.stage('skills.sheet.frame')?.stage('skills.sheet.page')].map(inner => inner && read(inner)).find(found => found !== undefined);
  const resetScroll = () => { for (const area of ['skills.list', 'skills.learnable', 'skills.sheet.page', 'skills.info']) { const part = stage.element(area); if (part) { part.scroll.x = 0; part.scroll.y = 0; } } };

  function build(): void {
    const { width, height } = element.rect; if (width <= 0 || height <= 0) return;
    const page = current = view(), frame = page.look.frame, spec = UI_FRAME_SPECS[frame], whole: PageBox = { x: 0, y: 0, w: width * 2, h: height * 2 }, focus = ['skills.add', 'skills.learn', 'skills.undo', 'skills.reset', 'skills.reset.yes', 'skills.reset.no'].find(part => deep(stage => stage.state(part)?.current)); let parts: readonly SkillPart[];
    if (element.props['ground'] !== page.ground) element.setProps({ ground: page.ground }, false);
    if (mode() === 'desk') {
      const { inset, head } = spec;
      activeCamera = null;
      const made = deskParts(page, { x: inset.left * 2 + 4, y: (head + inset.top) * 2 + 4, w: (width - inset.left - inset.right) * 2 - 8, h: (height - head - inset.top - inset.bottom) * 2 - 8 }, {
        camera: viewSize => roadCameraFor(page, viewSize),
        syncCamera: syncRoadCamera,
        plateState: key => stage.stage('skills.road')?.state(key),
      });
      const plaque = frame === 'window' ? 14 : 16, right = Math.max(0, spec.close.right - plaque - 4), top = Math.max(0, spec.close.top - 3);
      marks = made.marks;
      parts = [{ kind: 'spot', key: 'skills.frame', ...whole, paint: ({ context, art, reducedMotion: rm }) => { reducedMotion = rm; if (art) paintUiFrameStyle(context, art, frame, { x: 0, y: 0, width, height }); } }, titlePart(page, 'game.skills.title', 'Skills', whole.w), ...made.parts,
        { kind: 'widget', key: 'game.skills.close', x: (width - 24 - right) * 2, y: top * 2, w: 48, h: 48, props: closeProps(frame), make: () => { const close = uiWindowClose({ id: 'game.skills.close', label: 'Close skills', onPress: actions.close }); close.setProps(closeProps(frame), false); return close; } }];
    } else { const made = mode() === 'sideways' ? sidewaysParts(page, whole) : uprightParts(page, whole, bleed); parts = made.parts; marks = made.marks; activeCamera = null; }
    stage.show(parts);
    syncRoadCamera();
    if (reveal) { const { id, glide = true } = reveal; reveal = null; const list = stage.element('skills.list'), mark = marks.get(id);
      if (list && mark !== undefined) { list.scroll.y = Math.max(0, Math.round(mark / 2) - 40); list.invalidate(); }
      const cam = getActiveCamera();
      if (cam) {
        const place = cam.road.places.get(id);
        if (place && cam.camera.revealPlace(place, cam.road, { glide, reducedMotion })) syncRoadCamera();
      } }
    if (focus) { const same = deep(stage => stage.element(focus)); if (!same || same.disabled) { const next = [deep(stage => stage.element('skills.learn')), stage.stage('skills.road')?.element(`skill:${page.chosen?.id}`)].find(entry => entry && !entry.disabled); next?.requestFocus(); } }
  }
  const closeProps = (frame: keyof typeof UI_FRAME_SPECS) => { const probe = new UiElement(); placeUiWindowClose(probe, frame); const { frameStyle, plaqueX, plaqueY } = probe.props; return { frameStyle, plaqueX, plaqueY }; };
  const refresh = () => { if (!disposed) { build(); element.invalidateRoot?.(false); } };

  /** From one plate of the road to the next in the direction of an arrow key. */
  function walk(event: UiElementKey): boolean {
    const road = current?.road, step = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[event.key]; if (!road || !step) return false;
    const plates = stage.stage('skills.road'), from = [...road.places.values()].find(place => plates?.state(`skill:${place.node.id}`)?.current) ?? (current?.chosen ? road.places.get(current.chosen.id) : undefined); if (!plates || !from) return false;
    let best: UiPoint & { readonly id: string } | null = null, least = Infinity;
    for (const place of road.places.values()) { const dx = place.x - from.x, dy = place.y - from.y, ahead = dx * step[0]! + dy * step[1]!, aside = Math.abs(dx * step[1]! + dy * step[0]!); if (place === from || ahead < 8 || aside > ahead * 3) continue; const far = ahead + aside * 1.6; if (far < least) { least = far; best = { id: place.node.id, x: place.x, y: place.y }; } }
    if (best) { actions.choose(best.id, true); plates.element(`skill:${best.id}`)?.requestFocus(); } return true;
  }
  const typing = () => { const field = searchField(); return field !== undefined && fieldFocused(field); };
  const fieldFocused = (field: UiElement) => field.hooks.animated === true;
  const element = new UiElement({ id: options.id ?? 'game.skills', kind: 'skills', label: 'Skills', props: { singlePointer: true, touchScroll: true }, style: { display: 'stack', overflow: 'clip', zLayer: 'modal', width: 'grow', height: 'grow', ...options.layout },
    onArrange(target) { const next = `${target.rect.width}x${target.rect.height}`; if (next === size && textKey === pixelTextKey()) return; size = next; textKey = pixelTextKey(); build(); },
    onKeyCapture(event) {
      if (typing()) return false;
      if ((event.key === 'PageUp' || event.key === 'PageDown') && !(mode() === 'desk' && memory.listed)) { if (!event.repeat && !sheet) { const at = tracks.indexOf(track); actions.track(tracks[(at + (event.key === 'PageUp' ? -1 : 1) + tracks.length) % tracks.length]!); } return true; }
      if (mode() === 'desk' && !memory.listed && !query && stage.stage('skills.road') && [...current?.road?.places.keys() ?? []].some(id => stage.stage('skills.road')!.state(`skill:${id}`)?.current)) return walk(event);
      return false;
    },
    onKey(event) { return options.onKey?.(event.key, event.repeat === true) ?? false; },
    onDismiss() { if (query) actions.find(''); else if (asking) actions.askBack(false); else actions.close(); },
    // Closed while learning: the rank that was asked for is the server's now, the ones after it stay planned.
    onDispose() { disposed = true; if (learner.busyTrack) memory.plans.set(learner.busyTrack, learner.waiting.slice(1)); learner.dispose(); },
  });
  const stage = new SkillStage(element);
  const made = Object.assign(element, {
    selectTrack(next: SkillTrack) { if (tracks.includes(next)) actions.track(next); else memory.track = next; },
    updateSkills(next: SkillTreeModel) {
      const catalog = next.nodes !== model.nodes || next.progression !== model.progression, nextKey = modelKey(next); if (!catalog && nextKey === key) { model = next; return; }
      const before = stateOf(track); model = next; key = nextKey;
      if (catalog) { nodes = skillNodesOf(model); tracks = skillTracksOf(nodes); roads.clear(); if (!tracks.includes(track)) track = first(); } else nodes = skillNodesOf(model);
      learner.see(model); settle(); for (const [of, plan] of memory.plans) if (learner.busyTrack !== of) memory.plans.set(of, validSkillPlan(model, of, plan));
      const after = stateOf(track); if (before.track === after.track) for (const skill of after.skills.values()) { const old = before.skills.get(skill.id); if (old && skill.rank > old.rank) { moments.begin({ id: skill.id, track, before, after, rank: skill.rank }); break; } }
      refresh();
    },
    setBleed(next: boolean) { if (bleed !== next) { bleed = next; refresh(); } },
    focusTarget() { const id = current?.chosen?.id; return (id ? stage.stage('skills.road')?.element(`skill:${id}`) ?? stage.stage('skills.list')?.element(`skills.row.${id}`) : null) ?? stage.element(`skills.track.${track}`) ?? null; },
  });
  return Object.defineProperty(made, 'selectedTrack', { get: () => track }) as UiSkillsElement;
}
