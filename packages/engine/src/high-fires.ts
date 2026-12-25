/**
 * Fires high on a tall building. Content gives a thing one light, near its foot; a beacon on the roof needs its own.
 * They are kept here and not in the content, where a light that hangs this high counts for every map of the world
 * (chunkMapRecordsReach). Only a map that has the building pays for them (mapRecordsExtent).
 */
export interface HighFires {
  /** Pixels from the foot point of the drawing, and how far each fire shines in tiles. */
  readonly lights: readonly (readonly [x: number, y: number, radiusTiles: number])[];
}
const HIGH_FIRES: Readonly<Record<string, HighFires>> = {
  // The Farmers' Union hall: cart gateway, right door and window, left window and slate, and the seed loft hatch.
  building_farmers_union_hall: { lights: [[0, -14, 5], [44, -14, 3], [-52, -14, 3], [0, -54, 2.5]] },
  // The Ashguard hall: door, the two windows beside it, left wing, stall, the high windows of the tower and the fire on its roof.
  building_ashguard_hall: { lights: [[0, -14, 4], [-28, -22, 2.5], [28, -22, 2.5], [-74, -20, 3], [63, -20, 3.5], [63, -86, 2.5], [61, -148, 6]] },
  // The sunken court: its door, the four in their niches and the two lamps in the wall.
  building_sunken_court: { lights: [[0, -116, 4], [-28, -114, 2.5], [28, -114, 2.5], [-58, -114, 2.5], [58, -114, 2.5], [-88, -132, 2.5], [88, -132, 2.5]] },
  // The wood lodge: the two lanterns at its door, the window of the gable, the left window and the open bay; and the lamp of the lookout.
  building_wood_lodge: { lights: [[-1, -26, 4], [-31, -26, 4], [-16, -64, 2.5], [-48, -28, 2.5], [44, -30, 3.5]] },
  building_wood_lodge_lookout: { lights: [[17, -94, 4]] },
  // The two gate posts of the training ring.
  prop_ashguard_ring_1: { lights: [[-27, -20, 3], [27, -20, 3]] },
  // The round library, the glass house, the two sides of the porch, the stair windows, the lookout and the ring of light.
  building_star_tower: { lights: [[-110, -28, 5], [127, -40, 6], [-46, -28, 3], [66, -28, 3], [8, -130, 4], [8, -208, 5]] },
  prop_cinder_founders_keep: { lights: [[0, -240, 6], [-118, -180, 3], [118, -180, 3]] },
};
export const highFires = (assetName: string): HighFires['lights'] => Object.hasOwn(HIGH_FIRES, assetName) ? HIGH_FIRES[assetName]!.lights : [];
