/** Native 16 px floor and furniture review sheets. Run from the repository root. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  hearthInteriorNativePlacements,
  hearthFurniturePresentationAnchor,
} from "../packages/sim/src/index.js";
import {
  blendPixel,
  encodePng,
  hexToRgba,
} from "../packages/tools/src/assets/png.js";
import { harbourHomes } from "./harbour-homes.js";
const { interiors, inventory, registry } = harbourHomes();
const out = process.argv[2] ?? "output/housing";
mkdirSync(out, { recursive: true });
const width = 512;
type Art = {
  frames: Record<string, string[][]>;
  anchor: [number, number];
  sourcePalette: Record<string, string>;
};
const cache = new Map<string, Art>();
for (const i of interiors) {
  if (!inventory.some((a) => a.site === i.kind)) continue;
  const pixels = new Uint8Array(width * width * 4);
  function stamp(asset: string, x: number, y: number) {
    const tile = asset.startsWith("tile_");
    const path =
      "packages/assets/" +
      (tile ? "tiles/" : "props/") +
      asset +
      (tile ? ".tile" : ".sprite") +
      ".json";
    const art: Art = cache.get(asset) ?? JSON.parse(readFileSync(path, "utf8"));
    cache.set(asset, art);
    (art.frames.base ?? Object.values(art.frames)[0]!)[0]!.forEach(
      (line, row) =>
        [...line].forEach((key, col) => {
          if (key !== ".")
            blendPixel(
              pixels,
              width,
              x - art.anchor[0] + col,
              y - art.anchor[1] + row,
              hexToRgba(art.sourcePalette[key]!),
            );
        }),
    );
  }
  const floor = (x: number, y: number) =>
    i.rooms.some(([l, t, r, b]) => x >= l && x <= r && y >= t && y <= b);
  for (let y = 0; y < i.sizeTiles; y++)
    for (let x = 0; x < i.sizeTiles; x++) {
      if (floor(x, y)) stamp("tile_cf_wood_floor", 16 * x + 8, 16 * y + 15);
      else if (floor(x, y + 1))
        stamp("tile_cf_interior_wall", 16 * x + 8, 16 * y + 15);
    }
  const placements = hearthInteriorNativePlacements(registry, i);
  const layer = (id: string) =>
    ({ floor: 0, wall: 1, standing: 2, tabletop: 3 })[
      placements.find((p) => p.id === id)?.shape.layer ?? "standing"
    ];
  for (const f of [...i.furniture].sort(
    (a, b) => layer(a.id) - layer(b.id) || a.tileY - b.tileY,
  )) {
    const p = placements.find((p) => p.id === f.id);
    const anchor = p
      ? hearthFurniturePresentationAnchor(p, placements)!
      : { x: f.tileX * 16 + 8, y: f.tileY * 16 };
    stamp(
      registry.objects.get(f.definitionId)!.components.sprite!.asset,
      anchor.x,
      anchor.y - 1,
    );
  }
  writeFileSync(join(out, i.kind + ".png"), encodePng(width, width, pixels));
}
