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
    { asset: 'scenery_village_sawbench', tileX: 150, tileY: 391 },
  ],
  /** The picture of a piece at rest. A piece without one stops at the first picture of its movement. */
  resting: 'idle',
} as const;

export const isSawPart = (assetName: string, tileX: number, tileY: number): boolean =>
  VILLAGE_SAW.parts.some(part => part.asset === assetName && part.tileX === tileX && part.tileY === tileY);

/** No resident works at these outdoor machines. The shop counters are separate posts.
 * Leave wind and water turning, with their machinery disengaged. */
const unattended = [
  ['sawbench', 168, 411],
  ['steam_engine', 183, 411], ['shaft', 184, 411], ['trip_hammer', 186, 411],
  ['lathe', 171, 420],
  ['net_winch', 210, 391],
  ['millstone', 144, 444], ['shaft', 145, 444],
] as const;

export const isUnattendedMachine = (assetName: string, tileX: number, tileY: number): boolean =>
  unattended.some(([name, x, y]) => tileX === x && tileY === y && assetName === 'scenery_village_' + name);
