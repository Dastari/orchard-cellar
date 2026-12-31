import { uiCard, uiFact, uiHeading } from '../../components/parts.js';
import { uiWindow } from '../../components/window.js';
import { UI_FRAME_STYLES, type UiFrameStyle } from '../../skin/frame-styles.js';
import { uiLabMachine, uiMachineSample, UI_MACHINE_SAMPLES } from '../machine-samples.js';
import type { UiLabSpecimen } from '../registry.js';

/** What each frame is for, as the window titles say it. */
const FRAMES: Readonly<Record<UiFrameStyle, readonly [title: string, use: string]>> = {
  window: ['Backpack', 'Bags, settings and shops'], workshop: ['Workbench', 'Machines and stations'], hearth: ['Campfire', 'Fire and food'],
  cellar: ['Fermentation Cask', 'Casks, vats and stills'], crate: ['Chest', 'Chests and stores'], book: ['Recipes', 'Recipes, character, quests and help'],
  notice: ['Orders', 'Orders, contracts and the town'], letter: ['Marlow', 'Talk, mail and story'], glass: ['Notice', 'Notices and names over the world'], arcane: ['The Cellar Delve', 'Runes, magic and portals'],
  pane: ['Publish', 'The tools of the editor'], war: ['Skills', 'The skills of combat'], forge: ['Skills', 'The skills of industry'],
};
/** One window in each of the approved frame styles, at the size and with the parts the game uses. */
export const windowFramesSpecimen: UiLabSpecimen = {
  id: 'window-frames', title: 'Window frame styles', district: 'frames', size: 'content', matrix: { frame: UI_FRAME_STYLES },
  build(ui, props, mock) {
    const frame = (props['frame'] ?? 'window') as UiFrameStyle, [title, use] = FRAMES[frame];
    return ui.flex({ width: 'grow', height: 'grow', justify: 'center', align: 'center' }, [uiWindow({ title, frame, onClose: () => mock.activate('close'), layout: { direction: 'column', gap: 6 }, children: [
      uiHeading('Used for', { icon: 'info' }), ui.text(use),
      uiCard({ title: 'Work', icon: 'hourglass', layout: { alignSelf: 'stretch' }, children: [
        uiFact({ icon: 'clock', name: 'Time left', value: '2:20' }), uiFact({ icon: 'warn', name: 'Fuel', value: 'Runs out first', tone: 'warn' }),
        ui.meter({ label: 'Work', variant: 'pill', value: props['empty'] ? 0 : .6, tone: 'success', layout: { width: 'grow' } })] }),
      ui.flex({ direction: 'row', gap: 4 }, [ui.button({ label: 'Take 4', icon: 'collect', tone: 'success', onPress: () => mock.activate('take') }), ui.button({ label: 'Load', icon: 'load', onPress: () => mock.activate('load') }),
        ui.button({ label: 'Quiet', tone: 'muted', onPress: () => mock.activate('quiet') }), ui.button({ label: 'Off', disabled: true, onPress: () => mock.activate('off') })]),
    ] })]);
  },
};
/** Every machine window in every state it can be in. */
export const machineWindowsSpecimen: UiLabSpecimen = {
  id: 'machine-windows', title: 'Machine windows', district: 'frames', size: 'content',
  matrix: { state: Object.entries(UI_MACHINE_SAMPLES).flatMap(([machine, states]) => Object.keys(states).map(state => `${machine}/${state}`)) },
  build(ui, props, mock) {
    const [machine, state] = String(props['state'] ?? 'furnace/working').split('/');
    return ui.flex({ width: 'grow', height: 'grow', justify: 'center', align: 'center' }, [uiLabMachine(mock, uiMachineSample(machine!, state))]);
  },
};
