// Native ramps sampled from the five Hearth head, gauntlet and boot icons.
export const plateRamps = {
  common: ['#2e1c2c', '#8d2c44', '#b64336', '#e86838', '#ff9148'],
  uncommon: ['#2e1c2c', '#724e63', '#86718c', '#95adb4', '#ffffff'],
  rare: ['#2e1c2c', '#254d48', '#367f63', '#89ab83', '#b0bb8f'],
  epic: ['#2e1c2c', '#464979', '#3e65b8', '#009ce9', '#65d4ff'],
  legendary: ['#2e1c2c', '#b64336', '#ff9700', '#ffc300', '#ffffff'],
};
export type Tier = keyof typeof plateRamps;
export type WorkProp = 'hammer' | 'ledger' | 'spoon' | 'trowel';
const workProps = {
  hammer: ['oooooo', 'ogggso', 'osssso', 'oooooo', '..bb..', '..bb..', '..bb..', '..bb..'],
  ledger: ['oooooo', 'obhhho', 'obhbho', 'obhhho', 'obhbho', 'obhhho', 'oooooo'],
  spoon: ['..oo..', '.ohbo.', '.obbo.', '..oo..', '..bb..', '..bb..', '..bb..', '..bb..'],
  trowel: ['..oo..', '.ogso.', 'ogggso', 'osssso', '.oooo.', '..bb..', '..bb..', '..bb..'],
};
type Side = 'right' | 'down' | 'up';
type Point = readonly [number, number];
export type ActivityPose = 'sit' | 'eat' | 'wash' | 'work' | 'sleep';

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

// Reuse the idle head and costume. Replace
// the loose arms for the bite and work cycles. Coordinates precede mirroring.
export function activityLayer(
  pixels: Map<number, string>,
  pose: Exclude<ActivityPose, 'sit'>,
  dir: Side,
  index: number,
  mirror: (x: number) => number,
  origin: Point,
  skin: string,
  tool: WorkProp,
): Point {
  const lift = [0, 2, 4, 4, 2, 0][index]!;
  const dot = (x: number, y: number, c: string) => pixels.set(y * 64 + mirror(x), c);
  const ink = '#0e071b';
  const move = (project: (x: number, y: number) => Point) => {
    const source = [...pixels];
    pixels.clear();
    for (const [key, c] of source) {
      const [x, y] = project(mirror(key % 64), Math.floor(key / 64));
      dot(x, y, c);
    }
    const [x, y] = project(mirror(origin[0]), origin[1]);
    return [mirror(x), y] as const;
  };
  if (pose === 'sleep') {
    // Rest on one side with the head at the opposite end for each pair.
    const sign = dir === 'up' ? -1 : 1;
    return move((x, y) => [32 + sign * (y - 30), 40 - sign * (x - 32)]);
  }
  const side = dir === 'right';
  const x = side ? 38 : 31;
  const y = 36 - lift;
  // A wet cloth rises to the face. Keep splashes visible from behind.
  if (pose === 'wash') {
    const edge = side ? 42 : 39;
    dot(edge, y - 2, '#60bdda');
    dot(edge, y - 1, '#dcf7ff');
    dot(edge + 2, 34 + lift, '#8ce5fa');
    dot(side ? 35 : 24, y + 1, '#dcf7ff');
  }
  const prop =
    pose === 'wash'
      ? ['.ooooo.', 'ohhhhho', 'ohbbhbo', 'obbbbbo', '.ooooo.']
      : pose === 'eat'
        ? ['..lg.', '.orro', 'orhro', 'odrdo', '.ooo.']
        : workProps[tool];
  const colours: Record<string, string> = {
    o: ink,
    l: '#42884b',
    g: '#c7cfdd',
    s: '#657392',
    b: pose === 'wash' ? '#60bdda' : '#ac6941',
    r: '#e43b44',
    h: pose === 'wash' ? '#dcf7ff' : '#ffc39a',
    d: '#992c41',
  };
  const px = dir === 'up' ? 39 : pose === 'work' ? x + (side ? 1 : -5) : x;
  if (dir !== 'up' || pose === 'work')
    prop.forEach((row, j) =>
      [...row].forEach((k, i) => {
        if (k !== '.') dot(px + i - 2, y + j - (pose === 'work' ? 6 : 3), colours[k]!);
      }),
    );
  if (dir === 'up') {
    for (const sx of [26, 37]) {
      dot(sx, y, ink);
      dot(sx, y + 1, skin);
      dot(sx, y + 2, ink);
    }
    return [mirror(pose === 'work' ? 39 : 37), y];
  }
  if (!side && pose === 'work') {
    for (const sx of [35, 36]) {
      dot(sx, 33, ink);
      dot(sx, 34, skin);
      dot(sx, 35, skin);
      dot(sx, 36, ink);
    }
  }
  for (const hand of side || pose === 'work' ? [x] : [x - 3, x + 3]) {
    const hx = pose === 'work' ? px : hand;
    for (let i = 0; i <= 8; i++) {
      const cy = y + Math.round(((35 - y) * i) / 8);
      const cx = hx + Math.round((((side ? 32 : hand < 32 ? 27 : 36) - hx) * i) / 8);
      dot(cx, cy - 1, ink);
      dot(cx, cy + 1, ink);
      dot(cx, cy, skin);
    }
    dot(hx, y, skin);
    dot(hx + 1, y, skin);
  }
  return [mirror(px), y];
}

// Closed cheek guards and the raised centre rib from the Hearth inventory set.
// The recess below the visor is opaque to keep hair out of the faceplate.
export const hearthHelmet = {
  down: [
    '....00000....',
    '..002343200..',
    '.02323432320.',
    '0433224322340',
    '0344443344430',
    '0321113211120',
    '0210003200010',
    '0200002100000',
    '0320000000020',
    '0122000000220',
    '.01220002210.',
    '..010...010..',
  ],
  right: [
    '.....00000...',
    '...003334200.',
    '..02333324320',
    '.023332222430',
    '.034444444430',
    '.032211111320',
    '.022100000020',
    '.021200000010',
    '.012210000000',
    '..01221000020',
    '...012220220.',
    '....0000000..',
  ],
  up: [
    '....00000....',
    '..002343200..',
    '.02323432320.',
    '0433224322340',
    '0333333322220',
    '0233333222210',
    '0223322222110',
    '0222222111110',
    '0121111111210',
    '0012222222100',
    '.00111111100.',
    '...0000000...',
  ],
};
