import type { MapRegion } from '@orchard/sim';
import type { SeaKnown } from '@orchard/sim/sea-chart';
import { drawOutlinedPixelText, drawPixelText, measurePixelText, type PixelUi } from '@orchard/ui';
import { chartNames } from './exploration-map-names.js';
import type { Exploration } from './exploration.js';
import { CHART_RIM, chartFrame, chartPlace, LAND_SEEN, NOT_SEEN, paintSeaChart, streamNamePlace, WATER_SEEN, type ChartFrame } from './sea-chart-sheet.js';

type Point = { readonly x: number; readonly y: number };
/** The open sheet of the Sea Chart (wiki Roadmap/Instruments): the sea dims, and the paper lies over it. */

/** What one remembers of a tile: nothing, water or dry ground. */
export function chartSight({ cells, width, height }: Pick<Exploration, 'cells' | 'width' | 'height'>, waters: ReadonlySet<number>): (tileX: number, tileY: number) => number {
  return (x, y) => {
    const value = x < 0 || y < 0 || x >= width || y >= height ? 0 : cells[y * width + x]!;
    return value === 0 ? NOT_SEEN : waters.has(value) ? WATER_SEEN : LAND_SEEN;
  };
}

/** The sheet, in pixels of the screen: how large one pixel of the paper is, how large the letters are, and where it lies. */
export function chartSheet(width: number, height: number, density: number): { readonly pixel: number; readonly letter: number; readonly x: number; readonly y: number; readonly columns: number; readonly rows: number } {
  const pixel = Math.max(1, Math.min(4, Math.round(Math.min(width, height * 1.2) / 760))), letter = Math.max(pixel, Math.round(1.4 * density));
  const top = 20 * letter + Math.round(12 * density), foot = Math.round(64 * density), edge = Math.round(8 * density);
  const inWidth = Math.max(120, Math.floor((width - edge * 2) / pixel)), inHeight = Math.max(120, Math.floor((height - top - foot) / pixel));
  // On paper of any other shape there would be more empty paper than chart.
  const columns = Math.min(inWidth, Math.round(inHeight * 1.35)), rows = Math.min(inHeight, Math.round(columns * 1.15));
  return { pixel, letter, columns, rows, x: Math.floor((width - columns * pixel) / 2), y: top + Math.max(0, Math.floor((height - top - foot - rows * pixel) / 2)) };
}

export interface SeaChartView {
  readonly fonts: PixelUi; readonly title: string; readonly memory: Exploration; readonly waters: ReadonlySet<number>; readonly regions: () => readonly MapRegion[];
  /** Read anew for each drawing, so that a stream one draws appears on the open sheet. */ readonly known: () => SeaKnown;
  /** In tiles. */ readonly place: () => Point;
  /** One's own place is on the paper only for those who learned it. */ readonly marked: () => boolean;
}
export function openSeaChart(view: SeaChartView, onClose: () => void) {
  const dialog = document.createElement('dialog'), canvas = document.createElement('canvas'), footer = document.createElement('footer');
  dialog.className = 'sea-chart'; dialog.setAttribute('aria-label', view.title);
  const sheet = document.createElement('canvas');
  let frame: ChartFrame | undefined, close: Point | null = null, shown: { known: SeaKnown; revision: number; close: Point | null; columns: number; rows: number } | undefined;
  const label = (context: CanvasRenderingContext2D, text: string, x: number, y: number, letter: number, color: string, font: 'body' | 'bold', taken: { x: number; y: number; width: number }[], from: number, to: number): void => {
    const width = measurePixelText(text, letter, font), at = Math.max(from + width / 2, Math.min(to - width / 2, x)), box = { x: at - width / 2, y: y - 5 * letter, width };
    if (taken.some(other => box.x < other.x + other.width + 4 * letter && other.x < box.x + box.width + 4 * letter && Math.abs(box.y - other.y) < 10 * letter)) return;
    taken.push(box);
    drawOutlinedPixelText(context, view.fonts, text, Math.round(at - width / 2), Math.round(box.y), { scale: letter, color, font, outlineColor: '#e4cd9a' });
  };
  const draw = (): void => {
    const density = window.devicePixelRatio || 1, width = Math.round(canvas.clientWidth * density), height = Math.round(canvas.clientHeight * density), context = canvas.getContext('2d');
    if (width === 0 || height === 0 || context === null) return;
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const { pixel, letter, x, y, columns, rows } = chartSheet(width, height, density), known = view.known(), me = view.marked() ? view.place() : null;
    if (shown?.known !== known || shown.revision !== view.memory.revision || shown.close !== close || shown.columns !== columns || shown.rows !== rows) {
      sheet.width = columns; sheet.height = rows; frame = chartFrame(columns, rows, known, me, close); shown = { known, revision: view.memory.revision, close, columns, rows };
      const pencil = sheet.getContext('2d')!, image = pencil.createImageData(columns, rows);
      paintSeaChart(frame, { ...known, seen: chartSight(view.memory, view.waters) }, image.data); pencil.putImageData(image, 0, 0);
    }
    context.imageSmoothingEnabled = false; context.clearRect(0, 0, width, height);
    context.fillStyle = '#00000066'; context.fillRect(x + 5 * pixel, y + 6 * pixel, columns * pixel, rows * pixel);
    context.drawImage(sheet, x, y, columns * pixel, rows * pixel);
    drawPixelText(context, view.fonts, view.title, Math.round(x + (columns * pixel - measurePixelText(view.title, letter, 'header')) / 2), y - 18 * letter, { scale: letter, color: '#ffe8c4', font: 'header' });
    const from = x + (CHART_RIM + 3) * pixel, to = x + (columns - CHART_RIM - 3) * pixel, taken: { x: number; y: number; width: number }[] = [], open = (px: number, py: number): boolean => px > CHART_RIM && py > CHART_RIM && px < columns - CHART_RIM && py < rows - CHART_RIM;
    for (const stream of known.streams) { const [px, py] = streamNamePlace(stream, frame!); if (open(px, py)) label(context, stream.name, x + px * pixel, y + py * pixel, letter, '#2f5f78', 'body', taken, from, to); }
    for (const { text, x: tileX, y: tileY, kind } of chartNames(view.regions(), view.memory.cells, view.memory.width)) {
      const [px, py] = chartPlace(frame!, tileX, tileY);
      if (kind === 'region' && open(px, py)) label(context, text, x + px * pixel, y + py * pixel, letter, '#3f2832', 'bold', taken, from, to);
    }
    const [px, py] = me === null ? [-1, -1] : chartPlace(frame!, me.x, me.y);
    if (open(px, py)) for (const [radius, colour] of [[5, '#3f2832'], [3.4, '#e5533d']] as const) { context.beginPath(); context.arc(x + px * pixel, y + py * pixel, radius * pixel, 0, Math.PI * 2); context.fillStyle = colour; context.fill(); }
  };
  const button = (words: string, act: (self: HTMLButtonElement) => void): HTMLButtonElement => { const made = document.createElement('button'); made.textContent = words; made.onclick = () => act(made); footer.append(made); return made; };
  const look = (at: Point | null): void => { close = at; closer.textContent = at === null ? 'Look closer' : 'Whole chart'; canvas.setAttribute('aria-label', at === null ? 'All the water you have sailed. Press a place to look closer.' : 'A part of the chart. Press it to see all of it again.'); draw(); };
  const closer = button('Look closer', () => look(close === null ? view.place() : null));
  button('Close', () => dialog.close());
  canvas.onclick = event => {
    if (frame === undefined) return;
    if (close !== null) { look(null); return; }
    const box = canvas.getBoundingClientRect(), density = canvas.width / box.width, { pixel, x, y, columns, rows } = chartSheet(canvas.width, canvas.height, window.devicePixelRatio || 1);
    const px = ((event.clientX - box.left) * density - x) / pixel, py = ((event.clientY - box.top) * density - y) / pixel;
    if (px < 0 || py < 0 || px >= columns || py >= rows) dialog.close();
    else look({ x: frame.left + px * frame.tiles, y: frame.top + py * frame.tiles });
  };
  dialog.onkeydown = event => {
    event.stopPropagation();
    if (event.key === 'Escape' || event.code === 'KeyM') { event.preventDefault(); if (!event.repeat) dialog.close(); }
    else if (event.key === '+' || event.key === '=' || event.key === '-') { event.preventDefault(); look(event.key === '-' ? null : view.place()); }
  };
  const resize = new ResizeObserver(draw);
  dialog.onclose = () => { resize.disconnect(); dialog.remove(); onClose(); };
  dialog.append(canvas, footer); document.body.append(dialog); dialog.showModal(); resize.observe(canvas); look(null);
  let last = '';
  return {
    close: () => dialog.close(),
    /** Asked every frame; draws only when something on the paper changed. */
    refresh(): void {
      const { x, y } = view.place(), now = `${view.marked() ? `${Math.floor(x)},${Math.floor(y)}` : ''}`;
      if (now === last && shown?.known === view.known() && shown.revision === view.memory.revision) return;
      last = now; draw();
    },
  };
}
