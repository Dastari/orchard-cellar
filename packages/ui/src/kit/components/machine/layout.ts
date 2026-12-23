import type { UiRect } from '../../../geometry.js';
import { measurePixelText } from '../../../pixel-ui.js';
import { UI_FRAME_SPECS } from '../../skin/frame-styles.js';
import { UI_GROUNDS, UI_STATUS_TONES, type UiGroundInks, type UiStatusState } from '../../skin/grounds.js';
import { paintUiSkin } from '../art.js';
import { paintUiBar, paintUiHeading, paintUiStrip, type UiBarKind, type UiKitIconName } from '../parts.js';
import { UI_MACHINE_LINE as LINE, icon, itemPicture, paintBeltLink, paintFlame, paintLevelLink, paintWell, text, wrap, type UiMachinePaint } from './paint.js';
import { UI_STORE_SEARCH, type UiMachineAction, type UiMachineCard, type UiMachineCardPart, type UiMachineGoods, type UiMachineModel } from './model.js';

/** `full`, `belts` and `small` stand on a desktop; `phone` is one column with 44 pt controls; `wide` is the same phone
 * held sideways: two columns of the same parts. */
export type UiMachineArrangement = 'full' | 'belts' | 'small' | 'phone' | 'wide';
/** The measures of every machine window in logical pixels (half the drawings' art pixels). */
const M = { top: 6, head: 33, strip: 29, gap: 6, goods: 114, after: 3, cards: 50, foot: 5, row: 16, thumb: 22, bottom: 3, slot: 28, slotRow: 31 } as const;
export const UI_MACHINE_WIDTHS = { full: 302, belts: 390, small: 196, phone: 195, wide: 396 } as const;
export interface UiMachineControl { readonly rect: UiRect; readonly action: UiMachineAction }
export interface UiMachineLayout {
  readonly width: number; readonly height: number;
  readonly slots: readonly { readonly key: string; readonly rect: UiRect }[];
  readonly controls: readonly UiMachineControl[];
  /** Paints everything that is not a slot or a button. The model may be newer than the one that was laid out, as long
   * as `uiMachineShape` is the same: bars and times move without a new layout. */
  readonly paint: (paint: UiMachinePaint, model: UiMachineModel) => void;
}
/** What the places of the parts depend on. Bars, counts and times are left out: they only repaint. */
export function uiMachineShape(m: UiMachineModel): string {
  const action = (a?: UiMachineAction) => a ? `${a.id}|${a.label}|${a.icon ?? ''}|${a.tone ?? ''}|${a.disabled ? 1 : 0}|${a.round ? 1 : 0}` : '';
  const goods = (g: UiMachineGoods) => `${g.slot ?? ''}|${g.name}|${g.words ? 1 : 0}|${g.fill === undefined ? 0 : 1}|${g.note ? 1 : 0}|${g.link ?? ''}`;
  return [m.id, m.title, m.frame, m.size ?? '', m.made ? `${m.made.name}|${m.made.itemKind ?? ''}|${action(m.made.action)}|${action(m.made.search)}` : '', m.searching ? 1 : 0, m.status.title, m.status.text ?? '', m.status.progress === undefined ? 0 : 1,
    (m.status.time ?? '').length, m.status.short?.title ?? '', m.status.short?.text ?? '', action(m.status.action), ...m.inputs.map(goods), '>', ...m.outputs.map(goods), ...(m.grid ?? []), m.need ? 1 : 0, ...(m.bag ?? []).map(b => b.itemKind), m.inputNote ?? '', action(m.collect),
    (m.goesTo ?? []).length, m.freeIn ? 1 : 0, m.freeOut ? 1 : 0, m.caption ? 1 : 0, m.note ? 1 : 0, ...m.cards.map(c => `${c.title}|${c.weight ?? 1}|${c.parts.map(part => part.kind + ('slot' in part ? part.slot ?? '' : '')).join()}`),
    ...(m.tools ?? []).map(action), '/', ...m.controls.left.map(action), '/', ...m.controls.right.map(action), '/', ...(m.controls.touch ?? []).map(action)].join('\n');
}
export function uiMachineButtonWidth(action: UiMachineAction, height: number): number {
  return action.round ? height : Math.max(18, measurePixelText(action.label, 1, 'bold') + (action.icon ? 13 : 0) + 14);
}

const STATUS_BARS: Readonly<Record<UiStatusState, UiBarKind>> = { working: 'work', ready: 'ready', off: 'off', paused: 'paused', needs: 'needs', full: 'full', trouble: 'trouble', locked: 'off', waiting: 'waiting', refused: 'trouble' };
/** Cards on a light ground are slips of paper, so what stands on them uses the inks of paper. */
const onCard = (p: UiMachinePaint): UiMachinePaint => p.ground.dark ? p : { ...p, ground: UI_GROUNDS.paper, groundName: 'paper' };

type Op = (p: UiMachinePaint, m: UiMachineModel) => void;
export interface UiMachineRoom { readonly width?: number; readonly height?: number;
  /** Whether a round button opens the backpack, for a screen without room for it beside the machine. */ readonly bag?: boolean }
export const UI_MACHINE_BAG: UiMachineAction = { id: 'bag', label: 'Backpack', icon: 'bag', round: true };
/** Between two thumbs there is room for the backpack, the round buttons and two actions: the first one, and what helps most at the end. */
export function uiMachineTouchControls(m: UiMachineModel, bag = true): UiMachineModel['controls'] {
  const small = m.controls.left.filter(a => a.round), left = [...(bag ? [UI_MACHINE_BAG] : []), ...small];
  if (m.controls.touch) return { left, right: m.controls.touch };
  const words = m.controls.left.filter(a => !a.round), first = words[0], last = m.collect ?? m.controls.right.at(-1) ?? words[1];
  return { left, right: [first, last].filter((a, k, all): a is UiMachineAction => !!a && all.findIndex(b => b?.id === a.id) === k) };
}
/** The drawn window, or, on a screen too low for it, the same without what helps least: first the last cards of numbers,
 * then, sideways, the head line that repeats what is being made. Nothing with an item slot ever goes. */
export function layoutUiMachine(model: UiMachineModel, arrangement: UiMachineArrangement, room: UiMachineRoom = {}): UiMachineLayout {
  let m = model, layout = arrangeMachine(m, arrangement, room);
  while (layout.height > (room.height ?? Infinity)) {
    const last = m.cards.at(-1);
    if (last && (m.cards.length > 1 || arrangement === 'wide' && m.note !== undefined) && !last.parts.some(part => 'slot' in part && part.slot)) m = { ...m, cards: m.cards.slice(0, -1) };
    else if (arrangement === 'wide' && m.made && !m.made.action && !m.made.search) { const rest = { ...m }; delete (rest as { made?: unknown }).made; m = rest; } else break;
    layout = arrangeMachine(m, arrangement, room);
  }
  return layout;
}
const waterInk = (ground: UiGroundInks) => (ground.dark ? '#6cc8ff' : '#1a62a8');
/** Water is blue wherever it stands for itself; the other symbols wear the colour of the frame. */
const thingInk = (name: UiKitIconName, ground: UiGroundInks) => (name === 'drop' ? waterInk(ground) : ground.accent);
function arrangeMachine(m: UiMachineModel, arrangement: UiMachineArrangement, room: UiMachineRoom): UiMachineLayout {
  const touch = arrangement === 'phone' || arrangement === 'wide', spec = UI_FRAME_SPECS[m.frame], pad = arrangement === 'full' || arrangement === 'belts' ? 2 : m.frame === 'workshop' ? 1 : 0;
  const width = Math.max(160, Math.min(UI_MACHINE_WIDTHS[arrangement], room.width ?? Infinity)), high = touch ? M.thumb : M.row;
  const x = spec.inset.left + pad, w = width - spec.inset.left - spec.inset.right - pad * 2, top = spec.head + spec.inset.top + M.top;
  const below = touch && m.grid && !m.outputs.length ? [] : m.tools ?? [];
  const buttons = touch ? uiMachineTouchControls(m, room.bag !== false) : room.bag ? { left: [UI_MACHINE_BAG, ...below, ...m.controls.left], right: m.controls.right } : { ...m.controls, left: [...below, ...m.controls.left] };
  const ops: Op[] = [], slots: { key: string; rect: UiRect }[] = [], controls: UiMachineControl[] = [];
  const add = (op: Op) => { ops.push(op); };
  const scrolls = m.grid?.length === 1, gridWide = scrolls ? 104 : 84;
  /** Nine places in three rows, or the scrolling list that stands for more. */
  const places = (left: number, y: number) => { if (scrolls) slots.push({ key: m.grid![0]!, rect: { x: left, y, width: gridWide, height: 97 } }); else m.grid?.forEach((key, k) => slot(key, left + k % 3 * 28, y + Math.floor(k / 3) * 30)); };
  const slot = (key: string | undefined, left: number, y: number) => { if (key) slots.push({ key, rect: { x: left, y, width: M.slot, height: M.slotRow } }); };
  const control = (action: UiMachineAction, left: number, y: number, wide?: number, tall: number = high) => { const size = wide ?? uiMachineButtonWidth(action, tall); controls.push({ action, rect: { x: left, y, width: size, height: tall } }); return size; };

  /** What is no item, such as water or turning power, shows its symbol on a card where an item would have its slot. */
  const thing = (pick: (model: UiMachineModel) => UiKitIconName | undefined, left: number, y: number) => add((p, model) => {
    const name = pick(model); card(p, left, y, M.slot, M.slot); if (name) icon(p, name, left + 9, y + 9, thingInk(name, onCard(p).ground));
  });
  const header = (left: number, y: number, wide: number) => {
    const made = m.made!, action = made.action && (touch ? { ...made.action, round: true } : made.action); let right = 0;
    if (made.icon && !made.itemKind) thing(model => model.made?.icon, left, y); else slot('made', left, y);
    if (action) { const size = uiMachineButtonWidth(action, high); right = size + 5; control(action, left + wide - size, y + (touch ? 3 : 6), size); }
    if (made.search) { const size = uiMachineButtonWidth(made.search, high); right += size + 4; control(made.search, left + wide - right + (action ? 5 : 4), y + (touch ? 3 : 6), size); }
    add((p, model) => { text(p, left + 32, y + 6, model.made!.name, { font: 'title', width: wide - 32 - right }); text(p, left + 32, y + 18, touch ? model.made!.shortRate ?? model.made!.rate : model.made!.rate, { ink: p.ground.muted, width: wide - 32 - right }); });
    return M.head;
  };
  const stripLines = (model: UiMachineModel, wide: number) => {
    const { action, time } = model.status, side = action ? uiMachineButtonWidth(action, high) + 6 : time ? measurePixelText(time, 1, 'title') + 7 : 0, room = wide - 28 - side;
    const brief = touch || arrangement === 'small' ? model.status.short : undefined, line = brief?.text ?? model.status.text;
    return { title: wrap(brief?.title ?? model.status.title, room, true, 2), words: line ? wrap(line, room, false, 3) : [] };
  };
  const strip = (left: number, y: number, wide: number, least: number) => {
    const { title, words } = stripLines(m, wide), bar = m.status.progress === undefined ? 0 : 6, count = title.length + words.length;
    const tall = Math.max(least, 22 + bar, count * LINE + 5 + bar, m.status.action ? high + 6 + bar : 0), body = tall - bar;
    if (m.status.action) { const size = uiMachineButtonWidth(m.status.action, high); control(m.status.action, left + wide - 5 - size, y + Math.round((body - high) / 2), size); }
    add((p, model) => {
      const s = model.status, tone = UI_STATUS_TONES[s.state], dark = p.ground.dark, ink = dark ? tone.bright : tone.deep, lines = stripLines(model, wide);
      paintUiStrip(p.context, p.art, { x: left, y, width: wide, height: tall }, s.state, dark, s.icon);
      let v = y + Math.round((body - (count * LINE - 2)) / 2); for (const line of lines.title) { text(p, left + 22, v, line, { font: 'bold', ink }); v += LINE; } for (const line of lines.words) { text(p, left + 22, v, line); v += LINE; }
      if (s.time && !s.action) text(p, left + wide - 5, y + Math.round((body - 8) / 2), s.time, { font: 'title', ink, align: 'right' });
      if (s.progress !== undefined) paintUiBar(p.context, p.art, { x: left + 22, y: y + tall - 7, width: wide - 27, height: 4 }, s.progress, STATUS_BARS[s.state]);
    });
    return tall;
  };
  /** Name in one or two lines and a count, centred on its slot. */
  const words = (pick: (model: UiMachineModel) => UiMachineGoods, left: number, y: number, wide: number) => add((p, model) => {
    const g = pick(model), names = wrap(g.name, wide, true, 2); let v = y + Math.round((26 - (names.length + (g.words ? 1 : 0)) * LINE) / 2) + 1;
    for (const line of names) { text(p, left, v, line, { font: 'bold' }); v += LINE; } if (g.words) text(p, left, v, g.words, { ink: p.ground[g.tone ?? 'muted'], width: wide });
  });
  const seal = (pick: (model: UiMachineModel) => UiMachineGoods | undefined, left: number, y: number) => over.push((p, model) => { if (pick(model)?.sealed) paintUiSkin(p.context, p.art.skin.kit, 'seal', { x: left - 3, y: y - 3, width: 11, height: 11 }); });
  const over: Op[] = [];
  const need = (pick: (model: UiMachineModel) => { readonly itemKind: string; readonly name?: string; readonly have: number; readonly need: number }, left: number, y: number, wide: number, carded = false) => add((frame, model) => {
    const p = carded ? onCard(frame) : frame, n = pick(model), ok = n.have >= n.need, ink = ok ? p.ground.good : p.ground.warn, end = left + wide;
    itemPicture(p, n.itemKind, left, y); icon(p, ok ? 'check' : 'warn', end - 9, y + 3, ink);
    const used = text(p, end - 12, y + 5, `${n.have} / ${n.need}`, { font: 'bold', ink, align: 'right' }); if (n.name) text(p, left + 20, y + 5, n.name, { width: end - 12 - used - 4 - left - 20 });
  });
  const heading = (left: number, y: number, wide: number, title: string) => add(p => paintUiHeading(p.context, p.art, p.ground, left, y, wide, title));
  /** What stands over a grid of places: its name, or the search field while it is open. */
  const gridHeading = (left: number, y: number, wide: number) => { if (m.searching) slots.push({ key: UI_STORE_SEARCH, rect: { x: left, y: y - 5, width: wide, height: 16 } }); else heading(left, y, wide, m.inputTitle ?? 'Input'); };
  const inputTitle = m.inputTitle ?? 'Input', outputTitle = m.outputTitle ?? 'Output';

  /** Input, machine, output side by side. */
  const flowFull = (left: number, y: number, wide: number) => {
    const outs = m.outputs.length > 0, inWide = m.grid ? gridWide : 70, outWide = outs ? 70 : 0, gap = m.grid ? 15 : 18, wellX = left + inWide + gap, wellW = wide - inWide - outWide - gap * (outs ? 2 : 1), outX = left + wide - outWide, item = 13;
    add((p, model) => { paintWell(p, { x: wellX, y: y + 1, width: wellW, height: 102 }, model.hero); if (model.caption) text(p, wellX + wellW / 2, y + 106, model.caption, { ink: p.ground.muted, align: 'center' }); });
    if (m.grid) gridHeading(left, y, inWide); else heading(left, y, inWide, inputTitle); if (outs) heading(outX, y, outWide, outputTitle);
    let v = y + item;
    if (m.grid) { places(left, v); add((p, model) => paintLevelLink(p, 'arrow', model.inputs[0]?.linkState ?? 'empty', left + inWide, wellX, y + 56)); }
    else {
      m.inputs.forEach((goods, at) => { const row = v; words(model => model.inputs[at] ?? goods, left, row, 40); slot(goods.slot, left + inWide - M.slot, row); seal(model => model.inputs[at], left + inWide - M.slot, row);
        add((p, model) => { const g = model.inputs[at] ?? goods; paintLevelLink(p, g.link ?? 'arrow', g.linkState ?? 'empty', left + inWide, wellX, row + 13); }); v += 32; });
      if (m.inputNote) { const note = v; add((p, model) => wrap(model.inputNote ?? '', inWide, false, 3).forEach((line, k) => text(p, left, note + 2 + k * LINE, line, { ink: p.ground.warn }))); }
      else {
        if (m.need && m.inputs.length < 2) { const row = v; add((p, model) => text(p, left, row + 1, model.need!.label, { ink: p.ground.muted, width: inWide })); need(model => ({ itemKind: model.need!.itemKind, have: model.need!.have, need: model.need!.need }), left - 1, row + 7, inWide + 1); v += 24; }
        if (m.bag?.length && v + 40 <= y + M.goods) { const row = v; add(p => text(p, left, row + 1, 'In your bag', { ink: p.ground.muted })); m.bag.slice(0, 2).forEach((_, k) => slot(`bag:${k}`, left + k * 30, row + 9)); }
      }
    }
    v = y + item + (m.grid ? 30 : 0);
    m.outputs.forEach((goods, at) => { const row = v; slot(goods.slot, outX, row); seal(model => model.outputs[at], outX, row); words(model => model.outputs[at] ?? goods, outX + 30, row, 40);
      add((p, model) => { const g = model.outputs[at] ?? goods; paintLevelLink(p, g.link ?? 'arrow', g.linkState ?? 'empty', wellX + wellW, outX, row + 13); }); v += 32; });
    if (m.outputs.length === 1 && !m.grid && m.outputs[0]!.fill !== undefined) { const row = v; add((p, model) => { const g = model.outputs[0]!; paintUiBar(p.context, p.art, { x: outX, y: row + 1, width: outWide, height: 5 }, g.fill ?? 0, g.fillBar ?? 'work'); if (g.note) text(p, outX, row + 10, g.note, { ink: p.ground[g.noteTone ?? 'muted'], width: outWide }); }); v += 20; }
    if (m.collect) control(m.collect, outX, v + 2, outWide);
    return M.goods;
  };
  /** The same between two thumbs: a slot on each side of the machine and its words under it. */
  const flowSmall = (left: number, y: number, wide: number, wellH: number) => {
    const gap = 13, col = 29, wellX = left + col + gap, wellW = wide - 2 * (col + gap), right = left + wide, goods = m.inputs.slice(0, 2), outs = m.outputs.slice(0, 2);
    add((p, model) => { paintWell(p, { x: wellX, y, width: wellW, height: wellH }, model.hero); text(p, left, y + 1, inputTitle, { font: 'bold', ink: p.ground.accent }); text(p, right, y + 1, outputTitle, { font: 'bold', ink: p.ground.accent, align: 'right' }); });
    // Two things under each other just fit beside a low picture, with their names.
    const step = wellH < 95 ? 41 : 44, side = (list: readonly UiMachineGoods[], of: 'inputs' | 'outputs') => list.forEach((g, at) => {
      const out = of === 'outputs', slotX = out ? right - M.slot : left, row = y + 11 + at * step; if (g.icon && !g.itemKind && !g.slot) thing(model => model[of][at]?.icon, slotX, row); else slot(g.slot ?? `${of}:${at}`, slotX, row); seal(model => model[of][at], slotX, row);
      add((p, model) => {
        const live = model[of][at] ?? g, edge = out ? right : left, align = out ? 'right' as const : 'left' as const;
        paintLevelLink(p, 'arrow', live.linkState ?? 'empty', out ? wellX + wellW : left + M.slot, out ? right - M.slot : wellX, row + 13);
        // One of several has a single line under it: "3 Copper" while that much is needed.
        const lacks = list.length > 1 && live.tone === 'warn' && live.need !== undefined, short = live.short ?? live.name;
        const names = wrap(lacks ? `${live.need} ${short}` : list.length > 1 ? short : live.name, 41, true, list.length > 1 ? 1 : 2); let v = row + 33; for (const line of names) { text(p, edge, v, line, { font: 'bold', align, ...(lacks ? { ink: p.ground.warn } : {}) }); v += LINE; }
        if (live.words && !lacks && (list.length < 2 || live.tone === 'warn')) for (const line of list.length > 1 ? ['full'] : wrap(live.words, 41, false, 2)) { text(p, edge, v, line, { ink: p.ground[live.tone ?? 'muted'], align }); v += LINE; }
        if (!out && list.length < 2 && model.bag?.[0]) { text(p, edge, v + 3, `${model.bag[0].count} in`, { ink: p.ground.muted }); text(p, edge, v + 3 + LINE, 'your bag', { ink: p.ground.muted }); }
      });
    });
    if (m.grid) places(left - 2, y + 11);
    else side(goods, 'inputs'); side(outs, 'outputs'); return wellH + 5;
  };
  /** A workbench on a phone: its nine places beside what comes out. */
  const flowBench = (left: number, y: number, wide: number) => {
    gridHeading(left, y, gridWide); places(left, y + 13);
    // A barrel has no place for what comes out: its crops cure where they lie, so the room is for the barrel itself.
    if (!m.outputs.length) {
      const tools = m.tools ?? [], from = left + gridWide + 6, room = wide - gridWide - 6; tools.forEach((action, k) => control(action, from + k * (high + 5), y + 102 - high));
      add((p, model) => { paintWell(p, { x: from, y: y + 2, width: room, height: tools.length ? 96 - high : 100 }, model.hero); }); return scrolls ? 112 : 106; }
    const outX = left + wide - 60; heading(outX, y, 60, outputTitle); slot(m.outputs[0]?.slot, outX, y + 13); words(model => model.outputs[0]!, outX, y + 45, 60);
    add((p, model) => paintLevelLink(p, 'arrow', model.outputs[0]?.linkState ?? 'empty', left + 84, outX, y + 26)); if (m.collect) control(m.collect, outX, y + 78, 60, touch ? M.thumb : M.row); return 106;
  };
  /** Cards for goods that come and go by belt, pipe or shaft. */
  const flowBelts = (left: number, y: number, wide: number) => {
    const inWide = Math.max(78, Math.min(110, Math.round(wide * .3))), gap = 21, wellX = left + inWide + gap, wellW = wide - inWide * 2 - gap * 2, outX = left + wide - inWide;
    const inH = 13 + m.inputs.length * 30 + (m.freeIn ? 12 : 0), outH = 13 + m.outputs.length * 37 + (m.goesTo?.length ?? 0) * 18 + (m.freeOut ? 12 : 0), tall = Math.max(M.goods, inH, outH), wellH = tall - 12, foot = y + 1 + wellH - 23;
    add((p, model) => { paintWell(p, { x: wellX, y: y + 1, width: wellW, height: wellH }, model.hero); if (model.caption) text(p, wellX + wellW / 2, y + wellH + 4, model.caption, { ink: p.ground.muted, align: 'center' }); });
    heading(left, y, inWide, inputTitle); heading(outX, y, inWide, outputTitle);
    m.inputs.forEach((goods, at) => { const row = y + 13 + at * 30; add((p, model) => {
      const g = model.inputs[at] ?? goods, end = left + inWide - 4; card(p, left, row, inWide, 27, g.rim); if (g.itemKind) itemPicture(p, g.itemKind, left + 4, row + 5, 16, g.off ? { dim: .4 } : {}); else if (g.icon) icon(p, g.icon, left + 7, row + 8, thingInk(g.icon, p.ground));
      let from = end; if (g.need !== undefined) { const ok = (g.have ?? 0) >= g.need, ink = ok ? p.ground.good : p.ground.warn; icon(p, ok ? 'check' : 'warn', end - 9, row + 4, ink); from -= 12; from -= text(p, from, row + 6, `${g.have ?? 0} / ${g.need}`, { font: 'bold', ink, align: 'right' }) + 3; }
      text(p, left + 24, row + 6, g.name, { font: 'bold', width: from - left - 24 }); if (g.words) text(p, left + 24, row + 16, g.words, { ink: p.ground[g.tone ?? 'muted'], width: end - left - 24 });
      const middle = row + 13, last = at === m.inputs.length - 1; paintBeltLink(p, g.link ?? 'belt', g.linkState ?? 'run', left + inWide, middle, wellX, last && g.link !== 'pipe' ? foot : middle); }); });
    if (m.freeIn) add((p, model) => text(p, left + 2, y + 13 + m.inputs.length * 30 + 2, model.freeIn ?? '', { ink: p.ground.muted, width: inWide }));
    let v = y + 13;
    m.outputs.forEach((goods, at) => { const row = v; add((p, model) => {
      const g = model.outputs[at] ?? goods; card(p, outX, row, inWide, 34, g.rim); if (g.itemKind) itemPicture(p, g.itemKind, outX + 4, row + 3, 16, g.off ? { dim: .4 } : {}); else if (g.icon) icon(p, g.icon, outX + 7, row + 6, thingInk(g.icon, p.ground));
      text(p, outX + 24, row + 5, g.name, { font: 'bold', width: inWide - 28 }); if (g.words) text(p, outX + 24, row + 14, g.words, { ink: p.ground[g.tone ?? 'muted'], width: inWide - 28 }); paintUiBar(p.context, p.art, { x: outX + 4, y: row + 25, width: inWide - 8, height: 5 }, g.fill ?? 0, g.fillBar ?? 'work');
      paintBeltLink(p, g.link ?? 'belt', g.linkState ?? 'run', wellX + wellW, at ? row + 17 : foot, outX, row + 17); }); v += 37; });
    (m.goesTo ?? []).forEach((_, at) => { const row = v; add((p, model) => { const g = model.goesTo?.[at]; if (!g) return; card(p, outX, row, inWide, 15, g.warn ? 'needs' : undefined); const ink = g.warn ? p.ground.warn : p.ground.accent; icon(p, g.warn ? 'warn' : 'right', outX + 4, row + 2, ink); text(p, outX + 17, row + 4, g.words, { width: inWide - 21, ...(g.warn ? { ink } : {}) }); }); v += 18; });
    if (m.freeOut) { const row = v; add((p, model) => text(p, outX + 2, row + 2, model.freeOut ?? '', { ink: p.ground.muted, width: inWide })); }
    return tall;
  };

  const part = (pick: (model: UiMachineModel) => UiMachineCardPart | undefined, seen: UiMachineCardPart, left: number, y: number, wide: number, tall: number) => {
    if (seen.kind === 'fuel') slot(seen.slot, left, y - 1);
    if (seen.kind === 'need') { need(model => { const live = pick(model); return live?.kind === 'need' ? live : seen; }, left, y - 2, wide, true); return 15; }
    add((frame, model) => {
      const p = onCard(frame), live = pick(model); if (!live || live.kind !== seen.kind) return; const g = p.ground;
      if (live.kind === 'fuel') {
        const from = left + 48, room = left + wide - from, cold = live.state === 'out' || live.state === 'new';
        paintFlame(p, left + 28, y + 2, cold ? null : live.state === 'rest' ? .05 : live.left);
        text(p, from, y + 2, measurePixelText(live.head, 1, 'bold') > room ? live.head.replace(/ \S+$/u, '') : live.head, { font: 'bold', width: room, ink: live.state === 'out' ? g.bad : g.text }); paintUiBar(p.context, p.art, { x: from, y: y + 11, width: room, height: 5 }, cold ? 0 : live.left, live.state === 'out' ? 'short' : 'fuel');
        const ink = live.enough ? g.muted : g.warn, used = text(p, from, y + 20, live.line, { ink, width: room - 12 }); icon(p, live.enough ? 'check' : 'warn', from + used + 2, y + 18, live.enough ? g.good : g.warn);
      } else if (live.kind === 'supply') {
        const ink = live.short ? g.bad : live.bar === 'water' ? waterInk(g) : g.accent; icon(p, live.icon, left, y + 2, ink); let end = left + wide; if (live.short) { icon(p, 'warn', end - 9, y - 1, g.bad); end -= 12; }
        const used = text(p, end, y + 1, live.value, { font: 'bold', align: 'right', ink: live.short ? g.bad : g.text }); text(p, left + 14, y + 1, live.name, { width: end - used - 4 - left - 14 });
        paintUiBar(p.context, p.art, { x: left + 14, y: y + 10, width: wide - 14, height: 5 }, live.share, live.short ? 'short' : live.bar, live.mark === undefined ? {} : { mark: live.mark }); if (live.note) text(p, left + 14, y + 20, live.note, { ink: live.short ? g.warn : g.muted, width: wide - 14 });
      } else if (live.kind === 'pair') { const used = text(p, left + wide, y, live.value, { font: 'bold', align: 'right', ink: g[live.tone ?? 'text'] }); text(p, left, y, live.name, { ink: g.muted, width: wide - used - 4 }); }
      else if (live.kind === 'chart') paintChart(p, left, y, wide, tall, live.values, live.max ?? Math.max(1, ...live.values), live.bar ?? 'work');
    });
    return seen.kind === 'pair' ? LINE : seen.kind === 'chart' ? tall : 31;
  };
  const cardBox = (at: number, left: number, y: number, wide: number, tall: number) => {
    const seen = m.cards[at]!, live = (model: UiMachineModel): UiMachineCard => model.cards[at] ?? seen;
    add((p, model) => { const c = live(model); card(p, left, y, wide, tall, c.rim); paintUiHeading(p.context, p.art, onCard(p).ground, left + 5, y + 2, wide - 10, touch ? c.short ?? c.title : c.title, c.icon ? { icon: c.icon } : {}); });
    const inner = { x: left + 5, y: y + 15, width: wide - 10 }, bottom = y + tall - 4, across = seen.parts.length > 1 && seen.parts.every(q => q.kind === 'fuel' || q.kind === 'supply');
    if (across && wide > 200) { const first = Math.round((inner.width - 12) * .55); let from = inner.x; seen.parts.forEach((q, k) => { const span = k ? inner.width - first - 12 : first; part(model => live(model).parts[k], q, from, inner.y, span, 0); if (!k) { const line = from + span + 5; add(p => { p.context.fillStyle = onCard(p).ground.line; p.context.fillRect(line, inner.y, .5, 28); }); } from += span + 12; }); return; }
    let v = inner.y; seen.parts.forEach((q, k) => { v += part(model => live(model).parts[k], q, inner.x, v, inner.width, q.kind === 'chart' ? Math.max(6, bottom - v) : 0); });
  };
  const cardHeight = (c: UiMachineCard, wide: number) => {
    const tall = c.parts.reduce((sum, q) => sum + (q.kind === 'pair' ? LINE : q.kind === 'chart' ? 13 : q.kind === 'need' ? 15 : 32), 19), across = c.parts.length > 1 && c.parts.every(q => q.kind === 'fuel' || q.kind === 'supply');
    return Math.max(M.cards, across && wide > 200 ? 0 : tall);
  };
  const cardRow = (left: number, y: number, wide: number, tall: number) => {
    const sum = m.cards.reduce((all, c) => all + (c.weight ?? 1), 0), space = wide - (m.cards.length - 1) * 4; let from = left;
    m.cards.forEach((c, k) => { const size = k === m.cards.length - 1 ? left + wide - from : Math.round(space * (c.weight ?? 1) / sum); cardBox(k, from, y, size, tall); from += size + 4; });
  };
  const buttonRow = (left: number, y: number, wide: number) => {
    // Larger letters may not fit side by side: first the symbols go, then the longest words are cut short.
    const between = (n: number, gap: number) => Math.max(0, n - 1) * gap, spare = wide - between(buttons.left.length, 4) - between(buttons.right.length, 5) - (buttons.left.length && buttons.right.length ? 4 : 0);
    let sides = [...buttons.left, ...buttons.right], sizes = sides.map(a => uiMachineButtonWidth(a, high)); const total = () => sizes.reduce((sum, size) => sum + size, 0);
    if (total() > spare) { sides = sides.map(a => { if (a.round || !a.icon) return a; const word = { ...a }; delete (word as { icon?: unknown }).icon; return word; }); sizes = sides.map(a => uiMachineButtonWidth(a, high)); }
    while (total() > spare && Math.max(...sizes) > high) { const most = sizes.indexOf(Math.max(...sizes)); sizes[most]! -= 1; }
    let from = left; buttons.left.forEach((_, k) => { from += control(sides[k]!, from, y, sizes[k]) + 4; });
    let end = left + wide; for (let k = sides.length - 1; k >= buttons.left.length; k--) { end -= sizes[k]!; control(sides[k]!, end, y, sizes[k]); end -= 5; }
  };
  const anyControls = buttons.left.length + buttons.right.length > 0;
  let y = top, height: number;
  if (arrangement === 'wide') {
    // Sideways: what it makes, how it stands and its fire on the left; the goods and the numbers on the right.
    const col = Math.floor((w - 6) / 2), right = x + col + 6; let l = top, r = top;
    if (m.made) l += header(x, l, col); l += strip(x, l, col, M.strip) + 4;
    const noted = m.note === undefined ? [] : wrap(m.note, col, false, 2), said = noted.length ? noted.length * LINE + 3 : 0;
    const used = l + (m.cards.length ? cardHeight(m.cards[0]!, col) + 4 : 0) + said + high;
    if (m.cards[0]) cardBox(0, x, l, col, cardHeight(m.cards[0], col));
    const rest = m.cards.slice(1).map(c => cardHeight(c, col)), flowH = m.grid ? scrolls ? 112 : 106 : Math.max(88, used - top - rest.reduce((a, b) => a + b + 4, 0) - 5);
    r += m.grid ? flowBench(right, r, col) : flowSmall(right, r, col, flowH); rest.forEach((tall, k) => { cardBox(k + 1, right, r, col, tall); r += tall + 4; });
    height = Math.max(used, r - 4) + M.bottom + spec.inset.bottom; const row = height - spec.inset.bottom - M.bottom - high; if (anyControls) buttonRow(x, row, col);
    if (said) add((p, model) => wrap(model.note ?? '', col, false, 2).forEach((line, k) => text(p, x + col / 2, row - said + 1 + k * LINE, line, { ink: p.ground.muted, align: 'center' })));
  } else {
    if (m.made) y += header(x, y, w);
    y += strip(x, y, w, arrangement === 'full' || arrangement === 'belts' ? M.strip : arrangement === 'phone' ? 33 : 30) + M.gap;
    const stacked = arrangement === 'phone' || arrangement === 'small', cards = stacked ? m.cards.map(c => cardHeight(c, w)) : m.cards.length ? [Math.max(...m.cards.map(c => cardHeight(c, w / m.cards.length)))] : [];
    const noted = stacked && m.note !== undefined, below = (noted ? 12 : 0) + cards.reduce((sum, tall) => sum + tall + 4, 0) + (anyControls ? M.foot + high : 0) + M.bottom + spec.inset.bottom + M.after;
    if (arrangement === 'belts') y += flowBelts(x, y, w); else if (!stacked) y += flowFull(x, y, w); else if (m.grid) y += flowBench(x, y, w);
    // A short phone gets a lower room before anything has to scroll.
    else y += flowSmall(x, y, w, Math.max(88, Math.min(m.size === 'small' ? 95 : 107, (room.height ?? Infinity) - y - 5 - below)));
    y += M.after;
    if (!stacked) { if (m.cards.length) { cardRow(x, y, w, cards[0]!); y += cards[0]! + M.foot; } }
    else m.cards.forEach((_, k) => { cardBox(k, x, y, w, cards[k]!); y += cards[k]! + 3; });
    // The caption under the picture has no room here, so what a visitor should know stands above the buttons.
    if (noted) { const line = y + 1; add((p, model) => { if (model.note) text(p, x + w / 2, line, model.note, { ink: p.ground.muted, align: 'center' }); }); y += 12; }
    if (anyControls) { buttonRow(x, y, w); y += high; }
    height = y + M.bottom + spec.inset.bottom;
  }
  return { width, height, slots, controls, paint: (p, model) => { for (const op of ops) op(p, model); for (const op of over) op(p, model); } };
}
function card(p: UiMachinePaint, x: number, y: number, width: number, height: number, rim?: string): void {
  const key = `card.sunk.${p.groundName}${rim ? `.${rim}` : ''}`, light = !p.ground.dark;
  paintUiSkin(p.context, p.art.skin.kit, light ? `card.paper.${rim ?? 'light'}` : p.art.skin.kit[key] ? key : `card.sunk.${p.groundName}`, { x, y, width, height });
}
const CHART: Readonly<Partial<Record<UiBarKind, readonly [string, string, string]>>> = { work: ['#a4ec74', '#2f9a4a', '#1f6a42'], power: ['#ffe47a', '#e8b52e', '#b87c1c'] };
function paintChart(p: UiMachinePaint, x: number, y: number, width: number, height: number, values: readonly number[], max: number, bar: UiBarKind): void {
  const [light, face, shade] = CHART[bar] ?? CHART.work!, c = p.context, step = Math.max(4, Math.floor((width - 1) / Math.max(1, values.length)));
  c.fillStyle = p.ground.line; c.fillRect(x, y + height - 1, width, .5); c.fillStyle = p.ground.lineLight; c.fillRect(x, y + height - .5, width, .5);
  values.forEach((value, at) => {
    const tall = value > 0 ? Math.max(1.5, Math.round((height - 2) * 2 * value / max) / 2) : 0, left = x + width - (values.length - at) * step + Math.floor((step - 3) / 2), top = y + height - 1 - tall;
    if (!tall) { c.fillStyle = p.ground.line; c.fillRect(left + 1, y + height - 2, 1, 1); return; }
    c.fillStyle = shade; c.fillRect(left, top, 3, tall); c.fillStyle = face; c.fillRect(left, top, 2.5, tall); c.fillStyle = light; c.fillRect(left, top, .5, tall); c.fillRect(left, top, 3, .5);
  });
}
