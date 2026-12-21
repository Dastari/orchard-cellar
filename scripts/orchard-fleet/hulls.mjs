// Stations run from the transom (-1) to the stem (+1). Sheer is the
// rise of the gunwale above the waist, independent of the deck height.
// Masts are [distance forward, height above water, rig, span] in pixels.
export const designs = [
  {
    id: 'cutter',
    length: 88,
    beam: 34,
    deck: 12,
    ports: 0,
    spit: 18,
    masts: [[-4, 91, 'gaff', 42]],
    jibs: 2,
  },
  {
    id: 'schooner',
    length: 114,
    beam: 38,
    deck: 14,
    ports: 0,
    spit: 22,
    masts: [
      [-17, 108, 'gaff', 38],
      [24, 91, 'gaff', 33],
    ],
    jibs: 1,
  },
  {
    id: 'brig',
    length: 142,
    beam: 44,
    deck: 18,
    ports: 1,
    spit: 24,
    masts: [
      [-22, 127, 'square', 60],
      [29, 114, 'square', 52],
    ],
    jibs: 2,
  },
  {
    id: 'frigate',
    length: 174,
    beam: 50,
    deck: 22,
    ports: 1,
    spit: 30,
    masts: [
      [-54, 117, 'gaff', 34],
      [0, 159, 'square', 74],
      [51, 137, 'square', 62],
    ],
    jibs: 2,
  },
  {
    id: 'ship_of_the_line',
    length: 214,
    beam: 60,
    deck: 35,
    ports: 3,
    spit: 38,
    masts: [
      [-64, 152, 'square', 57],
      [0, 194, 'square', 86],
      [65, 175, 'square', 76],
    ],
    jibs: 3,
  },
];
export function layout(design) {
  const { length, beam, deck, ports, spit, masts } = design;
  const L = length / 2,
    B = beam / 2;
  const stations = [
    [-1, 0.62, 6],
    [-0.86, 0.87, 4],
    [-0.65, 0.97, 2],
    [-0.38, 1, 0],
    [0, 1, 0],
    [0.32, 0.97, 0],
    [0.57, 0.84, 1],
    [0.77, 0.62, 3],
    [0.92, 0.32, 5],
    [1, 0.03, 7],
  ];
  const top = deck + 5;
  const surface = (t, side, z) => {
    const i = stations.findIndex(([u]) => u >= t - 1e-8);
    const [x, b, h] = stations[Math.max(0, i - 1)],
      [u, d, j] = stations[Math.max(1, i)];
    const f = (t - x) / (u - x);
    const rise = h + (j - h) * f;
    const taper = Math.min(1, z / deck);
    return [
      t * L * (0.91 + 0.09 * taper),
      side * B * (b + (d - b) * f) * (0.72 + 0.28 * taper),
      z + (rise * z) / top,
    ];
  };
  const keel = [1, -1].flatMap((side) =>
    (side === 1 ? stations : stations.slice().reverse()).map(([x]) => surface(x, side, 0)),
  );
  const castle = ports === 3 ? 12 : ports ? 8 : 4;
  const helm = [-0.72 * L, 5, deck + castle + 1];
  const height = Math.max(...masts.map(([x, z]) => z * 0.81 + Math.abs(x) * 0.59));
  const round = (x) => Math.ceil(x / 16) * 16;
  const width = round(length + spit * 2 + 16),
    ay = round(height + 30);
  const size = [width, ay + round(L * 0.67 + 12)];
  return { ...design, L, B, stations, top, surface, keel, helm, castle, size, pivot: [width / 2, ay] };
}

export function hull(p, ship) {
  const { L, B, deck, top, stations, surface, castle, ports, spit, id, masts } = ship;
  const { rod, quad, box } = p;
  const sides = [1, -1];
  function panel(a, b, side, z, h, color) {
    quad(
      color,
      surface(a, side, z),
      surface(b, side, z),
      surface(b, side, z + h),
      surface(a, side, z + h),
    );
  }
  // Tarry keel, copper strake, sunlit planks, green sheer and gilt rub rail.
  const bands = [
    [0, 2, 'S'],
    [2, 4, '2'],
  ];
  for (let z = 4; z < deck; z += 4) {
    const y = Math.min(z + 3, deck);
    bands.push([z, y, z % 8 ? '4' : '3']);
    if (y < deck) bands.push([y, y + 1, '2']);
  }
  bands.push([deck, deck + 1, 'p'], [deck + 1, top, 'g']);
  for (const [lo, hi, color] of bands) {
    for (const side of sides) {
      for (let i = 1; i < stations.length; i++) {
        const a = stations[i - 1][0],
          b = stations[i][0];
        const shade = b > 0.77 || a < -0.85 ? ({ 4: '3', 3: '2', g: 'f' }[color] ?? color) : color;
        panel(a, b, side, lo, hi - lo, shade);
      }
    }
    for (const t of [-1, 1])
      quad(color, surface(t, -1, lo), surface(t, 1, lo), surface(t, 1, hi), surface(t, -1, hi));
  }
  for (const side of sides) {
    for (let i = 1; i < stations.length; i++) {
      const a = stations[i - 1][0],
        b = stations[i][0];
      rod('7', surface(a, side, top), surface(b, side, top), 1.25);
      rod('1', surface(a, side, deck), surface(b, side, deck), 0.7);
      if (i % 2 === 1) {
        const [x, y, z] = surface(a, side, top);
        box([x, y, z - 3], 2.6, 2.6, 5, 'r', '3');
        box([x, y, z + 1], 3.2, 3.2, 1.6, 's', 'p');
      }
    }
    // Recessed gun ports in staggered, framed tiers.
    for (let tier = 0; tier < ports; tier++) {
      const step = 13 / L;
      for (let t = -0.75 + ((tier % 2) * step) / 2; t < 0.74; t += step) {
        const z = deck - 9 - 10 * tier;
        const frame = (w, d, h, k, color) => panel(t - w / L, t + w / L, side * d, z + k, h, color);
        frame(4, 1.025, 7, -1, 'p');
        frame(3.4, 1.04, 5.5, 0, 'S');
        const [x, y, v] = surface(t, side * 1.04, z + 2);
        rod('y', [x, y, v], [x, y + side * 3, v], 1.6);
        rod('A', [x, y + side * 3, v], [x, y + side * 3, v + 1], 1);
      }
    }
  }
  p.setPart('deck');
  // Fore-and-aft planking with staggered end joints.
  for (let i = 1; i < stations.length; i++) {
    const x = stations[i - 1][0],
      y = stations[i][0];
    const planks = Math.round(B / 4);
    for (let j = -planks; j < planks; j++) {
      const pt = (t, b) => [t * L, surface(t, b / planks, deck)[1], deck];
      quad(j % 2 ? '5' : '6', pt(x, j), pt(x, j + 1), pt(y, j + 1), pt(y, j));
      if ((i + j) % 4 === 0) rod('4', pt(x, j), pt(x, j + 1), 0.5);
    }
  }
  // The captain's gallery, with bevelled transom, lanterns and leaded glass.
  const sternWidth = B * 1.32;
  box([-L * 0.82, 0, deck], L * 0.36, sternWidth, castle, '6', '3', '2');
  for (let i = -2; i <= 2; i++) {
    const y = (i * sternWidth) / 5.5;
    box([-L - 0.5, y, deck + 1], 1.5, sternWidth / 6.5, castle - 1, 'q', 'p', 'p');
    box([-L - 1.5, y, deck + 1.5], 1.5, sternWidth / 9, castle - 2, 'q', 't', i % 2 ? 'u' : 'w');
  }
  // Quarter lights and carving along the exposed transom.
  if (ports) {
    const sill = deck - 5;
    for (const dz of [0, 6]) {
      rod('q', [-L - 1, -sternWidth / 2, sill + dz], [-L - 1, sternWidth / 2, sill + dz], 0.95);
    }
    for (let k = -2; k <= 2; k++) {
      const y = (k * sternWidth) / 5.5;
      box([-L, y, sill + 1], 3, sternWidth / 7, 4, 'q', '3', 't');
      box([-L - 2, y, sill + 2], 1, 2, 2, 'K', 'p', 'K');
    }
    for (const side of sides) {
      rod('p', [-L, (-side * sternWidth) / 2, sill], [-L, -side * 3, sill - 4], 1.15);
    }
  }
  const roof = deck + castle;
  for (const side of sides) {
    const y = (side * sternWidth) / 2;
    rod('8', [-L, y, roof], [-L * 0.64, y, roof], 1.3);
    box([-L, y, roof], 3, 3, 5, 'p', '2');
    box([-L, y, roof + 5], 3.5, 3.5, 4, 'r', 's');
    box([-L, y, roof + 9], 4, 4, 1.5, 'q', '2');
    if (ports) {
      for (let i = 0; i < Math.floor(L / 20); i++)
        box([-L + 4 + i * 7, y, deck + 1], 4, 1, castle - 3, 'r', 't');
      rod('p', [-L, y, deck + 1], [-L * 0.65, y, deck + 1], 1.3);
    }
  }
  // Wheel, contrasting hatch gratings, companionway and windlass.
  const wheel = [-0.66 * L, 5, roof + 5];
  rod('2', [wheel[0], 5, roof], wheel, 1.5);
  for (let i = 0; i < 4; i++) {
    const point = (d) => [
      wheel[0],
      5 + d * Math.cos((i * Math.PI) / 4),
      roof + 5 + d * Math.sin((i * Math.PI) / 4),
    ];
    rod('p', point(-4), point(4), 0.8);
  }
  for (let i = 0; i < castle / 2; i++)
    box([-0.64 * L + i * 1.6, 0, deck], 2, 8, castle - i * 2, '7', '3');
  const hatches =
    id === 'cutter'
      ? [0.39]
      : id === 'schooner'
        ? [0.06, 0.66]
        : id === 'brig'
          ? [0.03, 0.69]
          : [-0.37, 0.26, 0.69];
  for (const t of hatches) {
    const x = t * L,
      w = t > 0.6 ? 10 : 14;
    box([x, 0, deck], w + 3, w + 3, 2, '3', '1');
    box([x, 0, deck + 2], w, w, 1, '1', '2');
    for (let j = -w / 2 + 1; j <= w / 2; j += 3) {
      rod('5', [x + j, -w / 2, deck + 3], [x + j, w / 2, deck + 3], 0.7);
      rod('4', [x - w / 2, j, deck + 3], [x + w / 2, j, deck + 3], 0.6);
    }
  }
  if (!ports)
    for (const side of sides) {
      // Cargo lashed amidships on the coastal trading craft.
      for (let i = 0; i < (id === 'cutter' ? 1 : 2); i++) {
        const x = -L * 0.33 + i * 11,
          y = B * 0.57 * side;
        box([x, y, deck], 9, 8, 7, '5', '3');
        for (const d of [-3, 3]) box([x + d, y, deck], 1.5, 9, 8, '8', '6');
        for (const d of [-1, 2]) rod('l', [x, y + d, deck + 7], [x + 1, y + d, deck + 7], 1.6);
      }
    }
  if (ports) {
    // A ship's boat in chocks between the masts.
    const x = L * 0.29,
      y = -B * 0.53;
    const stations = [
      [-14, 3],
      [-10, 5],
      [0, 6],
      [9, 4],
      [15, 0.5],
    ];
    for (let j = 1; j < stations.length; j++) {
      const [u, a] = stations[j - 1],
        [v, b] = stations[j];
      const at = (l, d, z) => [x + l, y + d, deck + z];
      quad('3', at(u, -a, 5), at(u, a, 5), at(v, b, 5), at(v, -b, 5));
      for (const s of sides) {
        quad('g', at(u, s * a, 5), at(v, s * b, 5), at(v, s * b, 1), at(u, s * a, 1));
        rod('8', at(u, s * a, 6), at(v, s * b, 6), 1.1);
      }
    }
    for (const d of [-8, 0, 7]) box([x + d, y, deck + 5], 3, 8, 1.2, '6', '2');
    // Rope coils and a windlass opposite the tender.
    for (const t of [-0.32, 0.35]) {
      const x = L * t,
        y = B * 0.53;
      box([x, y, deck], 8, 8, 3, '3', '1');
      rod('5', [x, y, deck + 3], [x, y, deck + 8], 2.8);
      rod('q', [x - 4, y, deck + 8], [x + 4, y, deck + 8], 1.3);
      rod('7', [x, y - 4, deck + 8], [x, y + 4, deck + 8], 1.3);
    }
    // Quarterdeck balusters, cap rail and varnished companionway.
    for (const side of sides) {
      const y = (side * sternWidth) / 2;
      for (let x = -L; x < -0.65 * L; x += 5) box([x, y, roof], 2, 2, 4, '7', '3');
      rod('7', [-L, y, roof + 4], [-L * 0.64, y, roof + 4], 1.2);
      box([-L * 0.85, y * 0.52, roof], L * 0.16, 5, 3, 'g', '2');
    }
  }
  // Twin mooring posts and the anchor below the starboard cathead.
  for (const side of sides) {
    // Carved bow rails above the anchor and a gold cheek on the beak.
    if (ports) {
      for (const t of [0.8, 0.86, 0.92]) {
        const a = surface(t, side, top - 7),
          b = surface(t + 0.055, side, top - 3);
        rod('q', a, b, 0.94);
      }
    }
    const [x, y, z] = surface(0.7, side, top);
    rod('3', [x, y, z], [x, 1.2 * y, z + 1], 1.7);
    rod('q', [x, 1.18 * y, z + 1], [x, 1.22 * y, z + 1], 1.9);
    const hook = [x, 1.22 * y, z - 10];
    rod('y', [x, 1.22 * y, z + 1], hook, 1.1);
    for (const dir of sides) rod('y', hook, [x + dir * 4, 1.22 * y, z - 7], 1.2);
  }
  for (const [x] of masts) box([x, 0, deck], 7, 7, 3, 'p', '2');
  p.setPart('hull');
  // Gilded stem, angled beakhead and twin head rails.
  const tip = [L + spit, 0, top + 18];
  rod('3', [L * 0.67, 0, deck + 2], tip, 1.9);
  for (const side of sides) {
    rod('p', surface(0.77, side, top), [L + 7, 0, top + 9], 1);
    rod('7', surface(0.92, side, top - 4), [L + 7, 0, top + 9], 1);
  }
  rod('r', [L + 4, 0, top + 8], [L + 9, 0, top + 12], 2.2);
  rod('q', [L + spit - 3, 0, top + 17], tip, 2);
}
