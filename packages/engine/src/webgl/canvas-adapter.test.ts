import { describe, expect, it, vi } from 'vitest';
import { createCanvas } from '@napi-rs/canvas';
import { canvasColor, multiplyMatrix, WebGLCanvasAdapter } from './canvas-adapter.js';
function setup() {
  const sink={canvas:{width:200,height:100} as HTMLCanvasElement,image:vi.fn(),fill:vi.fn(),clear:vi.fn(),vector:vi.fn(),valid:vi.fn()};
  return {sink,adapter:new WebGLCanvasAdapter(sink)};
}
describe('WebGL Canvas compatibility submission',()=>{
  it('preserves painter transform/alpha/clip through nested state scopes',()=>{
    const {sink,adapter}=setup(),c=adapter.context;
    c.translate(4,5); c.save(); c.scale(-2,3); c.globalAlpha=.3;
    c.beginPath(); c.rect(1,2,3,4); c.clip(); c.fillStyle='#ff8040'; c.fillRect(0,0,1,1);
    const state=sink.fill.mock.calls[0]![5];
    expect(state.matrix.map((value:number)=>value+0)).toEqual([-2,0,0,3,4,5]); expect(state.alpha).toBe(.3); expect(state.clip).toEqual([-4,11,2,23]);
    c.restore(); expect(adapter.snapshot().matrix).toEqual([1,0,0,1,4,5]); expect(c.globalAlpha).toBe(1); expect(adapter.snapshot().clip).toBeNull();
  });
  it('expands drawImage overloads without changing source rectangle identity',()=>{
    const {sink,adapter}=setup(),image={width:8,height:12} as HTMLCanvasElement;
    adapter.context.drawImage(image,2,3); expect(sink.image.mock.calls[0]!.slice(1,9)).toEqual([0,0,8,12,2,3,8,12]);
    adapter.context.drawImage(image,1,2,3,4,5,6,7,8); expect(sink.image.mock.calls[1]!.slice(1,9)).toEqual([1,2,3,4,5,6,7,8]);
  });
  it('fails unsupported drawing explicitly and clears all state between frames',()=>{
    const {adapter}=setup(),c=adapter.context;
    expect(()=>c.putImageData({} as ImageData,0,0)).toThrow('webgl_unsupported_canvas:putImageData');
    expect(()=>{c.shadowBlur=2;}).toThrow('webgl_unsupported_canvas_property:shadowBlur');
    expect(()=>{c.globalCompositeOperation='destination-out';}).toThrow('webgl_unsupported_composite');
    expect(()=>{c.filter='blur(2px)';}).toThrow('webgl_unsupported_filter');
    c.save(); c.globalAlpha=.2; adapter.reset(); c.restore(); expect(c.globalAlpha).toBe(1);
  });
  it('treats source-atop as source-over, which it equals on an opaque world',()=>{
    const {adapter}=setup(); adapter.context.globalCompositeOperation='source-atop';
    expect(adapter.snapshot().composite).toBe('source-over');
  });
  it('paints strokes, gradients and labels on one small scratch surface in submission order',()=>{
    const surfaces:{width:number}[]=[];
    vi.stubGlobal('document',{createElement:()=>{const made=createCanvas(1,1);surfaces.push(made);return made;}});
    try {
      const {sink,adapter}=setup(),c=adapter.context;
      const shot=()=>{const [image,bounds]=sink.vector.mock.lastCall!; return {bounds,
        at:(x:number,y:number)=>[...image.getContext('2d').getImageData(x-bounds.x,y-bounds.y,1,1).data]};};
      c.translate(10,20); c.scale(2,2); c.strokeStyle='#ff0000'; c.lineWidth=2; c.beginPath(); c.moveTo(5,5); c.lineTo(25,5); c.stroke();
      let paint=shot(); expect(paint.at(40,30)).toEqual([255,0,0,255]); expect(paint.at(40,34)[3]).toBe(0);
      expect(paint.bounds.width).toBeLessThan(80); expect(paint.bounds.height).toBeLessThan(40);
      c.fillStyle='#00ff00'; c.beginPath(); c.arc(30,10,6,0,Math.PI*2); c.fill();
      paint=shot(); expect(paint.at(70,40)).toEqual([0,255,0,255]); expect(paint.at(70,33)).toEqual([0,255,0,255]);
      const fade=c.createRadialGradient(40,10,0,40,10,8); fade.addColorStop(0,'#0000ff'); fade.addColorStop(1,'#0000ff00');
      c.save(); c.globalAlpha=.5; c.fillStyle=fade; c.fillRect(32,2,16,16); c.restore();
      paint=shot(); expect(paint.at(90,40)[3]).toBeGreaterThan(220); expect(paint.at(76,40)[3]).toBeLessThan(60);
      // Item alpha belongs to the submitted quad, never to the scratch pixels.
      expect(sink.vector.mock.calls).toHaveLength(3); expect(c.fillStyle).toBe('#00ff00');
      c.beginPath(); c.arc(-500,-500,5,0,7); c.fill(); expect(sink.vector.mock.calls).toHaveLength(3);
      expect(surfaces).toHaveLength(1); adapter.dispose(); expect(adapter.surface.bytes).toBe(0);
    } finally { vi.unstubAllGlobals(); }
  });
  it('parses alpha colors and composes affine transforms',()=>{
    expect(canvasColor('#f008')).toEqual([1,0,0,136/255]); expect(canvasColor('rgba(32,64,128,0.5)')).toEqual([32/255,64/255,128/255,.5]);
    expect(multiplyMatrix([2,0,0,3,4,5],[1,0,0,1,6,7])).toEqual([2,0,0,3,16,26]);
    expect(()=>canvasColor('url(secret)')).toThrow('webgl_unsupported_color');
  });
});
