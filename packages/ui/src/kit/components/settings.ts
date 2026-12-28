import { sentenceCase } from '../../wording.js';
import type { UiElement } from '../runtime/element.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import { uiFlex, uiScrollArea } from './layout.js';
import { uiText } from './text.js';
import { uiSwitch, uiSlider } from './forms.js';
import { uiSelect } from './select.js';
import { uiWindow } from './window.js';
import { UI_GROUNDS } from '../skin/grounds.js';
import { uiHeading, type UiKitIconName } from './parts.js';
import { UI_SETTINGS_INKS, paintUiSideTabJoin, uiMenuTab, uiMuteButton, uiSettingRow, uiSettingValue } from './social.js';
import { UiElement as UiNode } from '../runtime/element.js';
import { paintUiSkin } from './art.js';
import { measurePixelText } from '../../pixel-ui.js';
import { interfacePercent, sizePlace, type InterfaceSize, type InterfaceSizeModel } from '../../interface-size.js';
import { DEFAULT_OVERHEAD, nextOverheadMode, OVERHEAD_LABELS, OVERHEAD_MODES, overheadModeOf, type OverheadMode } from '../../overhead-setting.js';
import { DEFAULT_SMOOTH_LETTERS, SMOOTH_LETTERS_MODES, type SmoothLetters } from '../../smooth-letters-setting.js';
import { uiButton } from './button.js';
import { uiPageScroll } from './page-parts.js';

export const UI_SETTINGS_TABS = ['gameplay', 'controls', 'video', 'audio', 'interface', 'accessibility'] as const;
export type UiSettingsTab = (typeof UI_SETTINGS_TABS)[number];
const audioLabels = { master: 'Master', music: 'Music', sfx: 'Effects', ambience: 'Ambience', interface: 'Interface' } as const;
export type UiAudioBus = keyof typeof audioLabels;
export interface UiSettingsModel {
  readonly touchControls?: boolean;
  readonly audioVolumes: Readonly<Record<'master' | 'music' | 'sfx', number> & Partial<Record<'ambience' | 'interface', number>>>;
  readonly audioBackground?: { readonly music: boolean; readonly sounds: boolean };
  /** What is shown over the heads of people and animals. */
  readonly overhead?: OverheadMode;
  readonly reducedFlashes?: boolean;
  readonly reducedMotion?: boolean;
  readonly unhurriedAnswers?: boolean;
  readonly shipSteering?: boolean;
  /** The item bar and a spell bar show at the same time. */ readonly twoBars?: boolean;
  readonly smoothLetters?: SmoothLetters;
  readonly fullscreen?: boolean;
  readonly interfaceSize?: InterfaceSizeModel;
  readonly lightingModel?: 'classic' | 'unified';
  readonly lightingMode?: 'basic' | 'classic' | 'dynamic';
  readonly worldScale?: '1x' | '2x' | 'native';
  readonly presentationCap?: 'off' | '30hz';
  readonly experimentalWebGL?: boolean;
  readonly lightingFallbackReason?: string | null;
  readonly touchPreferences?: { readonly swapped: boolean; readonly bottomOffset: number };

}
export interface UiSettingsOptions {
  readonly model: UiSettingsModel; readonly tab?: UiSettingsTab; readonly layout?: UiStyle;
  readonly onTab?: (tab: UiSettingsTab) => void;
  readonly onVolume: (bus: UiAudioBus, value: number) => void;
  readonly onMute: (bus: UiAudioBus) => void;
  readonly onBackground: (bus: 'music' | 'sounds', value: boolean) => void;
  readonly onOverhead: (mode: OverheadMode) => void;
  readonly onReducedFlashes?: (reduced: boolean) => void;
  readonly onReducedMotion?: (reduced: boolean) => void;
  readonly onUnhurriedAnswers?: (unhurried: boolean) => void;
  readonly onShipSteering?: (wanted: boolean) => void;
  readonly onTwoBars?: (value: boolean) => void;
  readonly onSmoothLetters?: (value: SmoothLetters) => void;
  readonly onInterfaceSize?: (size: InterfaceSize) => void;
  readonly onLighting: (value: 'classic' | 'unified') => void;
  readonly onLightingMode?: (mode: 'basic' | 'classic' | 'dynamic') => void;
  readonly onWorldScale?: (scale: '1x' | '2x' | 'native') => void;
  readonly onPresentationCap?: (cap: 'off' | '30hz') => void;
  readonly onExperimentalWebGL?: (enabled: boolean) => void;
  readonly onTouchPreferences?: (value: { readonly swapped: boolean; readonly bottomOffset: number }) => void;
  readonly onBack: () => void;
}
export interface UiSettingsElement extends UiElement {
  updateSettings(model: UiSettingsModel): void;
  /** What the N key does. */
  nextOverhead(): void;
  selectSettingsTab(tab: UiSettingsTab): void;
  readonly selectedTab: UiSettingsTab;
  /** Fit to the viewport: short screens scroll the page rather than the window; narrow ones show glyph-only tabs. */
  setSettingsViewport(viewportWidth: number, viewportHeight: number): void;
}

const TAB_FACES: Record<UiSettingsTab, readonly [string, UiKitIconName]> = {
  gameplay: ['Gameplay', 'gear'], controls: ['Controls', 'lever'], video: ['Video', 'search'],
  audio: ['Audio', 'play'], interface: ['Interface', 'list'], accessibility: ['Access', 'info'],
};
const PANEL = { width: 296, height: 204 } as const, TAB_WIDTH = 106;
const caption = (text: string) => uiText(text, { wrap: true, layout: { alignSelf: 'stretch' } }).setProps({ ink: UI_SETTINGS_INKS.muted });
/** Approved settings: the legacy vertical tab column (green active tab with its glyph, Back at the foot)
 * beside a parchment page of rows, coloured switches and mute buttons. Working settings commit
 * immediately; reserved preferences stay visible but disabled. */
export function uiSettings(options: UiSettingsOptions): UiSettingsElement {
  let selected = options.tab ?? 'gameplay', currentModel = options.model, compact = false;
  const touchMode = options.model.touchControls === true;
  const tabWidth = touchMode ? 84 : TAB_WIDTH;
  const tabHeight = touchMode ? 36 : 22;
  const panelHeight = touchMode ? 7 * tabHeight + 7 * 2 + 8 : PANEL.height;
  const toggle = (id: string | undefined, label: string, onChange?: (value: boolean) => void, disabled = false) =>
    uiSwitch({ id, label, bare: true, coloured: true, disabled, onChange, layout: touchMode ? { height: uiFixed(32), shrink: 0 } : undefined });
  const volumes = new Map<UiAudioBus, { slider: UiElement; mute: UiElement; value: UiElement }>();
  const audio = (Object.keys(audioLabels) as UiAudioBus[]).map(bus => {
    const label = audioLabels[bus];
    const slider = uiSlider({ id: `settings.volume.${bus}`, label: `${label} volume`, min: 0, max: 1, step: .01,
      onChange: value => options.onVolume(bus, value), layout: { grow: 1, basis: uiFixed(64), height: uiFixed(touchMode ? 36 : 26) } });
    const value = uiText('', { align: 'right', layout: { width: uiFixed(26) } });
    const mute = uiMuteButton({ id: `settings.mute.${bus}`, label, kind: bus === 'music' ? 'music' : 'sound', muted: () => (currentModel.audioVolumes[bus] ?? .35) <= .001, onToggle: () => options.onMute(bus) });
    volumes.set(bus, { slider, mute, value });
    const title = uiText(label, { layout: { width: uiFixed(52) } }).setProps({ ink: UI_SETTINGS_INKS.label });
    if (touchMode) {
      mute.setStyle({ width: uiFixed(36), height: uiFixed(36) });
      title.setStyle({ width: 'grow' });
      return uiFlex({ alignSelf: 'stretch', shrink: 0 }, [
        uiFlex({ direction: 'row', gap: 4, align: 'center', width: 'grow' }, [mute, title, value]), slider,
      ]);
    }
    return uiFlex({ direction: 'row', gap: 6, align: 'center', alignSelf: 'stretch', shrink: 0 }, [mute, title, slider, value]);
  });
  const music = toggle('settings.background.music', 'Music in background', value => options.onBackground('music', value));
  const sounds = toggle('settings.background.sounds', 'Sounds in background', value => options.onBackground('sounds', value));
  const overhead = uiSelect({ touch: touchMode, id: 'settings.overhead', label: 'Above heads', options: OVERHEAD_MODES.map(value => ({ value, label: OVERHEAD_LABELS[value] })),
    ...(touchMode ? {} : { layout: { width: uiFixed(132), shrink: 0 } }), onChange: value => options.onOverhead(overheadModeOf(value)) });
  const twoBars = toggle('settings.two-bars', 'Item and spell bar together', options.onTwoBars, options.onTwoBars === undefined);
  const smoothLetters = uiSelect({ touch: touchMode, id: 'settings.smooth-letters', label: 'Smooth letters',
    options: SMOOTH_LETTERS_MODES.map(value => ({ value, label: sentenceCase(value) })),
    ...(touchMode ? {} : { layout: { width: uiFixed(132), shrink: 0 } }),
    onChange: value => { if (value === 'off' || value === 'light' || value === 'full') options.onSmoothLetters?.(value); } });
  const smoothSample = uiText('Waves over Willowharbour · 0123456789', { id: 'settings.smooth-letters.sample', wrap: true, layout: { alignSelf: 'stretch' } }).setProps({ ink: UI_SETTINGS_INKS.label });
  const flashes = toggle('settings.reduced-flashes', 'Reduced flashes', options.onReducedFlashes, options.onReducedFlashes === undefined);
  const motion = toggle('settings.reduced-motion', 'Reduced motion', options.onReducedMotion, options.onReducedMotion === undefined);
  const unhurried = toggle('settings.unhurried-answers', 'Answers without a time limit', options.onUnhurriedAnswers, options.onUnhurriedAnswers === undefined);
  const steering = toggle('settings.ship-steering', 'New ship steering (trial)', options.onShipSteering, options.onShipSteering === undefined);
  const display = uiText('');
  const lighting = uiSelect({touch: touchMode, id:'settings.lighting',label:'Lighting model',options:[{value:'classic',label:'Classic'},{value:'unified',label:'Unified V2'}],onChange:value=>{if(value==='classic'||value==='unified')options.onLighting(value);}});
  const lightingMode = uiSelect({ touch: touchMode, id: 'settings.lighting-mode', label: 'Lighting', options: ['basic', 'classic', 'dynamic'].map(value => ({ value, label: sentenceCase(value) })),
    onChange: value => { if (value === 'basic' || value === 'classic' || value === 'dynamic') options.onLightingMode?.(value); } });
  const worldScale = uiSelect({ touch: touchMode, id: 'settings.world-scale', label: 'World scale', options: ['1x', '2x', 'native'].map(value => ({ value, label: sentenceCase(value) })),
    onChange: value => { if (value === '1x' || value === '2x' || value === 'native') options.onWorldScale?.(value); } });
  const cap = toggle('settings.presentation-cap', '30 Hz cap', enabled => options.onPresentationCap?.(enabled ? '30hz' : 'off'));
  const webgl = toggle('settings.experimental-webgl', 'Experimental WebGL renderer', enabled => options.onExperimentalWebGL?.(enabled));
  const fallback = uiText('', { wrap: true, layout: { alignSelf: 'stretch' } });
  const swap = toggle('settings.touch-swap', 'Swap movement / actions',
    swapped => options.onTouchPreferences?.({ ...(currentModel.touchPreferences ?? { swapped: false, bottomOffset: 0 }), swapped }));
  const offsetValue = uiText('', { align: 'right', layout: { width: uiFixed(26) } });
  const offset = uiSlider({ id: 'settings.touch-offset', label: 'Bottom offset', min: 0, max: 120, step: 1, layout: { width: uiFixed(96), height: uiFixed(touchMode ? 36 : 26) },
    onChange: bottomOffset => options.onTouchPreferences?.({ ...(currentModel.touchPreferences ?? { swapped: false, bottomOffset: 0 }), bottomOffset: Math.round(bottomOffset) }) });
  const selectRow = (label: string, select: UiElement) => {
    if (!touchMode) return uiSettingRow(label, select);
    return uiFlex({ gap: 2, alignSelf: 'stretch', shrink: 0 }, [caption(label), select]);
  };
  const row = (label: string, control: UiElement, hint?: string) => uiSettingRow(label, control, hint, { wrap: touchMode });
  const touch = uiFlex({ direction: 'column', gap: 2, alignSelf: 'stretch', shrink: 0 }, [row('Swap movement and actions', swap),
    ...(touchMode ? [caption('Bottom offset'), uiFlex({ direction: 'row', gap: 4, width: 'grow', align: 'center' }, [offset.setStyle({ width: 'grow' }), offsetValue])]
      : [row('Bottom offset', uiFlex({ direction: 'row', gap: 4, align: 'center' }, [offset, offsetValue]))]), caption('Pinch the world to zoom.')]);
  const rendering = uiFlex({ direction: 'column', gap: 2, alignSelf: 'stretch', shrink: 0 }, [selectRow('Lighting', lightingMode), selectRow('World scale', worldScale), row('30 Hz frame cap', cap), row('Experimental WebGL', webgl), fallback]);
  // Reserved preferences read as settings with their current value, greyed until they are implemented.
  const reserved = (rows: readonly (readonly [string, string])[]) => rows.map(([label, value]) => row(label, uiSettingValue(value, { width: touchMode ? Math.max(56, measurePixelText(value) + 16) : 132 })));
  // Only sizes that are sharp and fit are on the slider. It is told once it is let go, because the window grows and
  // shrinks with it; Auto is always one press away.
  const sizeHost = uiFlex({ alignSelf: 'stretch', shrink: 0 });
  let sizes: readonly number[] = [], sizeSlider: UiElement | undefined, sizeValue = uiText('');
  const showSize = (scale: number) => sizeValue.setProps({ text: `${interfacePercent(scale)}%` });
  const buildSize = () => {
    for (const child of [...sizeHost.children]) child.dispose();
    sizeSlider = undefined; sizeValue = uiText('', { align: 'right', layout: { width: uiFixed(32) } });
    if (sizes.length < 2 || options.onInterfaceSize === undefined) { sizeHost.replaceChildren([row('Interface size', uiSettingValue('Auto', { width: touchMode ? 56 : 132 }), touchMode ? undefined : 'Only this size fits the screen')]); return; }
    const all = sizes, slider = sizeSlider = uiSlider({ id: 'settings.interface-size', label: 'Interface size', min: 0, max: all.length - 1, step: 1,
      onChange: at => { showSize(all[at]!); }, onCommit: at => options.onInterfaceSize?.(all[at]!), layout: { width: touchMode ? 'grow' : uiFixed(74), height: uiFixed(touchMode ? 36 : 26) } });
    const auto = uiButton({ id: 'settings.interface-size.auto', label: 'Auto', ariaLabel: 'Automatic interface size', onPress: () => options.onInterfaceSize?.(null), layout: { width: uiFixed(touchMode ? 48 : 38), ...(touchMode && { height: uiFixed(32) }), shrink: 0 } });
    sizeHost.replaceChildren(touchMode
      ? [caption('Interface size'), uiFlex({ direction: 'row', gap: 4, width: 'grow', align: 'center' }, [slider, sizeValue, auto])]
      : [uiSettingRow('Interface size', uiFlex({ direction: 'row', gap: 4, align: 'center' }, [slider, sizeValue, auto]), 'Shift with - and =')]);
  };
  const later = () => caption('Configuration support is reserved for a later update.');
  const page = (children: readonly UiElement[]) => uiFlex({ direction: 'column', gap: 2, alignSelf: 'stretch' }, children);
  const pages: Record<UiSettingsTab, UiElement> = {
    gameplay: page([touchMode ? selectRow('Above heads', overhead) : row('Above heads', overhead, 'Same as pressing N'),
      row('New ship steering (trial)', steering, touchMode ? undefined : 'From the next time you board a ship'),
      ...([['Show tutorial hints', true], ['Confirm rare item drops', true], ['Auto-sort pickups', false], ['Hold to harvest', false]] as const).map(([label, value]) => {
        const control = toggle(undefined, label, undefined, true); control.setProps({ value }, false); return uiSettingRow(label, control, undefined, { muted: true, wrap: touchMode }); })]),
    controls: page([touch, ...reserved([['Move', 'WASD / stick'], ['Interact', 'E / south'], ['Inventory', 'I / west'], ['Bars and names', 'N'], ['Chat', 'Enter'], ['Pause', 'Esc / start']])]),
    video: page([display, sizeHost, uiFlex({ direction: 'column', gap: 2, alignSelf: 'stretch' }, [selectRow('Lighting model', lighting)]), rendering,
      ...reserved([['Pixel scaling', 'Integer'], ['World zoom', 'Auto'], ['Weather detail', 'High']])]),
    audio: page([...audio, row('Music in background', music), row('Sounds in background', sounds),
      caption('Guardian music · CC BY 4.0 · creativecommons.org/licenses/by/4.0/'),
      caption('MuldjordKit by Lars Muldjord / DrumGizmo, SFZ by kinwie. Kick trimmed, tuned and mixed. drumgizmo.org'),
      caption('Metal 4×12 by Darwin’s Cat. Cabinet responses trimmed and applied to guitars. darwinscat.com/audio-tools/guitar-cab-builder')]),
    // A phone has room for one bar.
    interface: page([selectRow('Smooth letters', smoothLetters), smoothSample, ...(touchMode ? [] : [row('Item and spell bar together', twoBars, 'One spell bar stands above the items')]), ...reserved([['HUD visibility', 'Full'], ['Minimap', 'Expanded'], ['Chat timestamps', 'Off'], ['Tooltip delay', 'Short'], ['Item labels', 'On'], ['UI safe area', 'Auto']]), later()]),
    accessibility: page([row('Reduced motion', motion, touchMode ? undefined : 'No shaking, flashing or camera sweeps'), row('Reduced flashes', flashes, touchMode ? undefined : 'Spells and hits glow instead of flashing'), row('Answers without a time limit', unhurried, touchMode ? undefined : 'Questions in a scene wait for you'), ...reserved([['High contrast', 'Off'], ['Chat text size', 'Normal'], ['Colour filter', 'None'], ['Hold assist', 'Off']]), later()]),
  };
  const heading = uiFlex({ alignSelf: 'stretch', shrink: 0 });
  // The page reserves its wood scroll rail only when its rows overflow.
  const pageHost = uiFlex({ direction: 'column', alignSelf: 'stretch' });
  const scroll = uiPageScroll({ id: 'settings.page', label: 'Settings page' }, pageHost);
  scroll.setProps({ touchScroll: true });
  // The page is a slip of paper; its chosen side tab runs into it.
  const panel = new UiNode({ kind: 'settings-page', style: { display: 'flex', direction: 'column', gap: 4, padding: { left: 8, right: 8, top: 8, bottom: 8 }, width: uiFixed(PANEL.width), height: uiFixed(panelHeight), maxWidth: { mode: 'percent', fraction: 1 }, shrink: 1 },
    children: [heading, scroll],
    paint(element, { context, art }) {
      if (!art) return; const r = element.rect;
      paintUiSkin(context, art.skin.kit, 'card.paper.light', r);
      paintUiSideTabJoin(context, r, tabs.children.find(tab => tab.id === `settings.pages:tab:${selected}`), UI_GROUNDS.paper.face);
    } });
  const tabs = uiFlex({ id: 'settings.pages', direction: 'column', gap: 2, shrink: 0 });
  // The tab column matches the page's height; on short screens it scrolls too, so the window never does.
  // In touch mode, pin Back beneath the scrollable tab list so Back is never half-clipped on short landscape phones.
  const tabColumn = uiScrollArea({ width: uiFixed(tabWidth), height: touchMode ? 'grow' : uiFixed(panelHeight), shrink: touchMode ? 1 : 0, padding: 0 }, [tabs]);
  tabColumn.setProps({ touchScroll: true });
  let pinBack = touchMode;
  const backFooter = uiFlex({ direction: 'column', shrink: 0, width: uiFixed(tabWidth) });
  const sidebar = touchMode
    ? uiFlex({ direction: 'column', gap: 4, width: uiFixed(tabWidth), height: uiFixed(panelHeight), shrink: 0 }, [tabColumn, backFooter])
    : tabColumn;
  // Tabs are built once per glyph mode; their active state is live, so moving the selection keeps focus.
  // A swipe over non-interactive page text clears pointer focus. Let the modal
  // restore the active tab without scrolling the column back to Gameplay.
  const syncTabFocus = () => {
    if (touchMode) for (const tab of tabs.children) {
      tab.setProps({ skipAutoFocus: tab.id !== 'settings.pages:tab:' + selected }, false);
    }
  };
  const buildTabs = () => {
    for (const child of [...tabs.children]) child.dispose();
    for (const child of [...backFooter.children]) child.dispose();
    const back = uiMenuTab({ id: 'settings.back', label: 'Back', icon: 'left', standalone: true, active: false, width: compact ? 24 : tabWidth, height: tabHeight, iconOnly: compact, onPress: options.onBack });
    if (pinBack) {
      tabs.replaceChildren(UI_SETTINGS_TABS.map(id => uiMenuTab({ id: `settings.pages:tab:${id}`, label: TAB_FACES[id][0], icon: TAB_FACES[id][1], active: () => id === selected, width: compact ? 24 : tabWidth, height: tabHeight, iconOnly: compact, onPress: () => selectSettingsTab(id) })));
      backFooter.setStyle({ display: 'flex' });
      backFooter.replaceChildren([back]);
    } else {
      backFooter.setStyle({ display: 'none' });
      tabs.replaceChildren([...UI_SETTINGS_TABS.map(id => uiMenuTab({ id: `settings.pages:tab:${id}`, label: TAB_FACES[id][0], icon: TAB_FACES[id][1], active: () => id === selected, width: compact ? 24 : tabWidth, height: tabHeight, iconOnly: compact, onPress: () => selectSettingsTab(id) })),
        // Back sits at the foot of the column, level with the page's bottom edge.
        uiFlex({ height: uiFixed(Math.max(8, panelHeight - 7 * tabHeight - 7 * 2)) }, []), back]);
    }
    syncTabFocus();
  };
  // Up and Down on a focused tab move the selection and the focus through the column.
  Object.assign(tabs.hooks, { onKey: (event: { readonly key: string }) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return false;
    const index = UI_SETTINGS_TABS.indexOf(selected), next = UI_SETTINGS_TABS[(index + (event.key === 'ArrowUp' ? -1 : 1) + UI_SETTINGS_TABS.length) % UI_SETTINGS_TABS.length]!;
    selectSettingsTab(next); tabs.children.find(tab => tab.id === `settings.pages:tab:${next}`)?.requestFocus(); return true;
  } });
  const showPage = () => {
    for (const child of [...heading.children]) child.dispose();
    heading.append(uiHeading(selected === 'accessibility' ? 'Accessibility' : TAB_FACES[selected][0], { icon: TAB_FACES[selected][1] }));
    pageHost.replaceChildren([pages[selected]]); scroll.scroll.y = 0;
  };
  function selectSettingsTab(tab: UiSettingsTab): void {
    const changed = tab !== selected; selected = tab;
    if (changed) { options.onTab?.(selected); syncTabFocus(); showPage(); }
    for (const tab of tabs.children) tab.invalidate();
  }
  const frame = uiWindow({ id: 'game.settings', title: 'Settings', closeLabel: 'Close settings', onClose: options.onBack, layout: { direction: 'row', gap: 0, align: 'start' }, children: [sidebar, panel] });
  if (touchMode) frame.children.find(child => child.id === 'game.settings.close')?.setStyle({ width: uiFixed(32), height: uiFixed(32) });
  if (options.layout) frame.setStyle(options.layout);
  const updateSettings=(model:UiSettingsModel)=>{
    currentModel = model;
    touch.setStyle({ visible: options.onTouchPreferences !== undefined });
    swap.setProps({ value: model.touchPreferences?.swapped ?? false }, false);
    offset.setProps({ value: model.touchPreferences?.bottomOffset ?? 0 }, false);
    offsetValue.setProps({ text: String(model.touchPreferences?.bottomOffset ?? 0) });
    rendering.setStyle({ visible: options.onLightingMode !== undefined });
    lighting.parent?.setStyle({ visible: options.onLightingMode === undefined });
    const mode = model.lightingMode ?? 'classic', scale = model.worldScale ?? 'native';
    lightingMode.children[0]!.setProps({ value: mode, label: sentenceCase(mode) });
    worldScale.children[0]!.setProps({ value: scale, label: sentenceCase(scale) });
    cap.setProps({ value: model.presentationCap === '30hz' }, false);
    webgl.setProps({ value: model.experimentalWebGL === true }, false);
    fallback.setProps({ text: model.lightingFallbackReason ?? '' }).setStyle({ visible: Boolean(model.lightingFallbackReason) });
    const next = model.interfaceSize?.sizes ?? [];
    if (sizeHost.children.length === 0 || next.length !== sizes.length || next.some((size, n) => size !== sizes[n])) { sizes = next; buildSize(); }
    if (model.interfaceSize && sizeSlider && sizeSlider.props['held'] !== true) { sizeSlider.setProps({ value: sizePlace(sizes, model.interfaceSize.now) }, false); showSize(model.interfaceSize.now); }
    for(const [bus,control] of volumes){const value=model.audioVolumes[bus] ?? .35;control.slider.setProps({value},false);control.value.setProps({text:`${Math.round(value*100)}%`});control.mute.setProps({label:value<=.001?'Unmute':'Mute',tone:value<=.001?'danger':'success'});control.mute.label=`${value<=.001?'Unmute':'Mute'} ${audioLabels[bus]}`;control.mute.invalidate();}
    const smooth = model.smoothLetters ?? DEFAULT_SMOOTH_LETTERS;
    smoothLetters.children[0]!.setProps({ value: smooth, label: sentenceCase(smooth) });
    music.setProps({value:model.audioBackground?.music??false},false);sounds.setProps({value:model.audioBackground?.sounds??false},false);const heads=model.overhead??DEFAULT_OVERHEAD;overhead.children[0]!.setProps({value:heads,label:OVERHEAD_LABELS[heads]});steering.setProps({value:model.shipSteering??false},false);flashes.setProps({value:model.reducedFlashes??false},false);motion.setProps({value:model.reducedMotion??false},false);twoBars.setProps({value:model.twoBars??false},false);unhurried.setProps({value:model.unhurriedAnswers??false},false);
    display.setProps({text:`Display mode: ${model.fullscreen?'fullscreen':'windowed'}`, ink: UI_SETTINGS_INKS.label});
    const value=model.lightingModel??'classic';lighting.children[0]!.setProps({value,label:value==='classic'?'Classic':'Unified V2'});
  };
  const setSettingsViewport = (viewportWidth: number, viewportHeight: number) => {
    // 8px viewport margin, 48px of window chrome and ribbon.
    const height = uiFixed(Math.max(96, Math.min(panelHeight, Math.floor(viewportHeight) - 56)));
    panel.setStyle({ height });
    if (touchMode) sidebar.setStyle({ height });
    else tabColumn.setStyle({ height });
    const narrow = !touchMode && viewportWidth < 420;
    const nextPinBack = touchMode && viewportHeight >= 240;
    if (narrow !== compact || nextPinBack !== pinBack) {
      compact = narrow;
      pinBack = nextPinBack;
      if (!touchMode) tabColumn.setStyle({ width: uiFixed(compact ? 24 : TAB_WIDTH) });
      buildTabs();
    }
    // The page narrows with the viewport: 8px margins, the tab column, its gap and the window chrome.
    panel.setStyle({ width: uiFixed(Math.max(160, Math.min(PANEL.width, Math.floor(viewportWidth) - (compact ? 24 : tabWidth) - 8 - (touchMode ? 64 : 44)))) });
  };
  buildTabs(); showPage(); updateSettings(options.model);
  return Object.defineProperty(Object.assign(frame,{updateSettings,setSettingsViewport,nextOverhead(){options.onOverhead(nextOverheadMode(currentModel.overhead??DEFAULT_OVERHEAD));},selectSettingsTab}),'selectedTab',{get:()=>selected}) as unknown as UiSettingsElement;
}
