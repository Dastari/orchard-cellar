import { describe, expect, it, vi } from 'vitest';
import { WorldTextures } from './textures.js';
import { markCanvasRevision } from './hooks.js';
function mockGL() {
  const gl={TEXTURE0:10,TEXTURE1:11,TEXTURE_2D:1,RGBA:2,UNSIGNED_BYTE:3,MAX_TEXTURE_SIZE:4,NO_ERROR:0,
    createTexture:vi.fn(()=>({})),deleteTexture:vi.fn(),activeTexture:vi.fn(),bindTexture:vi.fn(),pixelStorei:vi.fn(),texImage2D:vi.fn(),texParameteri:vi.fn(),getError:vi.fn(()=>0),getParameter:vi.fn(()=>4096)};
  return {gl:gl as unknown as WebGL2RenderingContext,calls:gl};
}
describe('WebGL texture input ownership',()=>{
  it('uploads each immutable page once, revises explicitly and disposes all bytes',()=>{
    const {gl,calls}=mockGL(),textures=new WorldTextures(gl),page={width:512,height:2048} as HTMLCanvasElement;
    const a=textures.page(page,1);expect(textures.page(page,1)).toBe(a);expect(calls.texImage2D).toHaveBeenCalledTimes(1);
    textures.page(page,2);expect(calls.texImage2D).toHaveBeenCalledTimes(2);expect(textures.bytes).toBe(4*1024*1024);
    textures.dispose();expect(textures.count).toBe(0);expect(textures.bytes).toBe(0);expect(calls.deleteTexture).toHaveBeenCalledTimes(1);
  });
  it('recreates identities after context restoration and forces a fresh upload',()=>{
    const {gl,calls}=mockGL(),textures=new WorldTextures(gl),page={width:8,height:8} as HTMLCanvasElement;
    const entry=textures.page(page,7),old=entry.texture;textures.invalidate();expect(entry.texture).not.toBe(old);
    textures.page(page,7);expect(textures.uploads).toBe(2);expect(textures.bytes).toBe(256);expect(calls.createTexture).toHaveBeenCalledTimes(2);
  });
  it('rejects pages too large for the budget or the device before allocation',()=>{
    const {gl,calls}=mockGL(),textures=new WorldTextures(gl,undefined,1000);
    expect(()=>textures.page({width:8,height:8} as HTMLCanvasElement)).toThrow('webgl_texture_size');
    expect(()=>textures.page({width:4097,height:1} as HTMLCanvasElement)).toThrow('webgl_texture_size');
    expect(calls.createTexture).not.toHaveBeenCalled();expect(textures.bytes).toBe(0);
  });
  it('updates a mutable image whose dimensions changed without retaining the old allocation',()=>{
    const {gl,calls}=mockGL(),textures=new WorldTextures(gl),page={width:8,height:8} as HTMLCanvasElement;
    textures.page(page,1);page.width=16;textures.page(page,2);expect(textures.bytes).toBe(512);expect(textures.count).toBe(1);expect(calls.deleteTexture).toHaveBeenCalledTimes(1);
  });
  it('evicts the oldest pages at the budget and warns the batch that still samples them',()=>{
    const {gl,calls}=mockGL(),written:unknown[]=[],textures=new WorldTextures(gl,(entry)=>written.push(entry),4*4*4*4);
    const page=()=>({width:4,height:4} as HTMLCanvasElement);
    const first=textures.page(page());for(let i=0;i<3;i++)textures.page(page());
    expect(written).toEqual([]);textures.page(page());
    expect(written).toEqual([first]);expect(textures.count).toBe(4);expect(textures.bytes).toBe(256);expect(calls.deleteTexture).toHaveBeenCalledTimes(1);
  });
  it('keeps pages that are still drawn when others are out of use, and frees a page on request',()=>{
    const {gl,calls}=mockGL(),textures=new WorldTextures(gl,undefined,4*4*4*4),page=()=>({width:4,height:4} as HTMLCanvasElement);
    const first=page(),second=page();textures.begin();textures.page(first);textures.page(second);textures.page(page());textures.page(page());
    textures.begin();const entry=textures.page(first);textures.page(page());
    expect(textures.count).toBe(4);expect(textures.page(first)).toBe(entry);
    textures.release(first);textures.release(second);expect(textures.count).toBe(3);expect(textures.bytes).toBe(192);expect(calls.deleteTexture).toHaveBeenCalledTimes(2);
  });
  it('uploads a canvas once per revision its producer marks and on every draw when unmarked',()=>{
    class Canvas {width=8;height=8;}
    vi.stubGlobal('HTMLCanvasElement',Canvas);
    try {
      const {gl}=mockGL(),textures=new WorldTextures(gl),baked=new Canvas() as HTMLCanvasElement,loose=new Canvas() as HTMLCanvasElement;
      markCanvasRevision(baked);textures.page(baked);textures.page(baked);expect(textures.uploads).toBe(1);
      markCanvasRevision(baked,1);textures.page(baked);textures.page(baked);expect(textures.uploads).toBe(2);
      textures.page(loose);textures.page(loose);expect(textures.uploads).toBe(4);
    } finally {vi.unstubAllGlobals();}
  });
});

describe('texture disposal failures',()=>{
  it('releases retained identities and attempts every page deletion after one throws',()=>{
    const {gl,calls}=mockGL(),textures=new WorldTextures(gl);
    textures.page({width:8,height:8} as HTMLCanvasElement);textures.page({width:8,height:8} as HTMLCanvasElement);
    calls.deleteTexture.mockImplementationOnce(()=>{throw new Error('first deletion failed');});
    expect(()=>textures.dispose()).toThrow(AggregateError);expect(calls.deleteTexture).toHaveBeenCalledTimes(2);expect(textures.count).toBe(0);expect(textures.bytes).toBe(0);
  });
});
