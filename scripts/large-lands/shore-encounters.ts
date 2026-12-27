// These are ordinary outdoor encounters. Keep their durable indices independent
// of array order and of the space's two-way packet connection.
type Watch = 'day_watch' | 'night_watch';
function pack(
  index: number,
  site: string,
  name: string,
  levels: [number, number],
  centre: [number, number, number],
  enemy: string,
  offsets: [number, number][],
  watch?: Watch,
) {
  const [tileX, tileY, elevation] = centre;
  return {
    place: 'place:shore_' + site,
    row: {
      id: 'encounter:shore_' + name,
      kind: 'encounter',
      schemaVersion: 1,
      spaceId: 1,
      runtimeIndex: index,
      runtimeId: 'shore-' + name.replaceAll('_', '-'),
      tileX,
      tileY,
      elevation,
      radiusTiles: 12,
      levels,
      activation: 'proximity',
      roles: watch ? [watch, 'off_road'] : ['off_road'],
      respawnDelayTicks: 6000,
      members: offsets.map(([dx, dy]) => ({ enemy: 'enemy:' + enemy, tileX: tileX + dx, tileY: tileY + dy })),
      // The normal projection adds any drops authored on the members.
      reward: { revision: 'shore-v1', combatExperience: offsets.length * 10, drops: [] },
    },
  };
}

// A call only carries within its own group. Leave hunting room between groups.
// A call only carries within its own group. Leave hunting room between groups.
export const packs = [
  pack(80, 'beacon_cove', 'crabs', [8, 9], [604, 1018, 0], 'shore_crab', [[0, 0], [2, 0], [-2, -1]]),
  pack(93, 'beacon_cove', 'west_crabs', [8, 9], [583, 1016, 0], 'shore_crab', [[0, 0], [2, 0]]),
  pack(94, 'beacon_cove', 'east_crabs', [8, 9], [621, 1013, 0], 'shore_crab', [[0, 0], [-2, 0], [-2, -2]]),
  pack(81, 'hedges', 'hedges', [8, 10], [554, 863, 0], 'moor_tusker', [[0, 0], [2, 0], [2, -2]]),
  pack(91, 'hedges', 'hedge_roots', [8, 10], [572, 856, 0], 'moor_tusker', [[0, 0], [-1, 2], [2, 0]]),
  pack(82, 'tin_downs', 'tin', [10, 12], [485, 941, 2], 'rogue_skeleton', [[0, 0], [-2, 0], [1, -2]], 'night_watch'),
  pack(95, 'tin_downs', 'cut', [10, 12], [495, 920, 2], 'rogue_skeleton', [[0, 0], [0, 2], [2, 1]], 'night_watch'),
  pack(96, 'tin_downs', 'pit', [10, 12], [507, 940, 2], 'rogue_skeleton', [[0, 0], [-2, 0], [-2, -2]], 'night_watch'),
  pack(83, 'tin_downs', 'workings', [10, 12], [469, 917, 2], 'moor_tusker', [[0, 0], [2, 1]]),
  pack(84, 'tower', 'watch', [11, 13], [730, 903, 2], 'rogue_skeleton', [[0, -1], [-2, -1], [0, 1]], 'night_watch'),
  pack(97, 'tower', 'patrol', [11, 13], [753, 921, 2], 'rogue_skeleton', [[0, 0], [0, 2], [-2, 0]], 'night_watch'),
  pack(85, 'clover', 'clover', [9, 11], [785, 851, 0], 'moor_tusker', [[-1, -1], [-3, 0], [-1, -3]]),
  pack(86, 'clover', 'bees', [9, 11], [804, 864, 0], 'angry_bees', [[0, 0], [2, -1], [-3, 1]], 'day_watch'),
  pack(87, 'boar_downs', 'herd', [12, 14], [839, 903, 2], 'moor_tusker', [[0, 0], [2, -1], [-3, 0]]),
  pack(88, 'boar_downs', 'boar', [12, 14], [829, 876, 2], 'old_boar', [[0, 0]]),
  pack(92, 'boar_downs', 'young_herd', [12, 14], [865, 906, 0], 'moor_tusker', [[0, 0], [-2, 1], [-2, -1]]),
  pack(89, 'edge', 'wolves', [12, 14], [899, 846, 0], 'moor_wolf', [[0, 0], [3, 3], [2, 5]]),
  pack(98, 'edge', 'lone_pair', [12, 14], [904, 866, 0], 'moor_wolf', [[0, -3], [1, -5]]),
  pack(90, 'edge', 'raiders', [12, 14], [887, 876, 0], 'road_swordhand', [[0, 0], [0, -2]], 'night_watch'),
];
export const encounters = packs.map(({ row }) => row);
