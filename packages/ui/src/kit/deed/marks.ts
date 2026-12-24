import { chance, cloud, CREAM, deedCap, deedWidth, DeedPixels, INK, PALE, PEN, RED, RULE, SEPIA } from './pixels.js';

/** The star of the winds beside the survey drawing. Only an ornament: up on the drawing is always north. */
export function rose(sheet: DeedPixels, cx: number, cy: number, r: number): void {
  const star = (i: number, j: number, turn: number, long: number, wide: number): 0 | 1 | 2 => {
    const far = Math.hypot(i, j), angle = Math.atan2(j, i) + turn, off = angle - Math.round(angle / (Math.PI / 2)) * Math.PI / 2, along = Math.cos(off) * far, side = Math.sin(off) * far;
    return along <= long && Math.abs(side) <= Math.max(.35, wide * (1 - along / long)) ? side > 0 ? 1 : 2 : 0;
  };
  for (let j = -r - 2; j <= r + 2; j += 1) for (let i = -r - 2; i <= r + 2; i += 1) {
    const far = Math.hypot(i, j);
    if (far > r + 1.4) continue;
    const small = star(i, j, Math.PI / 4, r * .62, r * .2), large = star(i, j, 0, r - .5, r * .26);
    let colour = far > r + .3 ? INK : far > r - 2.6 && far < r - 1.6 ? PALE : CREAM;
    if (small !== 0) colour = Math.abs(far - r * .62) < .6 ? SEPIA : small === 1 ? PALE : CREAM;
    if (large !== 0) colour = large === 1 ? SEPIA : '#fff3d6';
    sheet.set(cx + i, cy + j, colour);
  }
  for (let k = 0; k < 4; k += 1) { sheet.set(cx, cy - r + k, RED); sheet.set(cx - 1, cy - r + 2 + k, RED); sheet.set(cx + 1, cy - r + 2 + k, RED); }
}

const WAX = ['#36070f', '#5c0f1c', '#861828', '#a92334', '#c43a44', '#dd6460', '#f5a690', '#ffe0cc'], SEAL = 28;
/** How high the wax stands at a place, 0 beside it. */
function wax(i: number, j: number, soft: boolean): number {
  const far = Math.hypot(i, j), angle = Math.atan2(j, i), inwards = SEAL + 1.5 * Math.sin(angle * 3 + .7) + 1.3 * Math.sin(angle * 5 + 2) + .5 * Math.sin(angle * 8) - far;
  if (inwards < 0) return 0;
  let high = Math.min(1, Math.sqrt(inwards / 6)) * 5;
  if (soft) return high + Math.max(0, 1 - far / SEAL) * 3;
  if (far < 21) high = 5 - 2.6 * Math.min(1, (21 - far) / 1.8);
  if (far > 17 && far < 18.6) high += 1.1;
  // The apple: two halves, a stem and a leaf.
  const y = j - 1.5, body = Math.min(Math.hypot((i + 3.8) / 7, (y - 1) / 9), Math.hypot((i - 3.8) / 7, (y - 1) / 9));
  if (body < 1 && (Math.abs(i) >= 1.6 || y >= -5)) high += Math.min(1, (1 - body) * 3.4) * 3.6 + 1 - body;
  if (Math.abs(i + (y + 7) * .25) < 1.1 && y < -4 && y > -13) high += 2.4;
  const p = i - 5.5, q = y + 10, leaf = Math.hypot((p * .87 - q * .5) / 5, (p * .5 + q * .87) / 2.5);
  return leaf < 1 ? high + Math.min(1, (1 - leaf) * 2.5) * 3 : high;
}
/** A seal of red wax. `soft`: still hot, before the stamp has left its picture. */
export function seal(sheet: DeedPixels, cx: number, cy: number, soft = false): void {
  const reach = SEAL + 8;
  for (let j = -reach; j <= reach; j += 1) for (let i = -reach; i <= reach; i += 1) {
    if (wax(i, j, soft) === 0) { if (wax(i - 3, j - 4, soft) > 0) sheet.tint(cx + i, cy + j, .68, .6, .58); continue; }
    const right = wax(i + 1, j, soft) - wax(i - 1, j, soft), down = wax(i, j + 1, soft) - wax(i, j - 1, soft), light = (-right * .7 - down * .8) / Math.hypot(right, down, 2.2);
    const rim = wax(i + 1, j, soft) === 0 || wax(i - 1, j, soft) === 0 || wax(i, j + 1, soft) === 0 || wax(i, j - 1, soft) === 0;
    sheet.set(cx + i, cy + j, rim ? WAX[0]! : WAX[Math.max(1, Math.min(7, Math.round(3.2 + light * 3.6 + (cloud((i + 40) / 5, (j + 40) / 5) - .5) * .5)))]!);
  }
}
const SILK = ['#0f2a26', '#1a4a3a', '#25694a', '#3a8a58', '#6db46c'] as const;
/** Two ends of green ribbon that come out below the seal. */
export function ribbon(sheet: DeedPixels, cx: number, cy: number): void {
  for (const [side, long] of [[-1, 62], [1, 55]] as const) for (let j = 4; j < long; j += 1) {
    const middle = cx + side * Math.round(5 + j * .3) + Math.round(Math.sin(j / 7 + side) * 1.4), wave = Math.sin(j / 5 + side * 1.3);
    for (let i = -6; i <= 6; i += 1) {
      const cut = long - 1 - Math.round((6 - Math.abs(i)) * 1.1);
      if (j <= cut) sheet.set(middle + i, cy + j, Math.abs(i) === 6 || j === cut ? SILK[0] : Math.abs(i) === 4 ? SILK[4] : wave > .45 ? SILK[3] : wave < -.5 ? SILK[1] : SILK[2]);
    }
    if (j < long - 4) for (const i of [7, 8]) sheet.tint(middle + i, cy + j + 2, .78);
  }
}
/** The brass foot of the stamp stands on (cx, y). */
export function signet(sheet: DeedPixels, cx: number, y: number): void {
  const brass = ['#3b2012', '#8a5a1e', '#c98a2c', '#eebb4c', '#ffeaa0'], wood = ['#26101a', '#5a2a22', '#8a4a2e', '#b86f3e', '#e8ab6c'];
  const row = (j: number, half: number, tones: readonly string[]): void => { for (let i = -half; i <= half; i += 1) { const t = (i + half) / (2 * half); sheet.set(cx + i, y - j, tones[Math.abs(i) === half ? 0 : t < .18 ? 3 : t < .36 ? 4 : t < .62 ? 3 : t < .82 ? 2 : 1]!); } };
  for (let j = 0; j < 8; j += 1) row(j, j === 0 || j === 7 ? 20 : 21, brass);
  for (let j = 8; j < 13; j += 1) row(j, 20 - j, brass);
  for (let j = 13; j < 50; j += 1) { const t = (j - 13) / 37; row(j, Math.max(2, Math.round(6 + 5 * Math.sin(t * Math.PI * .95 + .1) - (t < .12 ? 1 : 0))), j < 16 ? brass : wood); }
  for (let i = -5; i <= 5; i += 1) sheet.set(cx + i, y - 50, wood[0]!);
}
/** A quill whose point touches (x, y). */
export function quill(sheet: DeedPixels, x: number, y: number): void {
  for (let k = 0; k < 44; k += 1) {
    const a = x + Math.round(k * .62), b = y - k, wide = k < 13 ? 0 : Math.min(6, (k - 12) * .7, (46 - k) * .9), right = Math.floor(wide * .8);
    for (let i = -Math.floor(wide); i <= right; i += 1) if ((k * 3 + i * 5) % 17 !== 0 || Math.abs(i) <= 2) sheet.set(a + i, b, Math.abs(i) >= right ? '#7f8bab' : i < 0 ? '#ffffff' : '#d5dcec');
    sheet.set(a, b, k < 4 ? PEN : '#9c6a44');
    if (k > 3 && k < 13) sheet.set(a + 1, b, '#5f3a30');
  }
}
/** A name as a hand writes it: leaning, with a stroke below. `y` is the line it stands on, `part` how much of it is written. Answers how far it reaches. */
export function hand(sheet: DeedPixels, x: number, y: number, name: string, room: number, part = 1): number {
  const face = (['display', 'title', 'bold'] as const).find(each => deedWidth(name, each) + 14 <= room) ?? 'text', width = deedWidth(name, face), cap = deedCap(face);
  let end = 0;
  sheet.text(0, 0, name, { face, pixel: (u, v) => {
    const a = u + Math.round((cap - v) * .3);
    if (u > width * part || a > room) return;
    sheet.ink(x + a, y - cap + v, PEN); end = Math.max(end, a);
  } });
  if (part < 1) return end;
  const long = Math.min(room, width + 26);
  for (let i = -6; i < long; i += 1) { const t = i / long, row = y + 5 + Math.round(Math.sin(t * 5.2) * 2.4 - t * 3); sheet.ink(x + i, row, PEN); if (t > .3 && t < .75) sheet.ink(x + i, row + 1, PEN); }
  return end;
}
/** Words in a frame, stamped a little askew in red. */
export function stamp(sheet: DeedPixels, cx: number, cy: number, words: string): void {
  const width = deedWidth(words, 'display') + 30, height = 46;
  const mark = (i: number, j: number): void => {
    const x = cx - (width >> 1) + i, y = cy - (height >> 1) + j - Math.round((i - width / 2) * .16), dry = cloud(x / 5, y / 5) * .55 + cloud(x / 17, y / 17 + 5) * .45;
    if (dry >= .27) sheet.ink(x, y, dry > .55 ? '#8e1424' : RED, dry < .36 ? .5 : .88);
  };
  for (let j = 0; j < height; j += 1) for (let i = 0; i < width; i += 1) {
    const deep = Math.min(i, j, width - 1 - i, height - 1 - j);
    if ((deep < 3 || deep === 5) && Math.min(i, width - 1 - i) + Math.min(j, height - 1 - j) > 1) mark(i, j);
  }
  sheet.text(0, 0, words, { face: 'display', pixel: (u, v) => { mark(15 + u, 11 + v); } });
}
/** The ring where the seal will be. */
export function sealPlace(sheet: DeedPixels, cx: number, cy: number): void {
  for (let k = 0; k < 90; k += 1) if (k % 6 < 4) sheet.ink(cx + Math.round(Math.cos(k / 45 * Math.PI) * 27), cy + Math.round(Math.sin(k / 45 * Math.PI) * 27), RULE, .9);
  sheet.text(cx, cy - 4, 'Seal', { face: 'small', colour: SEPIA, align: 'center' });
}
/** Grains of paper that show through where nothing was drawn yet. */
export function empty(sheet: DeedPixels, x: number, y: number, side: number): void { for (let j = 0; j < side; j += 1) for (let i = 0; i < side; i += 1) if (chance(x + i, y + j) < .02) sheet.set(x + i, y + j, '#eed6a6'); }
