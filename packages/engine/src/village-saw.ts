/**
 * The sawmill of Willowharbour. Its wheel hangs in the river and turns with it, day and night. The shaft and the saw stand still until
 * somebody works at the saw: one question for all of these pieces, so that they never disagree. Whose place it is, says the content (`home` of `npc:`).
 */
export const VILLAGE_SAW = {
  /** Where the planks come out, and where whoever works here stands. */
  workplace: { spaceId: 0, tileX: 148, tileY: 393 },
  parts: [
    { asset: 'scenery_village_shaft', tileX: 143, tileY: 393 },
    { asset: 'scenery_village_shaft', tileX: 144, tileY: 393 },
    { asset: 'scenery_village_sawmill', tileX: 146, tileY: 393 },
  ],
  /** The picture of a piece at rest. A piece without one stops at the first picture of its movement. */
  resting: 'idle',
} as const;

export const isSawPart = (assetName: string, tileX: number, tileY: number): boolean =>
  VILLAGE_SAW.parts.some(part => part.asset === assetName && part.tileX === tileX && part.tileY === tileY);
