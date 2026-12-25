import type { Spell, SkillTrack } from '@orchard/sim';
import type { SkillTreeModel } from '../../../skill-tree-ui.js';
import type { UiPoint } from '../../../geometry.js';
import { uiBookHost, type UiBookHostElement } from '../book/host.js';
import { uiGameBookPage, type UiGameBookNavigation, type UiGameBookPage } from '../character-book.js';
import type { UiElement, UiElementKey } from '../../runtime/element.js';
import { UI_GROUNDS } from '../../skin/grounds.js';
import { frameRoadBox, skillRoadMinZoom, SkillRoadCamera, type SkillRoadBounds } from './camera.js';
import { SkillMoments } from './moment.js';
import { skillsPageParts } from './page.js';
import { SkillLearner } from './plan.js';
import { skillRoadBackgroundWidth, skillRoadPlateBoxes, type SkillArtwork } from './road.js';
import { placeSkillRoad, skillLanesOf, skillPlateBox, skillRoadIds, skillRoadOfLane, skillTrackLook, skillTracksOf, type SkillRoad } from './roads.js';
import type { SkillStage } from './stage.js';
import { nextSkillStep, readSkillTrack, skillNodesOf, skillsToLearn, validSkillPlan, type SkillPlan, type SkillTrackState, type SkillView } from './state.js';
import { skillValueOf } from './values.js';
import type { SkillDo, SkillPageView, SkillSpell } from './view.js';

/** The Skills chapter of the player's book. It reads the skill data and the player's rows, keeps what is chosen and planned, and asks the
 * server for one rank at a time. */
/** What the page remembers between two openings. */
export interface SkillsMemory { track: string | null; listed: boolean; readonly chosen: Map<string, string>; readonly lanes: Map<string, string>; readonly plans: Map<string, SkillPlan> }
export const skillsMemory = (track: string | null = null): SkillsMemory => ({ track, listed: false, chosen: new Map(), lanes: new Map(), plans: new Map() });
/** The hotbar, for the spells a player knows. */
export interface SkillSpellBar {
  /** False when the bar is full. */ readonly put: (spell: Spell) => boolean; readonly remove: (spell: Spell) => void;
  readonly take: (spell: Spell) => void; /** The place in the page's own pixels. */ readonly dropAt: (point: UiPoint) => void; readonly putDown: () => void;
}
export interface UiSkillsOptions extends UiGameBookNavigation {
  readonly spellBar?: SkillSpellBar; readonly page?: UiGameBookPage;
  readonly model: SkillTreeModel; readonly track?: SkillTrack; readonly artwork?: SkillArtwork; readonly memory?: SkillsMemory;
  /** Asks the server for one rank. A promise that rejects means the server refused it. */ readonly purchase: (nodeId: string) => void | Promise<void>;
  readonly reset: (track: SkillTrack) => void; readonly prioritize?: (nodeId: string) => void;
}
export interface UiSkillsElement extends UiElement {
  readonly selectedTrack: SkillTrack; selectTrack(track: SkillTrack): void; updateSkills(model: SkillTreeModel): void; setPage(page: UiGameBookPage): void;
  /** The element that should have the focus when the page opens. */ focusTarget(): UiElement | null;
}
/** A tree opens so close that every name can be read. */
const OPENING_ZOOM = 1;
const modelKey = (model: SkillTreeModel): string => [model.tracks.map(row => `${row.track}:${row.experience}:${row.spentPoints}:${row.bonusPoints}:${row.respecCount}`).join(), model.ranks.map(row => `${row.nodeId}:${row.rank}`).join(), model.balanceBronze, model.skillPriority?.join() ?? '', model.spells?.map(entry => `${entry.spell}:${entry.slot}`).join() ?? '',
  Object.entries(model.equipmentSkills?.bonuses ?? {}).filter(([, value]) => value > 0).join(), Object.entries(model.equipmentSkills?.maximums ?? {}).join()].join(';');

export function uiSkills(options: UiSkillsOptions): UiSkillsElement {
  let { model, page = uiGameBookPage(640, 400) } = options, more = false, asking = false, searching = false, query = '', notice: string | null = null, disposed = false;
  let reveal: { readonly id: string; readonly glide?: boolean } | null = null, marks: ReadonlyMap<string, number> = new Map(), current: SkillPageView | null = null;
  const memory = options.memory ?? skillsMemory(), moments = new SkillMoments(), roads = new Map<string, SkillRoad>();
  /** Each tree remembers its place and zoom while the page stays open. */
  const roadCameras = new Map<string, SkillRoadCamera>();
  let activeCamera: { readonly road: SkillRoad; readonly camera: SkillRoadCamera } | null = null;
  let reducedMotion = false;
  const roadCameraFor = (page: SkillPageView, viewSize: { readonly w: number; readonly h: number }): SkillRoadCamera => {
    const road = page.road!;
    const bounds: SkillRoadBounds = { viewW: viewSize.w, viewH: viewSize.h, bgW: skillRoadBackgroundWidth(road), bgH: road.height };
    let camera = roadCameras.get(road.id);
    if (!camera) {
      const place = page.chosen && road.places.get(page.chosen.id), zoom = Math.max(OPENING_ZOOM, skillRoadMinZoom(bounds));
      camera = new SkillRoadCamera(bounds, place ? frameRoadBox(skillPlateBox(place.kind, road.small, place.x, place.y), bounds, zoom) : { x: 0, y: 0, zoom });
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
    const area = left().element('skills.road');
    if (!area) return;
    const s = camera.scrollTarget();
    area.scroll.maxX = s.maxX;
    area.scroll.maxY = s.maxY;
    area.scroll.x = s.x;
    area.scroll.y = s.y;
    area.setProps({ zoom: camera.target.zoom }, false);
    left().syncLayout('skills.road', { w: s.pageW, h: s.pageH }, skillRoadPlateBoxes(road, camera.target.zoom));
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
  const roadOf = (id: SkillRoad['id']) => { let road = roads.get(id); if (!road) roads.set(id, road = placeSkillRoad(id, nodes, model.nodes)); return road; };
  const stateOf = (of: string) => readSkillTrack(model, of, planOf(of));
  /** The choice a track opens with: what is started, else something to learn on its first road. */
  const chosenOf = (state: SkillTrackState): SkillView | null => { const known = state.skills.get(memory.chosen.get(state.track) ?? ''); if (known) return known;
    const all = [...state.skills.values()]; const learn = skillsToLearn(state), near = skillRoadIds(state.track, nodes).map(id => learn.find(skill => (roadOf(id).lanes).includes(skill.lane ?? ''))).find(skill => skill !== undefined);
    return learn.find(skill => skill.rank > 0) ?? near ?? all.filter(skill => skill.rank > 0).sort((a, b) => b.level - a.level)[0] ?? all.find(skill => skill.kind !== 'root') ?? all[0] ?? null; };
  const view = (): SkillPageView => {
    const look = skillTrackLook(track), states = new Map(tracks.map(of => [of, stateOf(of)])), state = states.get(track) ?? stateOf(track), lanes = skillLanesOf(track, nodes), ids = skillRoadIds(track, nodes);
    const chosen = chosenOf(state), split = ids.length > 1 || lanes.some(lane => lane.later), wanted = memory.lanes.get(track) ?? chosen?.lane ?? lanes[0]?.id, lane = split ? lanes.find(entry => entry.id === wanted) ?? lanes[0] ?? null : null;
    const id = lane ? skillRoadOfLane(track, lane.id, nodes) : ids[0] ?? null, gear = model.equipmentSkills;
    return { model, nodes, tracks, states, track, look, ground: 'paper', g: UI_GROUNDS.paper, state, plan: planOf(track), lanes, road: id ? roadOf(id) : null, chosen, skillIcons: options.artwork, moments,
      value: skill => { const node = nodes.find(entry => entry.id === skill); return node ? skillValueOf(node, { ranks: gear?.effective ?? state.ranks, nodes }) : null; },
      busy: learner.busy, notice, asking, affordable: model.balanceBronze >= state.respecCost, listed: memory.listed, more, searching, query,
      priority: skill => !options.prioritize || skill.rank === 0 || (skill.node as { readonly gearBoostable?: boolean }).gearBoostable !== true ? null : model.skillPriority?.[0] === skill.id ? 'first' : 'later', spell: spellOf, do: actions };
  };
  const spellOf = (skill: SkillView): SkillSpell | null => { const trains = skill.node.capabilities; if (!options.spellBar || !trains) return null;
    const known = model.spells?.find(entry => entry.row.training.some(({ capability }) => trains.includes(capability))); return known ? { spell: known.spell, name: known.row.name, slot: known.slot } : null; };
  const actions: SkillDo = {
    track: next => { if (next === track || !tracks.includes(next)) return; track = next; memory.track = next; more = false; asking = false; notice = null; reveal = null; searching = false; query = ''; resetScroll(); refresh(); },
    lane: lane => { const state = stateOf(track), here = [...state.skills.values()].filter(skill => skill.lane === lane), best = skillsToLearn(state, lane)[0] ?? here.filter(skill => skill.rank > 0).sort((a, b) => b.level - a.level)[0] ?? here.sort((a, b) => a.level - b.level)[0];
      memory.lanes.set(track, lane); searching = false; query = ''; if (best) pick(best.id); reveal = best ? { id: best.id } : null; refresh(); },
    choose: (id, show = false) => { const node = nodes.find(entry => entry.id === id); if (!node || node.track !== track) return; const lane = stateOf(track).skills.get(id)?.lane; pick(id); if (lane) memory.lanes.set(track, lane); if (show) reveal = { id }; refresh(); },
    open: id => { if (current?.chosen?.id === id && memory.chosen.get(track) === id && stateOf(track).skills.get(id)?.fits) actions.add(id); else actions.choose(id); },
    show: id => { const node = nodes.find(entry => entry.id === id); if (!node) return; actions.track(node.track); searching = false; query = ''; actions.choose(id, true); made.focusTarget()?.requestFocus(); },
    add: id => { if (learner.busy) return; const plan = planOf(track), step = nextSkillStep(model, track, plan, id); if (!step) return; memory.plans.set(track, [...plan, step]); memory.chosen.set(track, id); notice = null; asking = false; refresh(); },
    undo: () => { if (learner.busy) return; memory.plans.set(track, planOf(track).slice(0, -1)); notice = null; refresh(); },
    learn: () => { notice = null; learningTrack = track; learner.start(track, planOf(track), model); settle(); refresh(); },
    askBack: next => { asking = next; refresh(); },
    takeBack: () => { asking = false; notice = null; if (learner.busy) return; memory.plans.delete(track); options.reset(track as SkillTrack); refresh(); },
    bar: id => { const skill = stateOf(track).skills.get(id), known = skill && spellOf(skill); if (!known) return; notice = null;
      if (known.slot >= 0) options.spellBar?.remove(known.spell); else if (options.spellBar?.put(known.spell) === false) notice = 'Your bar is full. Take something off it first.'; refresh(); },
    carry: spell => ({ take: () => options.spellBar?.take(spell), drop: point => options.spellBar?.dropAt(point), cancel: () => options.spellBar?.putDown() }),
    prioritize: id => { options.prioritize?.(id); }, list: () => { memory.listed = !memory.listed; const chosen = chosenOf(stateOf(track)); if (chosen) reveal = { id: chosen.id }; refresh(); }, more: () => { more = true; refresh(); },
    search: open => { if (open === searching) return; searching = open; query = ''; asking = false; const chosen = open ? null : chosenOf(stateOf(track)); if (chosen) reveal = { id: chosen.id, glide: false }; refresh(); (open ? searchField() : host.part('skills.search.open'))?.requestFocus(); },
    find: text => { if (text === query) return; query = text; refresh(); },
    resetRoad: () => { if (activeCamera?.camera.reset(reducedMotion)) syncRoadCamera(); },
  };
  /** Another skill ends the question and what was said about the last one. */
  const pick = (id: string): void => { if (memory.chosen.get(track) !== id) { asking = false; notice = null; } memory.chosen.set(track, id); };
  const searchField = (): UiElement | undefined => { const find = (node: UiElement): UiElement | undefined => node.id === 'skills.find' ? node : node.children.map(find).find(found => found !== undefined); const field = host.part('skills.search'); return field && find(field); };
  const resetScroll = () => { for (const key of ['skills.list', 'skills.info']) { const part = host.part(key); if (part) { part.scroll.x = 0; part.scroll.y = 0; } } };
  const ACTIONS = ['skills.add', 'skills.learn', 'skills.undo', 'skills.reset', 'skills.reset.yes', 'skills.reset.no', 'skills.road.reset'];
  const left = (): SkillStage => host.stages[0];

  const host: UiBookHostElement = uiBookHost({ id: 'game.skills', kind: 'skills', active: 'skills', page, face: options.face, points: options.points, onKey: options.onKey, onNavigate: options.onNavigate, onClose: options.onClose,
    leaves(size) {
      page = size; current = view(); activeCamera = null;
      const parts = skillsPageParts(current, size, { camera: viewSize => roadCameraFor(current!, viewSize), syncCamera: syncRoadCamera, painted: calm => { reducedMotion = calm; }, plateState: key => left().stage('skills.road')?.state(key) }); marks = parts.marks; return parts;
    },
    laid() {
      syncRoadCamera(); if (!reveal) return; const { id, glide = true } = reveal, list = host.part('skills.list'), mark = marks.get(id); reveal = null;
      if (list && mark !== undefined) { list.scroll.y = Math.max(0, Math.round(mark / 2) - 40); list.invalidate(); }
      const place = activeCamera?.road.places.get(id); if (place && activeCamera!.camera.revealPlace(place, activeCamera!.road, { glide, reducedMotion })) syncRoadCamera();
    },
    first: () => made.focusTarget() ?? undefined,
    turn(by) { const at = tracks.indexOf(track); actions.track(tracks[(at + by + tracks.length) % tracks.length]!); made.focusTarget()?.requestFocus(); },
    dismiss() { if (searching) actions.search(false); else if (asking) { actions.askBack(false); host.part('skills.reset')?.requestFocus(); } else return false; return true; },
    key(event) { if (typing()) return false; return !searching && [...current?.road?.places.keys() ?? []].some(id => left().stage('skills.road')?.state(`skill:${id}`)?.current) && walk(event) ? true : null; },
    // An arrow that lands on a skill chooses it, as it does in the tree.
    stepped(key) { const id = /^(?:skill:|skills\.(?:row|now)\.(?!add\.))(.+)$/u.exec(key)?.[1]; if (id) actions.choose(id); },
  });
  const refresh = (): void => { if (disposed) return; const focus = ACTIONS.find(key => host.stateOf(key)?.current); host.show();
    // A button that has nothing left to do hands the focus on.
    if (focus) { const same = host.part(focus); if (!same || same.disabled) [host.part(asking ? 'skills.reset.no' : 'skills.learn'), made.focusTarget()].find(next => next && !next.disabled)?.requestFocus(); } };

  /** From one plate of the road to the next in the direction of an arrow key. */
  function walk(event: UiElementKey): boolean {
    const road = current?.road, step = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[event.key]; if (!road || !step) return false;
    const plates = left().stage('skills.road'), from = [...road.places.values()].find(place => plates?.state(`skill:${place.node.id}`)?.current) ?? (current?.chosen ? road.places.get(current.chosen.id) : undefined); if (!plates || !from) return false;
    let best: UiPoint & { readonly id: string } | null = null, least = Infinity;
    for (const place of road.places.values()) { const dx = place.x - from.x, dy = place.y - from.y, ahead = dx * step[0]! + dy * step[1]!, aside = Math.abs(dx * step[1]! + dy * step[0]!); if (place === from || ahead < 8 || aside > ahead * 3) continue; const far = ahead + aside * 1.6; if (far < least) { least = far; best = { id: place.node.id, x: place.x, y: place.y }; } }
    if (!best) return false; actions.choose(best.id, true); plates.element(`skill:${best.id}`)?.requestFocus(); return true;
  }
  const typing = () => { const field = searchField(); return field !== undefined && fieldFocused(field); };
  const fieldFocused = (field: UiElement) => field.hooks.animated === true;
  const dispose = host.dispose.bind(host);
  const made = Object.assign(host, {
    // Closed while learning: the rank that was asked for is the server's now, the ones after it stay planned.
    dispose() { if (!disposed) { disposed = true; if (learner.busyTrack) memory.plans.set(learner.busyTrack, learner.waiting.slice(1)); learner.dispose(); } dispose(); },
    setPage(next: UiGameBookPage) { host.setBookPage(next); },
    selectTrack(next: SkillTrack) { if (tracks.includes(next)) actions.track(next); else memory.track = next; },
    updateSkills(next: SkillTreeModel) {
      const catalog = next.nodes !== model.nodes || next.progression !== model.progression, nextKey = modelKey(next); if (!catalog && nextKey === key) { model = next; return; }
      const before = stateOf(track); model = next; key = nextKey;
      if (catalog) { nodes = skillNodesOf(model); tracks = skillTracksOf(nodes); roads.clear(); if (!tracks.includes(track)) track = first(); } else nodes = skillNodesOf(model);
      learner.see(model); settle(); for (const [of, plan] of memory.plans) if (learner.busyTrack !== of) memory.plans.set(of, validSkillPlan(model, of, plan));
      const after = stateOf(track); if (before.track === after.track) for (const skill of after.skills.values()) { const old = before.skills.get(skill.id); if (old && skill.rank > old.rank) { moments.begin({ id: skill.id, track, before, after, rank: skill.rank }); break; } }
      refresh();
    },
    focusTarget() { const id = current?.chosen?.id; return (id ? host.part(`skill:${id}`) ?? host.part(`skills.row.${id}`) : null) ?? host.part(`skills.track.${track}`) ?? null; },
  });
  host.show();
  return Object.defineProperty(made, 'selectedTrack', { get: () => track }) as typeof made & Pick<UiSkillsElement, 'selectedTrack'>;
}
