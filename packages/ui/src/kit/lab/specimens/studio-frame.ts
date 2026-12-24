import { selectAtlasFrame } from '../../../sprite.js';
import { uiFixed } from '../../layout/box.js';
import type { UiLabSpecimen } from '../registry.js';

/** The frame every Studio tool stands in: a strip on top, the jobs on the left, a shelf at the foot, and the thing being made in the middle. */
export const studioFrameSpecimen: UiLabSpecimen = {
  id: 'studio-frame', title: 'Studio frame', district: 'playground', size: { width: 560, height: 320 }, matrix: { job: ['ground', 'regions', 'check'] },
  build(ui, props, mock) {
    const { studio } = ui, job = String(props['job'] ?? 'ground'), press = (id: string) => () => mock.activate(id);
    const ground = () => { const asset = mock.assets?.get('tile_cf_grass'), frame = asset && selectAtlasFrame(asset.metadata, 'base', 0); return asset && frame ? { image: asset.image, frame } : undefined; };
    const top = studio.band({ id: 'lab.studio.top', edge: 'top', layout: { width: 'grow', height: uiFixed(26), direction: 'row', align: 'center', gap: 4, padding: { left: 4, right: 4 } }, children: [
      studio.word({ id: 'lab.studio.start', label: 'Start', bold: true, onPress: press('start') }), studio.find({ id: 'lab.studio.find', label: 'Find or do anything', keys: 'Ctrl K', layout: { width: 'grow' }, onPress: press('find') }),
      studio.word({ id: 'lab.studio.undo', label: 'Undo river', picture: { glyph: 'undo' }, onPress: press('undo') }) ] });
    const jobs = studio.band({ id: 'lab.studio.jobs', edge: 'left', layout: { width: uiFixed(80), height: 'grow', gap: 2, padding: 2 }, children: [
      studio.job({ id: 'lab.studio.look', label: 'Look', picture: { glyph: 'hand' }, onPress: press('look') }), studio.job({ id: 'lab.studio.ground', label: 'Ground', picture: ground, chosen: job === 'ground', onPress: press('ground') }),
      studio.job({ id: 'lab.studio.regions', label: 'Regions', picture: { glyph: 'regions' }, chosen: job === 'regions', onPress: press('regions') }),
      studio.job({ id: 'lab.studio.check', label: 'Check', picture: { icon: 'check' }, chosen: job === 'check', mark: { text: '2', tone: 'needs' }, onPress: press('check') }) ] });
    const shelf = studio.band({ id: 'lab.studio.shelf', edge: 'bottom', layout: { width: 'grow', height: uiFixed(50), direction: 'row', gap: 2, padding: { left: 6, top: 4 } }, children: [
      studio.choice({ id: 'lab.studio.meadow', label: 'Meadow', picture: ground, chosen: true, favourite: true, onPress: press('meadow') }), studio.choice({ id: 'lab.studio.waiting', label: 'Waiting', picture: () => undefined, onPress: press('waiting') }), studio.gap(),
      studio.hand({ id: 'lab.studio.brush', label: 'Brush', picture: { glyph: 'brush' }, chosen: true, onPress: press('brush') }), studio.hand({ id: 'lab.studio.fill', label: 'Fill', picture: { glyph: 'fill' }, onPress: press('fill') }), studio.hand({ id: 'lab.studio.rub', label: 'Rub out', picture: { glyph: 'rub' }, onPress: press('rub') }) ] });
    // Names that lie over the thing being made, as on a map.
    let seen = { x: 0, y: 0, width: 0, height: 0 }; const names = () => job !== 'regions' ? [] : [{ text: 'North meadow', at: { x: seen.x + seen.width * .4, y: seen.y + seen.height * .6 }, chosen: true }, { text: 'The old quay', at: { x: seen.x + seen.width * .6, y: seen.y + seen.height * .85 } }];
    const stage = studio.stage({ id: 'lab.studio.stage', label: 'The thing being made', coordinateScale: 1, hand: { press: () => false, drag: () => undefined, release: () => undefined, cancel: () => undefined }, render: (_context, bounds) => { seen = { ...bounds }; }, names });
    const side = ui.flex({ width: uiFixed(150), gap: 4, padding: 4 }, [studio.row({ id: 'lab.studio.row', label: 'River', words: '45 tiles, North cliffs', picture: ground, after: 'Show', onPress: press('row') }), studio.card({ id: 'lab.studio.card', label: 'Oak', picture: ground, layout: { width: uiFixed(68), height: uiFixed(58) }, onPress: press('card') }), studio.day({ id: 'lab.studio.day', label: 'Their day', hours: { from: 8, to: 18, rest: 13 }, up: [6, 22], onChange: hours => mock.activate(`day.${hours.from}.${hours.to}`) }),
      ui.flex({ direction: 'row', gap: 2 }, [studio.swatch({ id: 'lab.studio.red', label: 'Red', inks: ['#7c1830', '#b52a36', '#f56c55'], chosen: true, onPress: press('red') }), studio.swatch({ id: 'lab.studio.blue', label: 'Blue', inks: ['#1d2f6a', '#2f55a8', '#6fa0e8'], onPress: press('blue') })]), studio.quiet('Live now: map 2')]);
    const note = studio.note({ id: 'lab.studio.note', state: 'needs', width: 220, title: 'This place is not right yet', words: 'A ledge needs two tiles.', actions: [ui.button({ id: 'lab.studio.mend', label: 'Make it wider', size: 'sm', tone: 'success', onPress: press('mend') })] });
    return ui.flex({ width: 'grow', height: 'grow' }, [top, ui.flex({ direction: 'row', width: 'grow', height: 'grow' }, [jobs, ui.flex({ width: 'grow', height: 'grow' }, [ui.flex({ direction: 'row', width: 'grow', height: 'grow' }, [ui.stack({ width: 'grow', height: 'grow' }, [stage, note]), side]), shelf])])]);
  },
};
