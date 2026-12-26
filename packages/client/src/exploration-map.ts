import type { Exploration } from './exploration.js';
import { BIOME_COLORS, SURVIVAL_BIOMES } from '@orchard/engine/terrain-sampling';
import type { MapRegion } from '@orchard/sim';
import type { UiFieldMapModel, UiFieldMapName } from '@orchard/ui/game';
import { chartNames } from './exploration-map-names.js';

/** The two instruments of the round map (UI-D6), and the dark lens that shows how well one is hidden. */
export function mapInstruments(rows: Iterable<{ itemKind: string; quantity: number }>): { readonly compass: boolean; readonly fieldMap: boolean; readonly smokedGlass: boolean } {
  let compass = false, fieldMap = false, smokedGlass = false;
  for (const { itemKind, quantity } of rows) if (quantity > 0) { compass ||= itemKind === 'compass'; fieldMap ||= itemKind === 'field_map'; smokedGlass ||= itemKind === 'smoked_glass'; }
  return { compass, fieldMap, smokedGlass };
}

/** The value of a cell with sea water in it. */
const SEA = 1 + SURVIVAL_BIOMES.indexOf('water'), WATERS = new Set(SURVIVAL_BIOMES.flatMap((biome, index) => biome.includes('water') ? [index + 1] : []));
const ROOF = 254, WALL = 255, INK = 0x4a2a22, PAPER = 0xf0d8a0;
const mix = (from: number, to: number, share: number): number => {
  const one = (shift: number): number => Math.round((from >> shift & 255) * (1 - share) + (to >> shift & 255) * share) << shift; return one(16) | one(8) | one(0);
};
/** Colours of the land as a painter lays them on paper, with a lighter and a darker one of each for the grain. */
const PAINT: readonly (readonly [number, number, number])[] = Array.from({ length: 256 }, (_, value) => {
  const plain = value === ROOF ? 0xb45032 : value === WALL ? 0xffd592 : mix(parseInt((BIOME_COLORS[value - 1] ?? '#000000').slice(1), 16), PAPER, .16);
  return [plain, mix(plain, PAPER, .08), mix(plain, INK, .07)];
});
const COAST = PAINT.map(([plain]) => mix(plain, INK, .55)), SHALLOW = PAINT.map(([plain]) => mix(plain, 0xffffff, .34));

/** Only the remembered atlas is available here. Panning cannot ask the world for another region or reveal an actor, resource
 * update or unseen biome. The sea gets a pale rim and the land an inked shore, but only between two places one has seen. */
export function chartPixels(cells: Uint8Array, pixels: Uint8ClampedArray, width = cells.length): number {
  let known = 0;
  const shore = (at: number, x: number, water: boolean): boolean => {
    for (const next of [x > 0 ? at - 1 : -1, x < width - 1 ? at + 1 : -1, at - width, at + width]) {
      const value = cells[next] ?? 0; if (value !== 0 && WATERS.has(value) !== water) return true;
    }
    return false;
  };
  for (let at = 0; at < cells.length; at++) {
    const value = cells[at]!, paint = PAINT[value]; if (value === 0 || paint === undefined || value > BIOME_COLORS.length && value < ROOF) continue;
    known++;
    const x = at % width, y = (at - x) / width, water = WATERS.has(value), house = value >= ROOF, grain = (x * 7 + y * 13 + (x * y >> 2)) % 11;
    const rgb = !house && shore(at, x, water) ? value === SEA ? SHALLOW[value]! : water ? paint[0] : COAST[value]! : paint[house ? 0 : grain === 0 ? 1 : grain === 5 ? 2 : 0]!;
    pixels[4 * at] = rgb >> 16; pixels[4 * at + 1] = rgb >> 8 & 255; pixels[4 * at + 2] = rgb & 255; pixels[4 * at + 3] = 255;
  }
  return known;
}

/** The big map of one memory. It is drawn again only when somebody has seen something new. */
export class FieldChart {
  private readonly sheet = document.createElement('canvas');
  private version = -1; private charted = 0; private names: readonly UiFieldMapName[] = [];
  constructor(readonly memory: Exploration, private readonly regions: () => readonly MapRegion[]) {}
  model(x: number, y: number): UiFieldMapModel {
    const { memory, sheet } = this;
    if (this.version !== memory.revision) {
      sheet.width = memory.width; sheet.height = memory.height;
      const ink = sheet.getContext('2d')!, page = ink.createImageData(sheet.width, sheet.height);
      this.charted = chartPixels(memory.cells, page.data, memory.width) / memory.cells.length; ink.putImageData(page, 0, 0);
      this.names = chartNames(this.regions(), memory.cells, memory.width); this.version = memory.revision;
    }
    return { width: memory.width, height: memory.height, sheet, names: this.names, player: { x, y }, charted: this.charted };
  }
}
