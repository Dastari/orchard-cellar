/** Trial farms for the review pictures and measurements of the miniature farms: land tiles, 0 to 31 each way. */
import type { FarmSnapshotThing } from '../packages/sim/src/farm-snapshot.js';
type Put = (look: string, x: number, y: number) => void;
function farm(lay: (put: Put, field: (x: number, y: number, w: number, h: number, crop: string | null, stage?: number) => void, pen: (x: number, y: number, w: number, h: number, gateX: number) => void) => void): FarmSnapshotThing[] {
  const things: FarmSnapshotThing[] = [], put: Put = (look, x, y) => { things.push({ look, x, y }); };
  lay(put, (x, y, w, h, crop, stage = 3) => { for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) { put('soil', x + i, y + j); if (crop !== null) put(`crop:${crop}/${stage}`, x + i, y + j); } },
    (x, y, w, h, gateX) => { for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) if (j === 0 || i === 0 || j === h - 1 || i === w - 1) put(j === h - 1 && i === gateX ? 'object:fence_gate' : 'object:fence', x + i, y + j); });
  return things;
}
const orchard = (put: Put, x: number, y: number, kinds: readonly string[], columns: number, dx = 4, dy = 5) => kinds.forEach((kind, i) => put(`resource:${kind}/mature`, x + i % columns * dx, y + Math.floor(i / columns) * dy));
export const SAMPLE_FARMS = {
  new: farm((put, field) => {
    orchard(put, 4, 7, ['tree_oak', 'tree_spruce'], 1, 0, 9); orchard(put, 27, 8, ['tree_spruce', 'tree_oak', 'tree_birch'], 1, 0, 9);
    field(6, 23, 5, 2, 'carrot', 1); put('object:chest', 20, 9); put('object:campfire', 12, 11);
  }),
  modest: farm((put, field) => {
    put('object:coop', 26, 12); put('object:shed', 6, 8); put('object:chest', 10, 8); put('object:workbench', 11, 11);
    field(3, 15, 9, 3, 'cabbage'); field(3, 19, 9, 3, 'carrot'); field(3, 24, 9, 3, 'wheat', 2);
    orchard(put, 22, 20, ['tree_apple', 'tree_apple', 'tree_peach', 'tree_cherry'], 2, 5, 6); put('object:standing_torch', 13, 26); put('object:standing_torch', 19, 26);
  }),
  rich: farm((put, field, pen) => {
    put('object:barn', 25, 7); put('object:silo', 30, 7); put('object:greenhouse', 5, 7); put('object:coop', 25, 13);
    orchard(put, 3, 14, ['tree_apple', 'tree_peach', 'tree_cherry', 'tree_pear', 'tree_apple', 'tree_cherry'], 3, 4, 5);
    field(2, 21, 11, 2, 'tomato'); field(2, 23, 11, 2, 'cabbage'); field(2, 25, 11, 2, 'wheat'); field(2, 27, 11, 2, 'pumpkin');
    put('object:furnace', 19, 17); put('object:anvil', 21, 17); put('object:workbench', 19, 20); put('object:fruit_press', 22, 20); put('object:barrel', 24, 17); put('object:chest', 26, 17); put('object:chest', 27, 17);
    for (let x = 20; x < 29; x += 1) put('machine:belt_straight/east', x, 22);
    put('machine:mill/east', 19, 22); put('machine:press/east', 29, 22); put('object:standing_torch', 14, 27); put('object:standing_torch', 18, 27);
    pen(20, 25, 9, 5, 4); put('object:willow_farm_hay_bale', 22, 27);
  }),
} as const;
/** The tent every farm has, the path to the gate and the fence round the land. */
export const TENT = { x: 16, y: 7 } as const, GATE_X = 16;
