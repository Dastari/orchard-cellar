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
  prop_cinder_founders_keep: { lights: [[0, -240, 6], [-118, -180, 3], [118, -180, 3]] },
};
export const highFires = (assetName: string): HighFires['lights'] => Object.hasOwn(HIGH_FIRES, assetName) ? HIGH_FIRES[assetName]!.lights : [];
