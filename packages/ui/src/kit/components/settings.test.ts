import { expect, it, vi } from 'vitest';
import { UiRoot } from '../runtime/root.js';
import { uiTopModal } from '../runtime/layers.js';
import { uiSettings } from './settings.js';
import { interfaceSizeModel, MIN_UI_LOGICAL_HEIGHT, MIN_UI_LOGICAL_WIDTH } from '../../interface-size.js';

it('retains settings controls and routes volume, mute, background and lighting from all six pages',()=>{
  const onVolume=vi.fn(),onMute=vi.fn(),onBackground=vi.fn(),onOverhead=vi.fn(),onLighting=vi.fn();
  const model={audioVolumes:{master:.8,music:.7,sfx:.35},lightingModel:'classic' as const};
  const settings=uiSettings({model,onVolume,onMute,onBackground,onOverhead,onLighting,onBack:vi.fn(),layout:{zLayer:'modal'}});
  const root=new UiRoot({scale:1});root.resize(640,480);root.mount(settings);root.arrange();
  const find=(id:string)=>root.entries().find(e=>e.element.id===id)!.element;
  settings.nextOverhead();expect(onOverhead).toHaveBeenLastCalledWith('names');
  const heads=find('settings.overhead');root.focus.set(heads,'keyboard');root.key({key:'Enter'});root.arrange();root.focus.set(heads,'keyboard');root.key({key:'ArrowDown'});root.key({key:'ArrowDown'});root.key({key:'Enter'});expect(onOverhead).toHaveBeenLastCalledWith('off');
  settings.selectSettingsTab('audio');root.arrange();expect(settings.selectedTab).toBe('audio');
  for (const bus of ['ambience','interface']) {
    root.focus.set(find('settings.mute.' + bus),'keyboard');root.key({key:'Enter'});expect(onMute).toHaveBeenCalledWith(bus);
    expect(find('settings.volume.' + bus)).toBeDefined();
  }
  const slider=find('settings.volume.master');root.focus.set(slider,'keyboard');root.key({key:'ArrowRight'});expect(onVolume).toHaveBeenCalledWith('master',.81);
  root.focus.set(find('settings.mute.master'),'keyboard');root.key({key:'Enter'});expect(onMute).toHaveBeenCalledWith('master');
  root.focus.set(find('settings.background.sounds'),'keyboard');root.key({key:'Enter'});expect(onBackground).toHaveBeenCalledWith('sounds',true);
  settings.updateSettings({...model,audioVolumes:{...model.audioVolumes,master:0}});root.arrange();expect(find('settings.volume.master')).toBe(slider);expect(slider.props['value']).toBe(0);expect(find('settings.mute.master').props['label']).toBe('Unmute');
  settings.selectSettingsTab('video');root.arrange();const select=find('settings.lighting');root.focus.set(select,'keyboard');root.key({key:'Enter'});root.arrange();
  const popup=root.entries().find(e=>e.element.kind==='popover')!;expect(popup.layer).toBe('toast');expect(uiTopModal(root.entries())).toBe(settings);
  root.focus.set(select,'keyboard');root.key({key:'ArrowDown'});root.key({key:'Enter'});expect(onLighting).toHaveBeenCalledWith('unified');
  for(const tab of ['controls','interface','accessibility']as const){settings.selectSettingsTab(tab);root.arrange();expect(settings.selectedTab).toBe(tab);expect(root.entries().some(e=>e.element.kind==='button'&&e.element.disabled)).toBe(true);}
  root.dispose();
});

it('moves the selection and focus through the tab column with the arrow keys', () => {
  const settings = uiSettings({ model: { audioVolumes: { master: .8, music: .7, sfx: .35 } }, onVolume: vi.fn(), onMute: vi.fn(), onBackground: vi.fn(), onOverhead: vi.fn(), onLighting: vi.fn(), onBack: vi.fn() });
  const root = new UiRoot({ scale: 1 }); root.resize(640, 480); root.mount(settings); root.arrange();
  const tab = (id: string) => root.entries().find(e => e.element.id === `settings.pages:tab:${id}`)!.element;
  const audio = tab('audio'); root.focus.set(audio, 'keyboard'); root.key({ key: 'Enter' }); root.arrange();
  expect(settings.selectedTab).toBe('audio'); expect(root.focus.current).toBe(audio);
  root.key({ key: 'ArrowDown' }); root.arrange();
  expect(settings.selectedTab).toBe('interface'); expect(root.focus.current).toBe(tab('interface')); expect(tab('interface').props['selected']).toBe(true);
  root.key({ key: 'ArrowUp' }); root.key({ key: 'ArrowUp' }); root.arrange();
  expect(settings.selectedTab).toBe('video'); expect(root.focus.current).toBe(tab('video'));
  root.dispose();
});

const owner = { width: 4096, height: 1464, dpr: 1.25 };
function sized(model: Partial<Parameters<typeof uiSettings>[0]['model']> = {}, width = 640, height = 480) {
  const onInterfaceSize = vi.fn<(size: number | null) => void>(), all = { audioVolumes: { master: .8, music: .7, sfx: .35 }, interfaceSize: interfaceSizeModel(owner, null), ...model };
  const settings = uiSettings({ model: all, tab: 'video', onVolume: vi.fn(), onMute: vi.fn(), onBackground: vi.fn(), onOverhead: vi.fn(), onLighting: vi.fn(), onBack: vi.fn(), onInterfaceSize });
  const root = new UiRoot({ scale: 1 }); root.resize(width, height); root.mount(settings); settings.setSettingsViewport(width, height); root.arrange();
  const find = (id: string) => root.entries().find(entry => entry.element.id === id)?.element;
  return { root, settings, find, onInterfaceSize, show: (size: number | null) => { settings.updateSettings({ ...all, interfaceSize: interfaceSizeModel(owner, size) }); root.arrange(); }, words: () => root.entries().map(entry => String(entry.element.props['text'] ?? '')) };
}

it('sets the size of the interface with keys, in steps, and goes back to Auto', () => {
  const { root, find, onInterfaceSize, show, words } = sized(), slider = find('settings.interface-size')!;
  // Auto on a 125% display picks 2.4 (3 screen pixels per logical pixel, index 2 in [.8, 1.6, 2.4, 3.2, 4.8]).
  expect(slider.props['value']).toBe(2); expect(words()).toContain('120%');
  root.focus.set(slider, 'keyboard'); root.key({ key: 'ArrowRight' }); expect(onInterfaceSize).toHaveBeenLastCalledWith(3.2);
  show(2.4); expect(find('settings.interface-size')).toBe(slider); expect(words()).toContain('120%');
  root.key({ key: 'Home' }); expect(onInterfaceSize).toHaveBeenLastCalledWith(.8);
  root.focus.set(find('settings.interface-size.auto')!, 'keyboard'); root.key({ key: 'Enter' }); expect(onInterfaceSize).toHaveBeenLastCalledWith(null);
  root.dispose();
});

it('changes the size only when the slider is let go, and not at all when the hand is taken away', () => {
  const { root, find, onInterfaceSize, show, words } = sized(), slider = find('settings.interface-size')!, { x, y, width, height } = slider.rect;
  const at = (type: 'down' | 'move' | 'up' | 'cancel', part: number) => root.pointer({ type, point: { x: x + 8 + (width - 16) * part, y: y + height / 2 }, pointerId: 1, button: 0 });
  at('down', .5); at('move', 1); show(null);
  expect(onInterfaceSize).not.toHaveBeenCalled(); expect(slider.props['value']).toBe(4); expect(words()).toContain('240%');
  at('up', 1); expect(onInterfaceSize).toHaveBeenCalledOnce(); expect(onInterfaceSize).toHaveBeenCalledWith(4.8);
  show(4.8); at('down', 0); at('cancel', 0); show(4.8); expect(onInterfaceSize).toHaveBeenCalledOnce(); expect(slider.props['value']).toBe(4);
  root.dispose();
});

it('has the slider and Auto inside the smallest window a size may leave, and says so when only one size fits', () => {
  for (const touchControls of [false, true]) {
    const { root, find } = sized({ touchControls }, MIN_UI_LOGICAL_WIDTH, MIN_UI_LOGICAL_HEIGHT);
    for (const id of ['settings.interface-size', 'settings.interface-size.auto', 'settings.back']) {
      const { rect, clip } = root.entries().find(entry => entry.element.id === id)!.element;
      expect(rect.x, id).toBeGreaterThanOrEqual(0); expect(rect.x + rect.width, id).toBeLessThanOrEqual(MIN_UI_LOGICAL_WIDTH); expect(rect.y + rect.height, id).toBeLessThanOrEqual(MIN_UI_LOGICAL_HEIGHT); expect(clip.height, id).toBeGreaterThan(8);
    }
    expect(find('settings.interface-size')!.rect.width).toBeGreaterThan(50); root.dispose();
  }
  const { root, find } = sized({ interfaceSize: interfaceSizeModel({ width: 390, height: 763, dpr: 3, touch: true }, null) });
  expect(find('settings.interface-size')).toBeUndefined(); expect(root.entries().some(entry => entry.element.label === 'Auto')).toBe(true); root.dispose();
});

it('offers the trial of the new ship steering, off until the player turns it on',()=>{
  const onShipSteering=vi.fn(),audioVolumes={master:.8,music:.7,sfx:.35},settings=uiSettings({model:{audioVolumes},onVolume:vi.fn(),onMute:vi.fn(),onBackground:vi.fn(),onOverhead:vi.fn(),onLighting:vi.fn(),onBack:vi.fn(),onShipSteering,layout:{zLayer:'modal'}});
  const root=new UiRoot({scale:1});root.resize(640,480);root.mount(settings);root.arrange();
  const line=root.entries().find(e=>e.element.id==='settings.ship-steering')!.element;
  expect(line.props['value']).toBe(false);
  root.focus.set(line,'keyboard');root.key({key:'Enter'});expect(onShipSteering).toHaveBeenCalledWith(true);
  settings.updateSettings({audioVolumes,shipSteering:true});expect(line.props['value']).toBe(true);
});

it('offers Smooth letters (Off, Light, Full) under Interface, defaulting to Full with a sample line', () => {
  const onSmoothLetters = vi.fn();
  const audioVolumes = { master: .8, music: .7, sfx: .35 };
  const settings = uiSettings({ model: { audioVolumes }, tab: 'interface', onVolume: vi.fn(), onMute: vi.fn(), onBackground: vi.fn(), onOverhead: vi.fn(), onLighting: vi.fn(), onSmoothLetters, onBack: vi.fn() });
  const root = new UiRoot({ scale: 1 }); root.resize(640, 480); root.mount(settings); root.arrange();
  const find = (id: string) => root.entries().find(e => e.element.id === id)!.element;
  const select = find('settings.smooth-letters');
  expect(select.props['value']).toBe('full');
  expect(select.props['label']).toBe('Full');
  expect(find('settings.smooth-letters.sample').props['text']).toBeTruthy();
  // Select Off via keyboard
  root.focus.set(select, 'keyboard'); root.key({ key: 'Enter' }); root.arrange();
  root.key({ key: 'Home' }); root.key({ key: 'Enter' }); root.arrange();
  expect(onSmoothLetters).toHaveBeenLastCalledWith('off');
  // Select Light via keyboard
  root.focus.set(select, 'keyboard'); root.key({ key: 'ArrowDown' }); root.arrange();
  root.key({ key: 'ArrowDown' }); root.key({ key: 'Enter' }); root.arrange();
  expect(onSmoothLetters).toHaveBeenLastCalledWith('light');
  settings.updateSettings({ audioVolumes, smoothLetters: 'light' }); root.arrange();
  expect(select.props['value']).toBe('light'); expect(select.props['label']).toBe('Light');
  root.dispose();
});
