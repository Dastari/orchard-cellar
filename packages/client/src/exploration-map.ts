import type { Exploration } from './exploration.js';
import { BIOME_COLORS } from '@orchard/engine/terrain-sampling';

type Point = { x: number; y: number };
export type MapTool = 'compass' | 'field_map';

export function navigationTool(rows: Iterable<{itemKind: string; quantity: number}>): MapTool | null {
  let compass = false;
  for (const row of rows) {
    if (row.quantity <= 0) continue;
    if (row.itemKind === 'field_map') return 'field_map';
    if (row.itemKind === 'compass') compass = true;
  }
  return compass ? 'compass' : null;
}

export class ChartView {
  zoom = 4;
  constructor(readonly width: number, readonly height: number, public x: number, public y: number) {}
  scale(w: number, h: number) { return Math.min(w / this.width, h / this.height) * this.zoom; }
  move(dx: number, dy: number) {
    this.x = Math.min(this.width, Math.max(0, this.x + dx));
    this.y = Math.min(this.height, Math.max(0, this.y + dy));
  }
  magnify(factor: number, offsetX = 0, offsetY = 0) {
    const before = this.zoom;
    this.zoom = Math.max(1, Math.min(64, before * factor));
    this.move(offsetX * (1 - before / this.zoom), offsetY * (1 - before / this.zoom));
  }
}

// Only the remembered atlas is available here. Panning cannot ask the world
// for another region or reveal an actor, resource update or unseen biome.
export function chartPixels(cells: Uint8Array, pixels: Uint8ClampedArray) {
  const palette = [0, ...BIOME_COLORS.map(c => parseInt(c.slice(1), 16))];
  palette[254] = 0xb45032;
  palette[255] = 0xffd592;
  let known = 0;
  for (let i = 0; i < cells.length; i++) {
    const rgb = palette[cells[i]!];
    if (!rgb) continue;
    known++;
    pixels[4*i] = rgb >> 16;
    pixels[4*i+1] = (rgb >> 8) & 255;
    pixels[4*i+2] = rgb & 255;
    pixels[4*i+3] = 255;
  }
  return known;
}

export function openExplorationMap(memory: Exploration, player: Point, tool: MapTool, onClose: () => void) {
  const dialog = document.createElement('dialog');
  const isMap = tool === 'field_map';
  dialog.className = 'exploration-map';
  const title = isMap ? 'Field Map' : 'Pocket Compass';
  dialog.setAttribute('aria-label', title);
  const header = document.createElement('header');
  const name = document.createElement('strong');
  name.textContent = title;
  const status = document.createElement('span');
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-label', isMap ? 'Discovered land and buildings. Drag or use arrow keys to pan.' : 'North is up');
  const footer = document.createElement('footer');
  dialog.append(header, canvas, footer);
  header.append(name, status);
  const view = new ChartView(memory.width, memory.height, player.x, player.y);
  const sheet = document.createElement('canvas');
  let version = -1;
  function draw() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, w, h);
    if (isMap) {
      if (version !== memory.revision) {
        sheet.width = memory.width;
        sheet.height = memory.height;
        const ink = sheet.getContext('2d')!;
        const page = ink.createImageData(sheet.width, sheet.height);
        const seen = chartPixels(memory.cells, page.data);
        ink.putImageData(page, 0, 0);
        status.textContent = (100 * seen / memory.cells.length).toFixed(1) + '% charted';
        version = memory.revision;
      }
      const s = view.scale(w, h);
      const x = Math.round(w / 2 - view.x * s), y = Math.round(h / 2 - view.y * s);
      ctx.strokeStyle = '#ae754a';
      ctx.strokeRect(x, y, sheet.width*s, sheet.height*s);
      ctx.drawImage(sheet, x, y, sheet.width*s, sheet.height*s);
      ctx.beginPath();
      ctx.arc(x + player.x*s, y + player.y*s, 6, 0, Math.PI*2);
      ctx.fillStyle = '#fff9ce'; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = '#702723'; ctx.stroke();
    }
    const cx = isMap ? w-36 : w/2, cy = isMap ? 39 : h/2;
    const radius = isMap ? 18 : Math.min(w, h)*0.30;
    ctx.fillStyle = '#293f43'; ctx.strokeStyle = '#c98c44'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI*2); ctx.fill(); ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = 'bold 15px monospace';
    for (const [label,dx,dy] of [['N',0,-1],['E',1,0],['S',0,1],['W',-1,0]] as const) {
      if (!isMap || label === 'N') {
        ctx.fillStyle = '#45261f';
        ctx.fillText(label, cx + dx*(radius+12), cy + dy*(radius+12));
      }
      ctx.fillStyle = label === 'N' ? '#ff7652' : '#ffe8aa';
      ctx.beginPath(); ctx.moveTo(cx+dy*radius*.2, cy+dx*radius*.2);
      ctx.lineTo(cx+dx*radius*.9, cy+dy*radius*.9);
      ctx.lineTo(cx-dy*radius*.2, cy-dx*radius*.2); ctx.fill();
    }
  }
  const center = () => { view.x = player.x; view.y = player.y; view.zoom = 4; draw(); };
  const fit = () => { view.x = memory.width/2; view.y = memory.height/2; view.zoom = 1; draw(); };
  const zoom = (factor: number) => { view.magnify(factor); draw(); };
  function button(parent: HTMLElement, label: string, action: () => void, hint = label) {
    const control = document.createElement('button');
    control.textContent = label;
    control.setAttribute('aria-label', hint);
    control.onclick = action;
    parent.append(control);
  }
  button(header, '×', () => dialog.close(), 'Close');
  const coords = document.createElement('span');
  const updateCoordinates = () => {
    coords.textContent = 'You · ' + Math.floor(player.x) + ', ' + Math.floor(player.y);
  };
  updateCoordinates();
  if (isMap) {
    button(footer, '−', () => zoom(.5), 'Zoom out');
    button(footer, '+', () => zoom(2), 'Zoom in');
    button(footer, 'Fit', fit);
    button(footer, 'You', center, 'Centre on you');
    let drag: (Point & { id: number }) | undefined;
    canvas.onpointerdown = e => {
      if (drag || e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
    };
    canvas.onpointermove = e => {
      if (drag?.id !== e.pointerId) return;
      const s = view.scale(canvas.width, canvas.height);
      view.move((drag.x-e.clientX)/s,(drag.y-e.clientY)/s);
      drag.x = e.clientX; drag.y = e.clientY; draw();
    };
    canvas.onlostpointercapture = e => { if (e.pointerId === drag?.id) drag = undefined; };
    canvas.onwheel = e => {
      e.preventDefault();
      const s = view.scale(canvas.width, canvas.height);
      view.magnify(e.deltaY < 0 ? 2 : .5, (e.offsetX-canvas.width/2)/s, (e.offsetY-canvas.height/2)/s);
      draw();
    };
  } else {
    status.textContent = 'North is up';
    const hint = document.createElement('span');
    hint.textContent = 'Add parchment and ink at a workbench to make a Field Map.';
    footer.append(hint);
  }
  footer.append(coords);
  dialog.onkeydown = event => {
    event.stopPropagation();
    if (event.key === 'Escape' || event.code === 'KeyM') {
      event.preventDefault(); if (!event.repeat) dialog.close();
    } else if (isMap) {
      const step = 48 / view.scale(canvas.width, canvas.height);
      switch (event.key) {
        case 'Home': center(); break;
        case '+': case '=': zoom(2); break;
        case '-': zoom(.5); break;
        case 'ArrowLeft': view.move(-step,0); break;
        case 'ArrowRight': view.move(step,0); break;
        case 'ArrowDown': view.move(0,step); break;
        case 'ArrowUp': view.move(0,-step); break;
        default: return;
      }
      event.preventDefault(); draw();
    }
  };
  const resize = new ResizeObserver(draw);
  dialog.onclose = () => { resize.disconnect(); dialog.remove(); onClose(); };
  document.body.append(dialog);
  dialog.showModal();
  resize.observe(canvas);
  draw();
  return {
    close: () => dialog.close(),
    refresh(x: number, y: number) {
      const moved = player.x !== x || player.y !== y;
      if (moved) {
        player.x = x;
        player.y = y;
        updateCoordinates();
      }
      if (isMap && (moved || version !== memory.revision)) draw();
    },
  };
}
