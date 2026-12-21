const { sin, cos, PI } = Math;
const apple = [
  '....22..aaaaa.',
  '.....22aaaaa..',
  '......22aa....',
  '...lll.llll...',
  '..llmmmlllll..',
  '.llmmmlllllll.',
  '.llmmllllllll.',
  '.llllllllllll.',
  '.llllllllllll.',
  '..llllllllll..',
  '..llllllllll..',
  '...lll..lll...',
];
// Use cloth coordinates, so seams, trim and orchard badges move with the sail.
function fabric(p, at, cols, rows, badge, trim, triangle = false) {
  const grid = Array.from({ length: cols + 1 }, (_, i) =>
    Array.from({ length: rows + 1 }, (_, j) => at(i / cols, j / rows)),
  );
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      let color = i % 7 === 0 || j < 2 || i > cols - 4 || i === 1 || j > rows - 4 ? 'J' : 'I';
      if (i === 0 || i === cols - 1 || j === 0 || j === rows - 1) color = 'K';
      if (!triangle && (j === 2 || j === 3)) color = trim;
      if (triangle && i === 1) color = 'K';
      if (badge) {
        // Slightly taller applique on shallow square courses.
        const course = cols === 32;
        const y = Math.floor((rows / 2 - j + (course ? 0.5 : -0.5)) * (course ? 0.9 : 1) + 6);
        const x = Math.floor((i - cols / 2 + 0.5) * (course ? 1.3 : 1) + 7);
        const mark = apple[y]?.[x];
        if (mark && mark !== '.') color = mark;
      }
      p.quad(color, grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]);
    }
}

function tied(p, point) {
  for (let i = 0; i < 7; i++) {
    p.rod('J', point(i / 7), point((i + 1) / 7), 2.4);
    p.rod('3', point(i / 7), point((i + 0.27) / 7), 2.6);
  }
}
function gaff(p, x, z, w, bottom, phase, sailing, badge, trim) {
  const point = (u, v) => [
    x - u * w * (1 - 0.26 * v),
    -u * w * 0.34 - 5 * sin(PI * u) * (0.9 + 0.23 * sin(phase - 2 * v)),
    bottom + (z - bottom) * v - u * v * 4 - 2 * sin(PI * u) * (1 - v),
  ];
  p.rod('3', point(0, 0), point(1, 0), 1.4);
  if (!sailing) {
    tied(p, (u) => point(u, 0));
    return;
  }
  p.rod('4', point(0, 1), point(1, 1), 1.25);
  fabric(p, point, 30, 26, badge, trim);
}
function square(p, x, z, w, bottom, phase, sailing, badge, trim, brace) {
  // Three-quarter-set yards. The foot bellies forward and rises at each clew.
  const point = (u, v) => {
    const along = (u - 0.5) * w * (1 + 0.12 * (1 - v));
    const belly = sin(PI * u) * sin(PI * (0.2 + 0.8 * v)) * (w * 0.1 + 1.8 * sin(phase + v * 2));
    return [
      x + brace * along + belly,
      0.59 * along - belly * 0.85,
      z - (1 - v) * (z - bottom + sin(PI * u) * (3 + cos(phase))),
    ];
  };
  p.rod('3', point(-0.07, 1), point(1.07, 1), 1.45);
  if (!sailing) {
    tied(p, (u) => point(u, 1));
    return;
  }
  fabric(p, point, 32, 24, badge, trim);
  for (const u of [0, 1]) p.rod('2', point(u, 0), [x - 6, 0, bottom - 8], 0.55);
}

export function rig(p, ship, pose, tick) {
  p.setPart('rig');
  const { deck, top, B, L, spit, masts, ports, id } = ship;
  const sailing = pose === 'sailing',
    phase = (tick * PI) / 2;
  const fore = masts.at(-1),
    peak = [L + spit, 0, top + 18];
  const trim = id === 'brig' ? 'k' : 'g';
  if (pose === 'docked')
    for (const side of [-1, 1])
      for (const x of [-0.47 * L, 0.34 * L]) {
        const y = side * B;
        p.rod('2', [x, y, top + 1], [x, y * 1.08, 6], 1);
        p.rod('J', [x, y * 1.08, 5], [x, y * 1.08, 14], 2.1);
      }
  masts.forEach(([x, z, type, w], index) => {
    const main = z === Math.max(...masts.map((m) => m[1]));
    const t = phase + index * 0.85;
    const lower = deck + (ports ? 35 : 25);
    const crown = z - 11;
    const radius = main && ports ? 2.35 : 1.8;
    const nest = lower + (crown - lower) * 0.48;
    // Standing rigging and ratlines.
    for (const side of [-1, 1]) {
      const foot = (a, b) => [x + a * (1 - b), side * (B - 2) * (1 - b), top + 1 + (nest - top) * b];
      for (const a of [-10, -3, 4]) p.rod('1', foot(a, 0), foot(a, 1), 0.64);
      for (let b = 0.045; b < 0.65; b += 5 / (nest - top)) p.rod('2', foot(-10, b), foot(4, b), 0.54);
    }
    if (index === 0) p.rod('1', [-L, 0, top + 6], [x, 0, crown - 6], 0.62);
    else p.rod('1', [masts[index - 1][0], 0, masts[index - 1][1] - 12], [x, 0, crown - 18], 0.58);
    p.rod('2', [x, 0, deck], [x, 0, z], radius);
    p.rod('6', [x, 0, deck], [x, 0, z], radius * 0.55);
    for (const h of [deck + 6, nest, z - 11, z - 3]) p.rod('q', [x, 0, h], [x, 0, h + 2], radius + 0.55);
    if (ports) {
      p.box([x, 0, nest - 3], 11, 10, 4, '7', '2');
      p.box([x, 0, nest + 1], 13, 12, 1.5, '8', 'p');
    }
    if (type === 'gaff') {
      gaff(p, x, crown, w, lower, t, sailing, main, trim);
    } else {
      const levels = ports === 3 || id === 'frigate' ? 3 : 2;
      const step = (crown - lower) / levels;
      for (let j = 0; j < levels; j++) {
        const height = crown - (levels - j - 1) * step;
        square(
          p,
          x,
          height,
          w * (1 - 0.19 * j),
          height - step + 5,
          t + j * 0.45,
          sailing,
          main && j === 0,
          trim,
          0.81 - 0.025 * index,
        );
      }
      if (index === 0)
        gaff(p, x, lower + step * 0.87, Math.min(40, x + L + 1), deck + 21, t, sailing, false, trim);
    }
    // Forked pennant and gilt finial.
    const length = main ? 29 : 18;
    for (let i = 0; i < 12; i++) {
      const flag = (u, v) => [
        x - length * u,
        -length * 0.38 * u,
        z - 1 - (main ? 11 : 7) * v * (1 - 0.55 * u) + sin(phase - 7 * u) * u * 2,
      ];
      if (i < 10)
        p.quad(
          i < 2 ? 'k' : 'l',
          flag(i / 12, 0),
          flag((i + 1) / 12, 0),
          flag((i + 1) / 12, 1),
          flag(i / 12, 1),
        );
      else
        for (const j of [0, 0.72])
          p.quad(
            'l',
            flag(i / 12, j),
            flag((i + 1) / 12, j),
            flag((i + 1) / 12, j + 0.28),
            flag(i / 12, j + 0.28),
          );
    }
    p.rod('r', [x, 0, z - 1], [x, 0, z + 1.5], 1.55);
  });
  p.rod('1', [fore[0], 0, fore[1] - 7], peak, 0.75);
  if (sailing)
    for (let i = 0; i < ship.jibs; i++) {
      const start = fore[0] + 4 + i * (peak[0] - fore[0]) * 0.26,
        end = peak[0] - 5 - (ship.jibs - i - 1) * 13;
      const height = fore[1] - 22 - i * (fore[1] - peak[2]) * 0.24;
      const at = (u, v) => [
        start + (end - start) * u,
        -4 - i * 2 - 5 * sin(u * PI) * (1 + 0.2 * sin(phase)),
        (1 - u) * (top + 15 + i * 2 + (height - top - 15 - i * 2) * v) + u * (peak[2] + 2 + i * 2),
      ];
      fabric(p, at, 16, 14, false, trim, true);
    }
}
