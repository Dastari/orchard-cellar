/** Token file: tints for map viewport overlays (targets, crops, markers).
 * These colour spatial content only. Kit chrome takes its colour from kit
 * tones, never from here. Colour literals are allowed only in token and
 * content files (see `eslint.config.js`, orchard-ui-kit/no-colour-literals). */
export const MAP_SPATIAL_COLOURS = Object.freeze({
  livePlaceable: '#df9bc7',
  liveChest: '#d7a668',
  liveHomestead: '#f0c777',
  liveResource: '#72c77a',
  liveEnemy: '#dc7777',
  liveWildlife: '#a7a7d9',
  liveNpc: '#f1b34b',
  offlinePlayer: '#77838d',
  onlinePlayer: '#64b7e8',

  resizeCrop: 'rgba(154, 49, 42, 0.48)',
  targetWaiting: 'rgba(239, 188, 83, 0.28)',
  targetReady: 'rgba(104, 187, 114, 0.34)',
  targetNpc: 'rgba(241, 179, 75, 0.34)',
  planValid: '#b9f6bd',
  planInvalid: '#ff8f82',
  grid: 'rgba(255, 255, 255, 0.52)',
  disabledMarker: 'rgba(110, 110, 110, 0.62)',
  selectedMarker: '#ffffff',
  outside: '#000000',
  landmark: '#f3d37a',
  authoredObject: '#8ad7dd',
  liveSelectionMask: 'rgba(255,206,82,0.48)',
});

/** Colours that new regions of the map take in turn. Each region keeps its own in the map. */
export const REGION_COLOURS: readonly string[] = Object.freeze(['#f2c14e', '#5fc4d6', '#d95d73', '#8fd98a', '#b98cc9', '#f08c3c', '#6d8fe0', '#c7e05a', '#e58a6b', '#4fb48c', '#e5c07a', '#e07ab8']);
/** Marks of a stroke: the hand itself, water, high and low ground, what is held as it is, faults, and where a thing may stand. */
export const PAINT_MARKS = Object.freeze({
  hand: Object.freeze({ fill: 'rgba(255, 240, 205, 0.16)', line: '#fff0cd', shade: '#1b1120' }),
  raise: Object.freeze({ fill: 'rgba(255, 203, 92, 0.18)', line: '#ffcb5c', shade: '#3a1c10' }),
  lower: Object.freeze({ fill: 'rgba(120, 190, 255, 0.18)', line: '#8fd0ff', shade: '#10243c' }),
  held: Object.freeze({ fill: 'rgba(120, 190, 255, 0.22)', line: '#a8dcff', shade: '#10243c' }),
  fault: Object.freeze({ fill: 'rgba(240, 90, 70, 0.30)', line: '#ff8a6a', shade: '#3c0c14' }),
  known: Object.freeze({ fill: 'rgba(240, 168, 30, 0.20)', line: '#ffc13a', shade: '#3c200a' }),
  good: Object.freeze({ fill: 'rgba(90, 210, 90, 0.26)', line: '#9be05c', shade: '#0e2c16' }),
  bad: Object.freeze({ fill: 'rgba(240, 70, 70, 0.32)', line: '#ff7a70', shade: '#3c0c14' }),
});
/** The wash on the tiles of a private area, in the colour of its line. The line itself is the one of the game. */
export const PRIVATE_LINE_COLOURS = Object.freeze({
  yellow: Object.freeze({ fill: 'rgba(242, 189, 60, 0.24)', line: '#f2bd3c', shade: '#3c200a' }),
  red: Object.freeze({ fill: 'rgba(216, 67, 74, 0.28)', line: '#e2484c', shade: '#3c0c14' }),
});

/** Where one can walk: the ground a thing stands on (red), free ground where something covers whoever stands there (blue, dark where
 * nothing of them is left to see), and ground under something (green). Red, green, blue and strength. */
export const WALK_COLOURS = Object.freeze({
  rim: [255, 74, 58, 235] as const,
  areas: [[0, 0, 0, 0], [232, 40, 32, 112], [58, 122, 255, 120], [70, 236, 112, 128], [34, 70, 226, 158]] as const,
  /** The page of one thing: the ground it stands on, the line where people change from behind it to in front, how high it is, what it covers. */
  ground: '#3f7f49', line: '#ffe14d', height: '#ffffff', under: '#7dff9a', edge: '#ff5a48', shade: '#1b1120',
});
