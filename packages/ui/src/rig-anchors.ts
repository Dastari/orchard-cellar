/** Where the hand and the tip of a held thing are in every frame, measured on the shared player rig. */

// Native 64px cell coordinates. The swing trail extends beyond the actual blade.
// Final sword recovery has no blade. Keep the hand origin available for effects.
export const swing = {
  swing_axe: {
    down: [
      [25, 33, 20, 20],
      [27, 38, 29, 50],
      [28, 37, 32, 49],
      [28, 36, 32, 48],
      [25, 35, 18, 46],
      [25, 34, 13, 27],
    ],
    right: [
      [26, 35, 14, 28],
      [37, 38, 49, 35],
      [37, 37, 49, 32],
      [36, 36, 48, 31],
      [33, 38, 44, 44],
      [30, 37, 23, 48],
    ],
    up: [
      [38, 36, 42, 48],
      [35, 26, 29, 13],
      [34, 25, 30, 13],
      [33, 24, 30, 14],
      [39, 28, 44, 16],
      [39, 32, 50, 38],
    ],
  },
  swing_sword: {
    down: [
      [25, 34, 25, 23],
      [36, 34, 46, 35],
      [37, 33, 38, 28],
      [35, 35],
    ],
    right: [
      [38, 36, 39, 31],
      [26, 35, 18, 40],
      [27, 34, 21, 38],
      [29, 35],
    ],
    up: [
      [38, 31, 38, 37],
      [27, 32, 17, 33],
      [26, 34, 18, 39],
      [28, 35],
    ],
  },
} as const;

// Grip pixels sampled from player_cf_hands. Where the far arm is hidden,
// follow its swing through the silhouette instead of switching hands.
export const grips = {
  idle: {
    down: [
      [27, 35],
      [27, 36],
      [26, 36],
      [26, 36],
      [27, 36],
      [27, 35],
    ],
    right: [
      [35, 35],
      [35, 36],
      [36, 36],
      [36, 36],
      [35, 36],
      [35, 35],
    ],
    up: [
      [35, 35],
      [35, 36],
      [36, 35],
      [36, 35],
      [35, 36],
      [35, 35],
    ],
  },
  walk: {
    down: [
      [27, 33],
      [26, 34],
      [26, 36],
      [27, 33],
      [27, 34],
      [27, 36],
    ],
    right: [
      [31, 34],
      [32, 34],
      [31, 36],
      [30, 34],
      [29, 34],
      [30, 36],
    ],
    up: [
      [36, 33],
      [35, 34],
      [35, 35],
      [35, 33],
      [35, 34],
      [35, 35],
    ],
  },
} as const;

// Grip and arrowhead on the native draw, charge and release frames.
export const bowAnchors = {
  right: [
    [41, 33, 47, 33],
    [40, 33, 43, 33],
    [39, 34, 41, 34],
    [40, 32],
    [40, 32],
    [40, 32],
  ],
  down: [
    [31, 40, 32, 47],
    [31, 39, 32, 42],
    [31, 39, 32, 41],
    [31, 40],
    [31, 40],
    [31, 40],
  ],
  up: [
    [31, 20, 31, 16],
    [32, 20, 31, 19],
    [31, 20, 31, 19],
    [31, 20],
    [31, 20],
    [31, 20],
  ],
} as const;
