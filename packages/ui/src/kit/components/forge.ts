import type { ItemStack } from '@orchard/sim';
import { BELLOWS_PUMPS, blowTotal, blowsLeft, BLOWS, BRIGHT_TICKS, CLEAN_HEATS, RED_TICKS, type Blow, type BlowCounts, type MetalHeat } from '@orchard/sim/smithing';
import type { LoadedAsset } from '../../assets.js';
import { drawPixelText, fitPixelText, measurePixelText } from '../../pixel-ui.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import { UI_GROUNDS, UI_STATUS_TONES, type UiStatusState } from '../skin/grounds.js';
import { paintUiSkin, uiElementGround } from './art.js';
import { uiButton, type UiButtonFace } from './button.js';
import { uiSlot } from './inventory.js';
import { uiFlex } from './layout.js';
import { paintWell } from './machine/paint.js';
import { paintUiKitIcon, paintUiStrip } from './parts.js';
import { uiText } from './text.js';
import { uiWindow, type UiWindowElement } from './window.js';

/** The piece on the anvil, as plain data. The host works all of it out; the view only shows it. */
export interface UiForgeModel {
  readonly id: string; readonly title: string;
  readonly name: string; readonly line: string; readonly output: ItemStack;
  readonly heat: MetalHeat; readonly pumps: number; readonly heats: number;
  readonly needed: BlowCounts; readonly done: BlowCounts;
  /** The bellows need fuel, and nothing in the bag burns. */ readonly noFuel: boolean;
  /** The hearth stands near enough. */ readonly hearth: boolean;
  /** A trough stands near enough. Without one the finished piece cools in the air. */ readonly trough: boolean;
  /** Experience for a piece, and for clean work. */ readonly experience: number; readonly cleanExperience: number;
}
/** What moves between two changes of the model. Asked for on every picture. */
export interface UiForgeMotion {
  /** Ticks until the metal is dark. */ readonly leftTicks: number;
  /** Ticks that metal stays bright in these hands. */ readonly brightTicks?: number;
  /** Milliseconds since the last blow began, or null when the hammer rests. */ readonly swingMs: number | null;
}
export interface UiForgeOptions {
  readonly model: UiForgeModel; readonly motion: () => UiForgeMotion;
  readonly artwork?: Readonly<Record<string, LoadedAsset>>; readonly iconAnimation?: (item: ItemStack) => string;
  readonly onPump: () => void; readonly onStrike: (blow: Blow) => void; readonly onQuench: () => void; readonly onPutDown: () => void; readonly onClose?: () => void;
}
export interface UiForgeElement extends UiWindowElement {
  updateForge(model: UiForgeModel): void;
  /** The room there is, in logical pixels: beside each other when it is wide enough, else the anvil above the blows. */
  arrangeForge(width: number, height: number, touch: boolean): void;
}
export const UI_BLOWS: Readonly<Record<Blow, string>> = { draw: 'Draw', flatten: 'Flatten', bend: 'Bend', punch: 'Punch' };
/** What each blow does to the metal, 13 by 9. */
const SIGNS: Readonly<Record<Blow, readonly string[]>> = {
  draw: ['.............', '...#.....#...', '..##.....##..', '.###########.', '#############', '.###########.', '..##.....##..', '...#.....#...', '.............'],
  flatten: ['.....###.....', '.....###.....', '...#######...', '....#####....', '.....###.....', '......#......', '.............', '#############', '#############'],
  bend: ['.........##..', '.........##..', '.........##..', '.........##..', '........###..', '.......###...', '##########...', '#########....', '.............'],
  punch: ['......#......', '.....###.....', '.....###.....', '.....###.....', '......#......', '.............', '#####...#####', '#####...#####', '#####...#####'],
};
const GLOW: Readonly<Record<MetalHeat, { readonly face: string; readonly shine: string }>> = {
  dark: { face: '#6d3a34', shine: '#93564a' }, red: { face: '#e0502a', shine: '#ff8a4a' }, bright: { face: '#ffc93c', shine: '#fff2b0' },
};
/** When each picture of a blow begins, in milliseconds. The hammer lands on the fourth. */
const SWING = [0, 130, 270, 360, 460, 620] as const, SWING_END = 900;
export const swingFrame = (ms: number): number | null => ms < 0 || ms >= SWING_END ? null : SWING.reduce<number>((frame, start, index) => ms >= start ? index : frame, 0);
const LEFT = 148, RIGHT = 166, GAP = 6, FRAME_WIDTH = 34, FRAME_HEIGHT = 48, BODY = 226, HEAT = 22;

/** One line about what to do now. */
export function forgeAdvice(model: UiForgeModel): { readonly state: UiStatusState; readonly text: string } {
  if (blowTotal(blowsLeft(model.needed, model.done)) === 0) {
    if (model.heat === 'dark' || model.trough) return { state: 'ready', text: model.heat === 'dark' ? 'Cooled. Take it off' : 'Shaped. Quench it' };
    return { state: 'waiting', text: 'Shaped. Let it cool' };
  }
  if (model.heat === 'bright') return { state: 'working', text: 'Each blow counts twice' };
  if (model.heat === 'red') return { state: 'full', text: 'Each blow counts once' };
  if (!model.hearth) return { state: 'needs', text: 'The hearth is too far' };
  if (model.noFuel) return { state: 'needs', text: 'No coal, wood or planks' };
  return { state: 'off', text: 'Pump until it is bright' };
}
/** What the smith gains if the piece is finished with the heats it has had. */
const gain = (model: UiForgeModel): number => Math.max(1, model.heats) <= CLEAN_HEATS ? model.cleanExperience : model.experience;

/** Forging one piece hot: the anvil, how hot the metal is, and the blows it still needs. */
export function uiForge(options: UiForgeOptions): UiForgeElement {
  let model = options.model, room = { width: LEFT + RIGHT + GAP + FRAME_WIDTH, height: BODY + FRAME_HEIGHT, touch: false }, wide = true;
  const left = () => blowsLeft(model.needed, model.done), shaped = () => blowTotal(left()) === 0;
  const smoked = UI_GROUNDS.smoked;

  const anvil = new UiElement({ kind: 'forge-anvil', animated: true, label: 'The anvil', style: { alignSelf: 'stretch', shrink: 0 },
    paint(element, { context, art, now, reducedMotion }) {
      if (!art || art.missingArt) return;
      const { swingMs } = options.motion(), frame = swingMs === null || reducedMotion ? null : swingFrame(swingMs), hot = model.heat === 'dark' ? 'red' : model.heat;
      paintWell({ context, art, ground: smoked, groundName: 'smoked', now, still: true }, element.rect,
        { art: 'forging', state: frame !== null ? `strike_${hot}` : shaped() && model.heat === 'dark' ? 'done' : model.heat, frame: frame ?? 0, room: model.heat === 'dark' ? 'shop' : 'fire', lit: true });
    } });
  /** The metal itself as a bar: it shrinks as it cools, and the mark shows where bright ends. While it is dark it shows the pumps. */
  const heat = new UiElement({ kind: 'forge-heat', animated: true, style: { height: uiFixed(HEAT), alignSelf: 'stretch', shrink: 0 },
    paint(element, { context, art }) {
      if (!art || art.missingArt) return; const r = element.rect, ground = uiElementGround(element) ?? smoked, { leftTicks, brightTicks = Number(BRIGHT_TICKS) } = options.motion();
      const cooling = brightTicks + Number(RED_TICKS), brightFrom = Number(RED_TICKS) / cooling;
      const dark = model.heat === 'dark', share = dark ? model.pumps / BELLOWS_PUMPS : Math.max(0, Math.min(1, leftTicks / cooling)), glow = GLOW[model.heat];
      const seconds = Math.max(1, Math.ceil((leftTicks - (model.heat === 'bright' ? Number(RED_TICKS) : 0)) / 20));
      drawPixelText(context, art.pixel, model.heat === 'bright' ? 'Bright' : model.heat === 'red' ? 'Red' : 'Dark', r.x, r.y, { font: 'bold', color: dark ? ground.muted : glow.shine });
      const note = dark ? model.pumps ? `${model.pumps} of ${BELLOWS_PUMPS} pumps` : '' : `${seconds} s`;
      if (note) drawPixelText(context, art.pixel, note, r.x + r.width - measurePixelText(note, 1, 'bold'), r.y, { font: 'bold', color: dark ? ground.muted : ground.text });
      const y = r.y + 10, h = r.height - 10, inner = r.width - 4, length = Math.round(inner * share);
      context.fillStyle = '#0d080b'; context.fillRect(r.x + 1, y, r.width - 2, h); context.fillRect(r.x, y + 1, r.width, h - 2);
      context.fillStyle = '#2b1b1c'; context.fillRect(r.x + 2, y + 2, inner, h - 4);
      const fill = (from: number, to: number, { face, shine }: typeof glow) => { if (to <= from) return; context.fillStyle = face; context.fillRect(r.x + 2 + from, y + 2, to - from, h - 4); context.fillStyle = shine; context.fillRect(r.x + 2 + from, y + 2, to - from, 2); };
      // Red comes after bright, so the lower part of the bar is red from the start.
      const mark = Math.round(inner * brightFrom);
      if (dark) fill(0, length, glow); else { fill(0, Math.min(length, mark), GLOW.red); fill(mark, length, GLOW.bright); }
      context.fillStyle = '#0d080b';
      if (dark) for (let pump = 1; pump < BELLOWS_PUMPS; pump++) context.fillRect(r.x + 2 + Math.round(inner * pump / BELLOWS_PUMPS), y + 2, 1, h - 4);
      else context.fillRect(r.x + 2 + Math.round(inner * brightFrom), y + 2, 1, h - 4);
    } });

  const blowFace = (blow: Blow): UiButtonFace => (element, { context, art, hovered, focused, pressed, disabled }) => {
    const r = element.rect, count = left()[blow], none = model.needed[blow] === 0, down = pressed && !disabled ? 1 : 0;
    // A blow that can fall is a pale plate; one that cannot lies dark in the bench.
    if (disabled) paintUiSkin(context, art.skin.kit, 'card.sunk.smoked', r); else paintUiSkin(context, art.skin.frame, hovered || focused || pressed ? 'warning.idle' : 'primary.idle', r);
    const ground = disabled ? smoked : UI_GROUNDS.paper, x = r.x + 7, middle = r.y + Math.floor(r.height / 2) + down;
    context.fillStyle = disabled ? count > 0 ? ground.muted : '#5d463c' : ground.text;
    SIGNS[blow].forEach((line, y) => { for (let at = 0; at < line.length; at++) if (line[at] === '#') context.fillRect(x + at, middle - 4 + y, 1, 1); });
    drawPixelText(context, art.pixel, fitPixelText(UI_BLOWS[blow], r.x + r.width - x - 24, 1, 'bold'), x + 18, middle - 9, { font: 'bold', color: disabled && count === 0 ? ground.muted : ground.text });
    if (count > 0) drawPixelText(context, art.pixel, `${count} more`, x + 18, middle + 2, { color: disabled ? ground.muted : ground.accent });
    else if (none) drawPixelText(context, art.pixel, 'not needed', x + 18, middle + 2, { color: ground.muted });
    else { paintUiKitIcon(context, art, 'check', x + 17, middle, ground.good); drawPixelText(context, art.pixel, 'done', x + 29, middle + 2, { color: ground.muted }); }
    // The key of the blow, for a keyboard.
    if (!room.touch) drawPixelText(context, art.pixel, String(BLOWS.indexOf(blow) + 1), r.x + r.width - 10, r.y + 5, { color: ground.muted });
  };
  const blows = BLOWS.map((blow) => uiButton({ id: `${model.id}.${blow}`, label: UI_BLOWS[blow], face: blowFace(blow), activateOn: 'down', layout: { width: 'grow', grow: 1, padding: 0, minWidth: uiFixed(0), shrink: 1 }, onPress: () => options.onStrike(blow) }));
  const rows = [0, 2].map((at) => uiFlex({ direction: 'row', gap: 4, alignSelf: 'stretch', shrink: 0 }, blows.slice(at, at + 2)));

  const quiet = (value: string, layout?: UiStyle): UiElement => { const text = uiText(value, { layout: { alignSelf: 'stretch', ...layout } }); text.setProps({ ink: smoked.muted }); return text; };
  const picture = uiSlot({ label: model.name, stack: () => model.output, artwork: options.artwork, iconAnimation: options.iconAnimation }); picture.focusable = false; picture.pointerMode = 'passthrough';
  const name = uiText(model.name, { role: 'header', wrap: true, maxLines: 2, layout: { alignSelf: 'stretch' } }), line = quiet(model.line);
  const header = uiFlex({ direction: 'row', gap: 6, align: 'center', alignSelf: 'stretch', shrink: 0 }, [picture, uiFlex({ direction: 'column', gap: 2, grow: 1, shrink: 1 }, [name, line])]);
  /** Heats and what they are worth, so clean work is a choice and not a secret. */
  const clean = new UiElement({ kind: 'forge-heats', style: { height: uiFixed(20), alignSelf: 'stretch', shrink: 0 },
    paint(element, { context, art }) {
      if (!art || art.missingArt) return; const r = element.rect, ok = Math.max(1, model.heats) <= CLEAN_HEATS;
      const pair = (y: number, label: string, value: string, ink: string) => { drawPixelText(context, art.pixel, label, r.x, y, { color: smoked.muted }); drawPixelText(context, art.pixel, value, r.x + r.width - measurePixelText(value, 1, 'bold'), y, { font: 'bold', color: ink }); };
      pair(r.y, ok ? 'Heats for clean work' : 'Heats', ok ? `${model.heats} of ${CLEAN_HEATS}` : String(model.heats), ok ? smoked.text : smoked.warn);
      pair(r.y + 11, 'Journeyman experience', `+${gain(model)}`, ok ? smoked.good : smoked.text);
    } });
  const status = new UiElement({ kind: 'forge-status', style: { height: uiFixed(18), alignSelf: 'stretch', shrink: 0 },
    paint(element, { context, art }) {
      if (!art || art.missingArt) return; const r = element.rect, { state, text } = forgeAdvice(model);
      paintUiStrip(context, art, r, state, true, state === 'full' || state === 'working' ? 'heat' : undefined);
      drawPixelText(context, art.pixel, fitPixelText(text, r.width - 26, 1, 'bold'), r.x + 21, r.y + 6, { font: 'bold', color: UI_STATUS_TONES[state].bright });
    } });
  const compact: UiStyle = { padding: 0, minWidth: uiFixed(0), shrink: 0 };
  const putDown = uiButton({ id: `${model.id}.put-down`, label: 'Put away', size: 'sm', tone: 'primary', layout: compact, onPress: options.onPutDown });
  const pump = uiButton({ id: `${model.id}.pump`, label: 'Pump', icon: 'flame', size: 'sm', tone: 'success', activateOn: 'down', layout: { ...compact, width: 'grow', grow: 1 }, onPress: options.onPump });
  const quench = uiButton({ id: `${model.id}.quench`, label: 'Quench', icon: 'drop', size: 'sm', tone: 'success', layout: { ...compact, width: 'grow', grow: 1 }, onPress: options.onQuench });
  const controls = uiFlex({ direction: 'row', gap: 4, align: 'center', alignSelf: 'stretch', shrink: 0 }, [putDown, pump, quench]);

  const first = uiFlex({ direction: 'column', gap: 4, shrink: 0 }, [anvil, heat]);
  const second = uiFlex({ direction: 'column', gap: 4, justify: 'space_between', shrink: 0 }, [header, clean, uiFlex({ direction: 'column', gap: 4, alignSelf: 'stretch', shrink: 0 }, rows), status, controls]);
  const body = uiFlex({ direction: 'row', gap: GAP, shrink: 0 }, [first, second]);

  const refresh = () => {
    const over = shaped(), dark = model.heat === 'dark', count = left();
    name.setProps({ text: model.name }); line.setProps({ text: model.line });
    BLOWS.forEach((blow, at) => { blows[at]!.label = `${UI_BLOWS[blow]}, ${count[blow]} more`; blows[at]!.setDisabled(dark || count[blow] === 0); });
    pump.setStyle({ visible: !over, display: over ? 'none' : 'stack' }).setDisabled(model.heat === 'bright' || !model.hearth || model.noFuel).setProps({ label: dark ? `Pump ${model.pumps + 1} of ${BELLOWS_PUMPS}` : 'Pump', tone: dark ? 'success' : 'primary' });
    quench.setStyle({ visible: over, display: over ? 'stack' : 'none' }).setDisabled(!dark && !model.trough).setProps({ label: dark ? 'Take it off' : model.trough ? 'Quench' : 'It is hot', icon: dark ? 'collect' : 'drop' });
    status.label = forgeAdvice(model).text;
  };
  const place = () => {
    wide = room.width >= LEFT + RIGHT + GAP + FRAME_WIDTH;
    const width = Math.min(LEFT + RIGHT + GAP, Math.max(120, room.width - FRAME_WIDTH)), low = room.height < 240;
    const height = wide ? Math.max(120, Math.min(BODY, room.height - FRAME_HEIGHT)) : Math.max(200, Math.min(330, room.height - FRAME_HEIGHT));
    const button = room.touch ? 22 : 16, blow = low ? 27 : room.touch ? 34 : 30, right = wide ? width - LEFT - GAP : width;
    for (const element of [putDown, pump, quench]) element.setStyle({ height: uiFixed(button) });
    for (const element of blows) element.setStyle({ height: uiFixed(blow) });
    header.setStyle({ visible: !(low && wide), display: low && wide ? 'none' : 'flex' });
    // Two rows of blows, the line of advice, the heats and the buttons keep their size; the anvil takes the rest.
    const lower = 28 + 20 + blow * 2 + 18 + button + 5 * 4;
    body.setStyle({ direction: wide ? 'row' : 'column', width: uiFixed(width), height: uiFixed(height) });
    first.setStyle({ width: uiFixed(wide ? LEFT : width), height: uiFixed(wide ? height : height - lower - GAP) });
    anvil.setStyle({ height: uiFixed(Math.max(60, (wide ? height : height - lower - GAP) - HEAT - 4)) });
    second.setStyle({ width: uiFixed(right), height: uiFixed(wide ? height : lower) });
  };
  const window = uiWindow({ id: model.id, title: model.title, frame: 'workshop', onClose: options.onClose, children: [body] });
  place(); refresh();
  return Object.assign(window, {
    updateForge(next: UiForgeModel) { model = next; window.setWindowTitle(next.title); refresh(); },
    arrangeForge(width: number, height: number, touch: boolean) { if (width === room.width && height === room.height && touch === room.touch) return; room = { width, height, touch }; place(); },
  });
}
