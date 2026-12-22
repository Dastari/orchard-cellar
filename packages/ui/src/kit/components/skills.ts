import { sentenceCase } from '../../wording.js';
import type { SkillTrack } from '@orchard/sim';
import { BOOTSTRAP_PROGRESSION } from '@orchard/sim/progression';
import { SKILL_TRACKS, ownedSkillNodesWithPrerequisites, availableSkillPoints, playableSkillNodes, skillExperienceForLevel, skillLevelForExperience, skillNodeIsImplemented, skillPurchaseRejectionForNodes, skillRespecCostBronze } from '@orchard/sim/skill-trees';
import type { SkillTreeModel, SkillTreeCallbacks } from '../../skill-tree-ui.js';
import type { LoadedAsset } from '../../assets.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import { scrollUiElement } from '../layout/scroll.js';
import { uiFlex, uiScrollArea } from './layout.js';
import { uiButton, type UiButtonOptions } from './button.js';
import { uiTabFace } from './collections.js';
import { paintUiHeadingRule, paintUiRowWash, uiTabWidth } from './parts.js';
import { uiText } from './text.js';
import { drawPixelText, fitPixelText, measurePixelText } from '../../pixel-ui.js';
import { uiSlot } from './inventory.js';
import { uiGlyphButton, uiWindow, uiWindowClose, uiWindowDivider } from './window.js';
import { UI_GAME_BOOK_CHAPTERS, uiLiveBookBar, type UiGameBookChapter } from './character-book.js';
import { uiSkillGraph, type UiSkillGraphElement } from './skill-graph.js';

export interface UiSkillsOptions extends SkillTreeCallbacks {
  readonly onKey?: (key: string, repeat: boolean) => boolean;
  readonly model: SkillTreeModel; readonly track?: SkillTrack; readonly artwork?: Readonly<Record<string, LoadedAsset>>;
  readonly onNavigate?: (chapter: UiGameBookChapter) => void; readonly onClose?: () => void; readonly layout?: UiStyle;
}
export interface UiSkillsElement extends UiElement {
  readonly selectedTrack: SkillTrack;
  selectTrack(track: SkillTrack): void;
  updateSkills(model: SkillTreeModel): void;
  focusSkills(): void;
}

/** A captured action belongs to the selection and command state that began it. */
function skillButton(options: UiButtonOptions, commandKey?: () => string): UiElement {
  const button = uiButton(options); let started: string | undefined;
  return new UiElement({ ...button.hooks, children: [...button.children],
    onPointer(event, element) {
      if (event.type === 'down') started = commandKey?.();
      const stale = event.type === 'up' && commandKey && started !== commandKey();
      const handled = button.hooks.onPointer?.(stale ? { ...event, type: 'cancel' } : event, element) ?? false;
      if (event.type === 'up' || event.type === 'cancel') started = undefined;
      return handled;
    },
    onKey(event, element) {
      if (event.repeat && (event.key === 'Enter' || event.key === ' ')) return true;
      return button.hooks.onKey?.(event, element) ?? false;
    },
  });
}
// The registry owns an immutable node array. Only serialize its contents on a
// registry change, never as part of the frequently refreshed player snapshot.
const modelKey = (player: SkillTreeModel) =>
  JSON.stringify({ ...player, nodes: undefined }, (_key, value) => typeof value === 'bigint' ? value.toString() : value);

/** Planned skills stay out of the window unless the player already spent points on them. */
const playable = (model: SkillTreeModel): SkillTreeModel => ({ ...model,
  nodes: playableSkillNodes(model.nodes, Object.fromEntries(model.ranks.map(entry => [entry.nodeId, entry.rank]))) });

export function uiSkills(options: UiSkillsOptions): UiSkillsElement {
  let authored = options.model, model = playable(authored), track = options.track ?? 'explorer', selected: string | null = null;
  let catalogKey = JSON.stringify(model.nodes), currentModelKey = '';
  let graph: UiSkillGraphElement;
  let listMode = false;
  const list = uiScrollArea({ id: 'skills.list', label: 'Skill list', gap: 4, scrollStyle: 'wood',
    visible: false, grow: 1, basis: uiFixed(0) }).setProps({ touchScroll: true });
  const selectedControl = () => listMode ? list.children.find(row => row.id === `skill-row:${selected}`)
    : graph.children.find(cell => cell.id === `skill:${selected}`);
  const focusView = () => (listMode ? selectedControl() ?? list.children[0] ?? viewButton : graph).requestFocus();
  const progress = () => model.tracks.find(entry => entry.track === track) ?? { track, experience: 0n, spentPoints: 0, bonusPoints: 0, respecCount: 0 };
  const ranks = () => Object.fromEntries(model.ranks.map(entry => [entry.nodeId, entry.rank]));
  const selectedNode = () => model.nodes.find(node => node.track === track && node.id === selected);
  const canLearn = () => selected !== null && skillPurchaseRejectionForNodes(model.nodes, selected, { ...progress(), ranks: ranks() }, model.progression) === null;
  const canReset = () => progress().spentPoints > 0 && model.balanceBronze >= skillRespecCostBronze(progress().respecCount, model.progression);
  const commandKey = () => `${track}:${selected}:${modelKey(model)}`;
  const trackName = (candidate: SkillTrack) => sentenceCase(candidate);
  const level = (candidate: SkillTrack) => skillLevelForExperience(model.tracks.find(entry => entry.track === candidate)?.experience ?? 0n, model.progression);
  const points = () => { const p = progress(); return availableSkillPoints(p.experience, p.spentPoints, p.bonusPoints, model.progression); };
  const capped = () => level(track) >= (model.progression ?? BOOTSTRAP_PROGRESSION).levelCap;
  const xpSpan = () => { const p = progress(), current = level(track), start = skillExperienceForLevel(current, model.progression), end = skillExperienceForLevel(current + 1, model.progression); return { value: p.experience - start, span: end > start ? end - start : 1n }; };
  const heading = new UiElement({ id: 'skills.summary', kind: 'page-heading', label: '', style: { height: uiFixed(30), shrink: 0, alignSelf: 'stretch' },
    paint(element, { context, art }) {
      if (!art) return; const r = element.rect, name = trackName(track), count = points(), caption = `Lv ${level(track)}, ${count} point${count === 1 ? '' : 's'}`;
      const short = r.height < 30;
      if (!short) drawPixelText(context, art.pixel, name, r.x + Math.floor((r.width - measurePixelText(name, 1, art.pixel.headerFont)) / 2), r.y, { font: 'header', color: '#3f2832' });
      drawPixelText(context, art.pixel, caption, r.x + Math.floor((r.width - measurePixelText(caption, 1, art.pixel.font)) / 2), r.y + (short ? 1 : 17), { color: '#743f39' });
      paintUiHeadingRule(context, r.x + 8, r.y + r.height - 3, r.width - 16);
    } });
  const xp = uiLiveBookBar({ id: 'skills.xp', colour: 'gold', label: () => capped() ? 'Max level' : `${xpSpan().value} / ${xpSpan().span} XP`, right: () => '',
    fraction: () => capped() ? 1 : Number(xpSpan().value) / Number(xpSpan().span) });
  const title = uiText('', { role: 'label', wrap: true }), live = uiText('', { wrap: true });
  const rank = uiText('', { wrap: true }), gear = uiText('', { wrap: true }), description = uiText('', { wrap: true });
  const connections = uiText('', { id: 'skills.connections', wrap: true });
  const requirements = uiText('', { wrap: true }), rejection = uiText('', { wrap: true }), resetCost = uiText('', { wrap: true, layout: { grow: 1, basis: uiFixed(48) } });
  // The selected skill: its icon in a slot beside its name and rank pips, then what it does and needs.
  const emblem = uiSlot({ label: 'Selected skill', stack: () => selected && options.artwork?.[selected] ? { itemKind: selected, quantity: 1 } : null,
    artwork: options.artwork });
  emblem.focusable = false;
  const pips = new UiElement({ kind: 'rank-pips', label: '', style: { height: uiFixed(6), width: 'grow' },
    paint(element, { context }) {
      const node = selectedNode(); if (!node || node.root) return; const current = ranks()[node.id] ?? 0;
      for (let index = 0; index < node.maxRank; index++) {
        const x = element.rect.x + index * 6; context.fillStyle = '#3f2832'; context.fillRect(x, element.rect.y, 5, 5);
        context.fillStyle = index < current ? '#feae34' : '#f6ca9f'; context.fillRect(x + 1, element.rect.y + 1, 3, 3);
      }
    } });
  const detail = uiFlex({ id: 'skills.detail', width: 'grow', gap: 4 }, [
    uiFlex({ direction: 'row', gap: 6, align: 'center', alignSelf: 'stretch' }, [emblem, uiFlex({ direction: 'column', gap: 2, grow: 1 }, [title, pips, rank])]),
    live, gear, description, requirements, connections, rejection]);
  const learnButton = skillButton({ id: 'skills.learn', label: 'Learn', icon: 'plus', tone: 'success', layout: { shrink: 0 }, onPress: () => { if (canLearn()) options.purchase(selected!); } }, commandKey);
  const learn = new UiElement({ ...learnButton.hooks,
    onKeyCapture(event) {
      if (event.key !== 'Tab' || !event.shiftKey || !selected) return false;
      selectedControl()?.requestFocus();
      return true;
    },
  });
  const reset = skillButton({ id: 'skills.reset', label: 'Reset', ariaLabel: 'Reset tree', tone: 'danger', layout: { shrink: 0 }, onPress: () => { if (canReset()) options.reset(track); } }, commandKey);
  const priority = skillButton({ id: 'skills.priority', label: 'Prioritize gear', ariaLabel: 'Prioritize equipment skill', tone: 'primary', layout: { width: 'grow', shrink: 0 }, onPress: () => { const node = selectedNode(); if (node?.gearBoostable) options.prioritize?.(node.id); } }, commandKey);
  const cost = uiText('', { wrap: true, layout: { grow: 1, basis: uiFixed(48) } });
  const tabs = new Map<SkillTrack, UiElement>();
  for (const candidate of SKILL_TRACKS) {
    // Folder tabs stand at the foot of a control that keeps its touch height.
    tabs.set(candidate, skillButton({ id: `skills.track.${candidate}`, label: trackName(candidate),
      layout: { width: uiFixed(uiTabWidth({ label: trackName(candidate) }) + 4), minWidth: uiFixed(0), padding: 0, shrink: 0 },
      face: uiTabFace(() => track === candidate), onPress: () => selectTrack(candidate) }));
  }
  const detailScroll = uiScrollArea({ id: 'skills.details', label: 'Skill details and actions',
    gap: 6, scrollStyle: 'wood', padding: { right: 16 } }, [
    heading, xp, detail,
    uiFlex({ direction: 'row', wrap: true, align: 'center', gap: 4, alignSelf: 'stretch' }, [cost, learn]),
    priority, uiWindowDivider(),
    uiFlex({ direction: 'row', wrap: true, align: 'center', gap: 4, alignSelf: 'stretch' }, [resetCost, reset]),
  ]).setProps({ touchScroll: true });
  const detailOrder = [...detailScroll.children];
  const graphHost = uiFlex({ width: 'grow', height: 'grow' });
  const trackLabel = uiText('', { align: 'center', layout: { grow: 1 } });
  const refresh = () => {
    const p = progress(), count = points();
    heading.label = `${trackName(track)} level ${level(track)} · ${count} unspent point${count === 1 ? '' : 's'}`; heading.invalidate();
    xp.label = capped() ? 'Max level' : `${xpSpan().value} / ${xpSpan().span} XP`; xp.invalidate();
    graph.updateRanks(ranks(), selected);
    if (listMode) updateList();
    const node = selectedNode();
    title.setProps({ text: node?.name ?? 'Select a skill' }); emblem.invalidate(); pips.label = node && !node.root ? `Rank ${ranks()[node.id] ?? 0} of ${node.maxRank}` : ''; pips.invalidate();
    cost.setProps({ text: node && !node.root ? `Cost ${node.pointCost} point${node.pointCost === 1 ? '' : 's'}` : '' });
    live.setProps({ text: node ? skillNodeIsImplemented(node) ? '' : 'Planned skill. No effect yet. Reset the tree to get its points back.' : '' });
    rank.setProps({ text: node?.root ? 'Always owned' : node ? `Rank ${ranks()[node.id] ?? 0} of ${node.maxRank}` : '' });
    const equipment = model.equipmentSkills;
    gear.setProps({ text: node?.gearBoostable && equipment ? `${equipment.trained[node.id] ?? 0} trained + ${equipment.bonuses[node.id] ?? 0} gear = ${equipment.effective[node.id] ?? 0} effective (max ${equipment.maximums[node.id] ?? node.maxRank})` : '' });
    description.setProps({ text: node?.description ?? (listMode
      ? 'Select a row to inspect or learn.'
      : 'Gold: available. Green: owned. Drag to pan or open List.') });
    const owned = ownedSkillNodesWithPrerequisites(model.nodes, ranks());
    const name = (id: string) => authored.nodes.find(candidate => candidate.id === id)?.name ?? id;
    const missing = node?.prerequisites?.filter(id => !owned.has(id)) ?? [];
    requirements.setProps({ text: [
      node?.requiresLevel ? `Requires level ${node.requiresLevel}` : '',
      ...(node?.prerequisites ?? []).map(id => `${owned.has(id) ? 'Owned' : 'Requires'}: ${name(id)}`),
    ].filter(Boolean).join('\n') });
    const disconnected = node && !node.root && !node.connects.some(id => owned.has(id));
    connections.setProps({ text: disconnected && !missing.some(id => node.connects.includes(id)) ? `Learn a linked skill: ${node.connects.map(name).join(', ')}` : '' });
    const reason = node && !node.root ? skillPurchaseRejectionForNodes(model.nodes, node.id, { ...p, ranks: ranks() }, model.progression) : null;
    rejection.setProps({ text: reason === 'skill_points_required' ? 'Not enough points'
      : reason === 'skill_not_connected' && !disconnected && !missing.length ? 'Branch locked'
      : reason === 'skill_level_required' ? `Current level: ${level(track)}` : '' });
    for (const text of [live, rank, gear, requirements, connections, rejection]) text.setStyle({ visible: text.label !== '' });
    emblem.setStyle({ visible: Boolean(node) }); priority.setStyle({ visible: Boolean(node?.gearBoostable) });
    priority.setProps({ label: model.skillPriority?.[0] === node?.id && node ? 'Gear: first' : 'Prioritize gear' }).setDisabled(!node?.gearBoostable || !options.prioritize);
    const respec = skillRespecCostBronze(p.respecCount, model.progression);
    resetCost.setProps({ text: `Reset cost ${respec / 10000n}g ${respec % 10000n / 100n}s ${respec % 100n}b` });
    reset.setDisabled(!canReset()); learn.setProps({ label: node?.root ? 'Root owned' : node && (ranks()[node.id] ?? 0) >= node.maxRank ? 'Mastered' : 'Learn' }).setDisabled(!canLearn());
    trackLabel.setProps({ text: trackName(track) });
    for (const [candidate, tab] of tabs) tab.setProps({ selected: candidate === track });
  };
  const inspect = (id: string) => { selected = id; scrollUiElement(detailScroll, 0, 0); refresh(); };
  // Share availability with the graph. Browsing a row only inspects the skill,
  // so a scrolling gesture can never spend a point.
  const updateList = () => {
    const levels = ranks();
    for (const [index, row] of list.children.entries()) {
      const cell = graph.children[index]!;
      const id = cell.id.slice('skill:'.length);
      const state = cell.props['skillState'];
      row.label = cell.label;
      row.setProps({ selected: selected === id,
        status: state === 'available' ? 'Available' : state === 'placeholder' ? 'Planned' :
          state === 'owned' ? 'Owned' : 'Locked', rank: levels[id] ?? 0 });
    }
  };
  const rebuildList = () => {
    for (const row of [...list.children]) row.dispose();
    for (const node of model.nodes.filter(node => node.track === track)) {
      const icon = uiSlot({ label: node.name, stack: { itemKind: node.id, quantity: 1 }, artwork: options.artwork,
        layout: { position: 'absolute', inset: { left: 0, top: 0 } } });
      icon.focusable = false;
      icon.pointerMode = 'passthrough';
      const content = new UiElement({ kind: 'skill-row-label', style: { width: 'grow', height: 'grow' }, children: [icon],
        onArrange(element) { icon.setStyle({ visible: !!options.artwork && element.rect.width >= 134 }); },
        paint(element, { context, art }) {
          if (!art) return;
          const r = element.rect, props = element.parent!.props;
          const inset = options.artwork && r.width >= 134 ? 32 : 2;
          const line = (text: string, y: number, color: string) => drawPixelText(context, art.pixel,
            fitPixelText(text, r.width - inset - 2, 1, art.pixel.font), r.x + inset, r.y + y, { color });
          line(node.name, 5, '#301d29');
          line(node.root ? 'Root owned' : `${props['rank']}/${node.maxRank}  ${props['status']}`, 18, '#583244');
        } });
      list.append(skillButton({ id: `skill-row:${node.id}`, label: '', ariaLabel: node.name,
        layout: { width: 'grow', height: uiFixed(40), shrink: 0 }, children: [content], onPress: () => inspect(node.id),
        face: (element, { context, hovered, focused }) => {
          const r = element.rect; context.fillStyle = '#d9b382'; context.fillRect(r.x, r.y + r.height - .5, r.width, .5);
          paintUiRowWash(context, r, { selected: selected === node.id, hovered, focused });
        } }));
    }
  };
  const rebuildGraph = (preserveView: boolean) => {
    const previousView = preserveView ? graph?.view : undefined;
    graph?.dispose();
    graph = uiSkillGraph({ nodes: model.nodes.filter(node => node.track === track), ranks: ranks(), selected, view: previousView,
      canLearn: id => skillPurchaseRejectionForNodes(model.nodes, id, { ...progress(), ranks: ranks() }, model.progression) === null,
      onTabSelected: () => {
        if (learn.disabled) return false;
        learn.requestFocus();
        return true;
      },
      artwork: options.artwork, onSelect: inspect });
    graphHost.append(graph);
    if (listMode) rebuildList();
    else for (const row of [...list.children]) row.dispose();
  };
  const selectTrack = (next: SkillTrack) => {
    track = next; selected = null; scrollUiElement(detailScroll, 0, 0); scrollUiElement(list, 0, 0);
    rebuildGraph(false); refresh(); focusView();
  };
  const glyph = (id: string, icon: string, label: string, press: () => void) => {
    const button = uiGlyphButton({ id, glyph: icon, label, onPress: press });
    return new UiElement({ ...button.hooks, onKey(event, element) { if (event.repeat && (event.key === 'Enter' || event.key === ' ')) return true; return button.hooks.onKey?.(event, element) ?? false; } });
  };
  const cycle = (delta: number) => selectTrack(SKILL_TRACKS[(SKILL_TRACKS.indexOf(track) + delta + SKILL_TRACKS.length) % SKILL_TRACKS.length]!);
  const compactTracks = uiFlex({ direction: 'row', align: 'center', gap: 2, grow: 1 }, [
    glyph('skills.previous', 'glyph.previous', 'Previous track', () => cycle(-1)), trackLabel,
    glyph('skills.next', 'glyph.next', 'Next track', () => cycle(1)),
  ]);
  const fullTracks = uiFlex({ direction: 'row', gap: 0, grow: 1 }, [...tabs.values()]);
  const chapters = UI_GAME_BOOK_CHAPTERS.filter(chapter => chapter.id !== 'skills').map(chapter =>
    glyph(`book.tab.${chapter.id}`, chapter.icon, chapter.label, () => options.onNavigate?.(chapter.id)));
  const viewButton = skillButton({ id: 'skills.view', label: 'List', layout: { shrink: 0 }, onPress: () => {
    listMode = !listMode;
    if (listMode && !list.children.length) rebuildList();
    tree.setStyle({ visible: !listMode });
    list.setStyle({ visible: listMode });
    viewButton.label = listMode ? 'Tree' : 'List';
    viewButton.setProps({ label: viewButton.label });
    refresh();
  } });
  const navigation = uiFlex({ direction: 'row', gap: 4, height: uiFixed(24), shrink: 0 }, [fullTracks, compactTracks, viewButton, ...chapters]);
  const toolbar = uiFlex({ direction: 'row', gap: 2, align: 'center', justify: 'center', shrink: 0 }, [
    glyph('skills.zoom-out', 'glyph.minus', 'Zoom out', () => graph.zoomBy(-.1)),
    skillButton({ id: 'skills.center', label: 'Center', onPress: () => graph.center() }),
    glyph('skills.zoom-in', 'glyph.plus', 'Zoom in', () => graph.zoomBy(.1)),
  ]);
  const tree = uiFlex({ gap: 4, grow: 1, basis: uiFixed(0) }, [graphHost, toolbar]);
  const panes = uiFlex({ gap: 8, direction: 'row', grow: 1, basis: uiFixed(0) }, [tree, list, detailScroll]);
  const close = options.onClose && uiWindowClose({ id: 'game.skills.close', label: 'Close Skills', onPress: options.onClose });
  const frame = uiWindow({ id: 'game.skills', title: 'Skills', closeControl: close,
    layout: { width: 'grow', height: 'grow', gap: 0 }, children: [navigation, panes] });
  frame.setStyle({ width: 'grow', height: 'grow' });
  let lastSize = '';
  const host = new UiElement({ id: 'game.skills.host', kind: 'skills-screen', children: [frame],
    style: { display: 'stack', width: 'grow', height: 'grow', zLayer: 'modal', ...options.layout }, props: { singlePointer: true },
    onArrange(element) {
      const { width, height } = element.contentRect;
      const size = `${width}x${height}`;
      if (size === lastSize) return;
      lastSize = size;
      const portrait = width < 480 && height >= 360;
      const short = height < 280;
      // Touch-sized action rows on phones. A 320x180 logical viewport is
      // already scaled up by the host, so preserve space for its graph.
      const phone = !short && (portrait || height < 480);
      // Extend the plaque's hit area into the top board, above the tabs.
      close?.setStyle({ width: uiFixed(phone ? 36 : 24), height: uiFixed(phone ? 32 : 24) });
      const buttonHeight = uiFixed(phone ? 36 : 24);
      for (const control of [learn, reset, priority, viewButton, navigation, ...tabs.values()]) {
        control.setStyle({ height: buttonHeight });
      }
      navigation.setStyle({ align: 'center', gap: phone && width < 350 ? 2 : 4 });
      heading.setStyle({ height: uiFixed(short ? 14 : 30) });
      detailScroll.reorderChildren(short ? [...detailOrder.filter(child => child !== xp), xp] : detailOrder);
      const compact = width < 188 + tabs.size * 68;
      // Leave room for "Explorer" between the arrows on the narrowest phones.
      const narrow = compact ? width < 350 : width < 232 + tabs.size * 68;
      const glyphWidth = uiFixed(!phone ? 24 : narrow ? 30 : 36);
      for (const button of [...compactTracks.children, ...chapters]) {
        if (button !== trackLabel) button.setStyle({ width: glyphWidth, height: buttonHeight });
      }
      // Keep all five Magic tiers in view at 568 × 320.
      const zoomHeight = phone && height < 320 ? uiFixed(28) : buttonHeight;
      for (const button of toolbar.children) {
        if (button.id === 'skills.center') button.setStyle({ height: zoomHeight });
        else button.setStyle({ width: buttonHeight, height: zoomHeight });
      }
      fullTracks.setStyle({ visible: !compact });
      compactTracks.setStyle({ visible: compact });
      panes.setStyle({ direction: portrait ? 'column' : 'row' });
      detailScroll.setStyle({ shrink: 0,
        width: portrait ? 'grow' : uiFixed(Math.min(272, Math.max(130, Math.round((width - 56) * .37)))),
        height: portrait ? uiFixed(Math.min(260, Math.round((height - 84) * .46))) : 'grow' });
    },
    onKeyCapture(event) {
      if (options.onKey?.(event.key, event.repeat === true)) return true;
      if (event.key === 'PageDown' || event.key === 'PageUp') {
        const step = Math.max(16, detailScroll.contentRect.height - 12);
        scrollUiElement(detailScroll, 0, detailScroll.scroll.y + (event.key === 'PageDown' ? step : -step));
        return true;
      }
      if (event.key !== 'Escape') return false;
      if (!event.repeat) options.onClose?.();
      return true;
    } });
  const updateSkills = (next: SkillTreeModel) => {
    const nextKey = modelKey(next);
    // Ranks decide which planned skills show, so an unchanged player on the same registry has the same tree.
    if (nextKey === currentModelKey && next.nodes === authored.nodes) return;
    const shown = playable(next), nextCatalog = JSON.stringify(shown.nodes);
    authored = next;
    if (nextKey === currentModelKey && nextCatalog === catalogKey) return;
    currentModelKey = nextKey; model = shown;
    if (nextCatalog !== catalogKey) {
      catalogKey = nextCatalog; if (!selectedNode()) selected = null; rebuildGraph(true);
    }
    refresh();
  };
  rebuildGraph(false); refresh(); currentModelKey = modelKey(model);
  return Object.defineProperty(Object.assign(host, { selectTrack, updateSkills, focusSkills: () => { frame.setStyle({ visible: true }); focusView(); } }), 'selectedTrack', { get: () => track }) as UiSkillsElement;
}
