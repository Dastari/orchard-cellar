import { LAND_BELT_WIDEST, LAND_PARTS, LAND_TREES, type LandPaint, type LandPart, type LandUsual } from '@orchard/sim';
import { LAND_TABLE, USUAL_BELT, paintLandSquare } from '@orchard/terrain-painter';
import { ui, uiFixed, type UiElement, type UiStudioImage } from '@orchard/ui/studio';
import { mapImage } from '../map/editor-renderer.js';
import type { PaintSet } from './sets.js';

// Forest and heath are grounds of the green land. Use the painter's table for
// the other parts, including what to preserve from the land under the brush.
const lands = [
  ['meadow', 'Meadow', 'green', 'own'], ['forest', 'Forest', 'green', 'forest'], ['heath', 'Heath', 'green', 'heath'],
  ['snow', 'Snow', 'snow', 'own'], ['swamp', 'Swamp', 'swamp', 'own'], ['jungle', 'Jungle', 'jungle', 'own'],
  ['mushroom', 'Mushrooms', 'mushroom', 'own'], ['desert', 'Desert', 'desert', 'own'], ['ash', 'Ash land', 'volcanic', 'own'],
] as const;
const usual: Record<string, LandUsual> = Object.fromEntries(Object.entries(LAND_TABLE).map(([id, row]) => [id, {
  water: row.waters[0]![0], rock: row.rocks[0]!, belt: row.belt ?? USUAL_BELT,
  ...(row.woods[0] ? { wood: row.woods[0] } : {}), ...(row.looks ? { paths: row.looks } : {}),
}]));
const labels = { ground: 'Ground', path: 'Paths', water: 'Water', rock: 'Cliffs', wood: 'Woods' };
const familyName = (id: string) => id.replaceAll('_', ' ').replace(/^./u, first => first.toUpperCase());
const soil = (land: string, ground: string): Pick<LandPaint, 'biome' | 'surface'> => {
  if (land === 'desert') return { biome: 'desert', surface: 'sand' };
  if (land === 'volcanic') return { biome: 'volcanic_ash', surface: 'stone' };
  return { biome: ground === 'forest' ? 'forest' : ground === 'heath' ? 'highland' : 'meadow', surface: 'grass' };
};

export const LAND_SETS: readonly PaintSet[] = lands.filter(([, , land]) => !LAND_TABLE[land]?.draft).map(([id, name, land, ground]) => {
  // Desert has individual trees, even though it has no continuous forest texture.
  const woods = usual[land]!.wood || LAND_TREES[land]?.trees.length;
  const preset: LandPaint = { kind: 'land', land, ...soil(land, ground), usual, belt: usual[land]!.belt,
    parts: { ground, path: 'own', water: 'own', rock: 'own', ...(woods ? { wood: 'own' } : {}) } };
  return { id: 'land-' + id, name, words: name, job: 'ground', noun: name.toLowerCase(), lay: () => preset,
    sample: { id: 'land-' + id, view: { x: 0, y: 0, width: 4, height: 3 }, strokes: [{ lay: preset, tiles: [] }] } };
});

/** Nine swatches from one painted square. Do not make the frame paint a whole island for the shelf. */
let sheet: HTMLCanvasElement | undefined;
export function landPicture(id: string): UiStudioImage | undefined {
  const index = LAND_SETS.findIndex(set => set.id === id);
  if (index < 0) return;
  if (!sheet) {
    const grounds = lands.map(([, , land, ground]) => ground === 'own' ? LAND_TABLE[land]!.grounds[0]![0] : ground);
    const square = paintLandSquare({ x0: 0, y0: 0, ground: (x, y) => grounds[Math.min(2, Math.max(0, Math.floor(x / 5))) + 3 * Math.min(2, Math.max(0, Math.floor(y / 5)))]! });
    if (!square) return;
    sheet = mapImage(square.width, square.height, square.data);
  }
  return { image: sheet, frame: { x: (index % 3 * 5 + 1) * 32, y: (Math.floor(index / 3) * 5 + 1) * 32, width: 96, height: 96 }, density: 2 };
}

export class LandBrush {
  readonly enabled = new Set(LAND_PARTS);
  readonly choices = new Map<LandPart, string>();
  belt: number;
  open = true;
  picking: LandPart | null = null;
  constructor(readonly preset: LandPaint) {
    this.belt = preset.belt;
    for (const part of LAND_PARTS) {
      const choice = preset.parts[part];
      if (choice) this.choices.set(part, choice);
      else this.enabled.delete(part);
    }
  }
  settings(): LandPaint {
    const parts = Object.fromEntries([...this.enabled].map(part => [part, this.choices.get(part)!]));
    return { ...this.preset, ...soil(this.preset.land, parts.ground ?? 'own'), parts, belt: this.belt };
  }
  options(part: LandPart): readonly (readonly [string, string])[] {
    const row = LAND_TABLE[this.preset.land]!;
    switch (part) {
      case 'ground': return [['own', 'Natural mix'], ...row.grounds.map(([key, name]) => [key, name] as const)];
      case 'path': return [['own', 'Keep shape'], ...row.paths.map(([key, name]) => [key.split('.')[1]!, name] as const)];
      case 'water': return row.waters.filter(([key]) => key !== 'sea' && key !== 'lava').map(([key, label]) => [key, label]);
      case 'wood': return !row.woods.length && LAND_TREES[this.preset.land]?.trees.length
        ? [['own', 'Trees']] : row.woods.map(key => [key, familyName(key)]);
      case 'rock': return row.rocks.map(key => [key, familyName(key)]);
    }
  }
}

export function landPanel(brush: LandBrush, name: string, height: number, refresh: () => void): UiElement {
  const { studio } = ui, { picking } = brush;
  const close = () => { if (brush.picking) brush.picking = null; else brush.open = false; refresh(); };
  const row = (children: UiElement[]) => ui.flex({ direction: 'row', width: 'grow', gap: 4, align: 'center', shrink: 0 }, children);
  const options = picking ? brush.options(picking) : [];
  const parts = LAND_PARTS.map(part => {
    const entries = brush.options(part), value = brush.choices.get(part);
    const current = entries.find(([id]) => id === value) ?? entries[0];
    return row([
      ui.checkbox({ id: 'map.land.tick.' + part, label: labels[part], layout: { width: uiFixed(58) }, value: brush.enabled.has(part), disabled: !current, onChange: on => {
        if (on) brush.enabled.add(part); else brush.enabled.delete(part); refresh();
      } }),
      studio.word({ id: 'map.land.part.' + part, label: current?.[1] ?? 'Keep', after: entries.length > 1 ? 'v' : '', layout: { width: 'grow' },
        ...(entries.length > 1 ? { onPress: () => { brush.picking = part; refresh(); } } : {}) }),
    ]);
  });
  const children = picking ? options.map(([id, label], index) =>
    studio.word({ id: 'map.land.choose.' + id, label, chosen: (brush.choices.get(picking) === 'own' && !options.some(([key]) => key === 'own') ? index === 0 : brush.choices.get(picking) === id),
      onPress: () => { brush.choices.set(picking, id); brush.enabled.add(picking); close(); } })) : [
    studio.quiet(brush.enabled.size ? 'Paints all that is ticked' : 'Tick a part to paint it'), ...parts,
    ui.fact({ name: 'Meets other land', value: brush.belt ? `${brush.belt} tiles` : 'Hard edge' }),
    ui.slider({ id: 'map.land.belt', label: 'Meets other land', min: 0, max: LAND_BELT_WIDEST, step: 1, value: brush.belt,
      disabled: !brush.enabled.has('ground'), layout: { width: 'grow' }, onChange: value => { brush.belt = value; refresh(); } }),
    studio.quiet('Small details follow the ground.'),
  ];
  return ui.studio.pane({ id: 'map.land', title: picking ? labels[picking] : name, frame: 'glass', onClose: close,
    layout: { width: uiFixed(180), gap: 4 }, children: [
      ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(picking ? options.length * 24 : 194, Math.max(90, height - 175))) }, children),
    ] });
}
