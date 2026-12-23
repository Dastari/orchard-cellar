import { createCanvas, ImageData } from '@napi-rs/canvas';
Object.assign(globalThis, { ImageData, document: { createElement: () => createCanvas(1, 1) } });
const { PortalArt, createPortalView } = await import('@orchard/engine/portal-art');
const art = new PortalArt(), pic = { width: 128, height: 122, x: 64, y: 62, data: new Uint8ClampedArray(128*122*4).fill(120) };
const doors = [1,2,3].map(id => ({ ...createPortalView(id), id, begun: 0, opened: 1, closes: 100000, picture: pic }));
let worst = 0, n = 0; const t0 = performance.now();
for (let f = 0; f < 1800; f++) { const a = performance.now(); art.beginFrame(); for (const d of doors) { d.tick = 40 + f / 3; d.lookX = Math.sin(f/50); if (f % 90 === 0) d.ripples.push(d.tick); art.door(d, 2); art.sign(d, 2); } const b = performance.now() - a; if (f > 100 && b > worst) worst = b; n++; }
console.log('three doors, ms per frame', ((performance.now() - t0) / n).toFixed(3), 'worst', worst.toFixed(2), 'painted', art.painted);
