import type { MapPrefabDocumentV2 } from "../packages/sim/src/index.js";

const torch = "prop_cf_standing_torch";

// Pairs mark both landings of each change in elevation. Leave the entire
// three-tile walking lane clear, including at the turn onto the low shelf.
const stairs = [
  [652, 198],
  [767, 151],
  [706, 134],
] as const;
export function dressCinderwakeSummit(
  put: (name: string, x: number, y: number, frame?: number) => void,
  prefabs: MapPrefabDocumentV2[],
  assets: Map<string, MapPrefabDocumentV2>,
  bridges: readonly (readonly [number, number, number])[],
) {
  // Keep the original twin portals visible. The glass follows the exact
  // tower panes, sorted one row in front with a compensating 16px anchor.
  put("prop_cf_cinder_fort_wing", 715, 100, 0);
  put("prop_cf_cinder_fort_wing", 727, 100, 1);
  put("prop_cf_cinder_fort_glass", 721, 101);

  // Reuse the released burn animation and its native point light without
  // importing the village prop's solid base into walkable ground.
  const source = prefabs.find((p) => p.id === "hearth-prop-cf-standing-torch");
  if (source) {
    const beacon = {
      ...source,
      id: "summit-route-torch",
      cells: [],
      collection: { id: "summit", label: "Summit", color: "#946555" },
      tags: ["authored.scenery"],
    };
    prefabs.push(beacon);
    assets.set(torch + ":0", beacon);
  }
  // Mark the boat, freight court and lower steps without occupying the ramp.
  for (const [x, y] of [
    [644, 209],
    [657, 206],
    [648, 213],
  ] as const)
    put(torch, x, y);
  for (const side of [-1, 1]) {
    for (const [x, y] of stairs) {
      put(torch, x + side * 2, y - 1);
      put(torch, x + side * 2, y + 2);
    }
    for (const [west, east, y] of bridges) {
      // The posts occupy the abutments. Put lights one tile farther inland.
      put(torch, west - 1, y + side);
      put(torch, east + 1, y + side);
    }
    for (const [offset, y] of [
      [2, 101],
      [5, 104],
      [2, 109],
      [2, 115],
      [3, 121],
    ] as const)
      put(torch, 721 + side * offset, y);
  }
}
