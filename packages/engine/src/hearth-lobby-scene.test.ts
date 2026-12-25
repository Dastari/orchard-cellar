import {readFileSync} from 'node:fs';
import {describe,it,expect} from 'vitest';
import {bootstrapContentRegistry,HEARTH_LOBBY_TORCHES} from '@orchard/sim';
import {DELVE_THINGS,delveLobbyLights,enqueueHearthLobbyFurniture,hearthLobbyPointLights} from './hearth-lobby-scene.js';
import type {OverworldArt} from './overworld-art.js';
import type {WorldDepthItem} from './renderer.js';

describe('lobby permanent lighting',()=>{
  it('attaches every flame to the same foot and depth anchor as its native fixture',()=>{
    const queue:WorldDepthItem[]=[];
    // Deferred draw closures let the geometry contract run without a browser.
    enqueueHearthLobbyFurniture({} as CanvasRenderingContext2D,{} as OverworldArt,bootstrapContentRegistry(),0,0,3,
      (_x,_y,item)=>queue.push(item));
    const lights=hearthLobbyPointLights(120n);
    expect(lights).toHaveLength(HEARTH_LOBBY_TORCHES.length);
    HEARTH_LOBBY_TORCHES.forEach((torch,index)=>{
      const light=lights[index]!;
      const sprite=queue.find(item=>item.tie===`hearth-lobby:torch:${torch.id}`)!;
      expect(light.worldX).toBe(torch.tileX*16+8);
      expect(light.receiverDirectionWorldY).toBe(sprite.footY);
      expect(light.worldY).toBe(sprite.footY-15);
      expect(light.profile).toBe('flame');
      expect(light.radiusTiles).toBeGreaterThan(0);
    });
  });
  it('keeps flame sampling deterministic across reconnects and large authority ticks',()=>{
    for(const tick of [0n,120n,9_007_199_254_740_999n]){
      const lights=hearthLobbyPointLights(tick);
      expect(lights).toEqual(hearthLobbyPointLights(tick));
      for(const light of lights){
        expect(Number.isFinite(light.worldY)).toBe(true);
        expect(light.strengthPerMille).toBeGreaterThanOrEqual(970);
        expect(light.strengthPerMille).toBeLessThanOrEqual(1030);
      }
    }
  });
  it('plays every frame the things of the hall were painted with, and no more',()=>{
    for(const [kind,thing] of Object.entries(DELVE_THINGS)){
      const sheet=JSON.parse(readFileSync(new URL(`../../assets/props/delves/${thing.asset}.sprite.json`,import.meta.url),'utf8')) as {frames:Readonly<Record<string,readonly unknown[]>>};
      expect([kind,thing.frames]).toEqual([kind,Object.values(sheet.frames)[0]!.length]);
    }
  });
  it('goes down through the shaft in the hall, and keeps the door where a hall has none',()=>{
    const base=bootstrapContentRegistry(),ties=(registry:typeof base)=>{
      const queue:WorldDepthItem[]=[];
      enqueueHearthLobbyFurniture({} as CanvasRenderingContext2D,{} as OverworldArt,registry,0,0,3,(_x,_y,item)=>queue.push(item));
      return queue.map(item=>item.tie);
    };
    expect(ties(base)).toContain('hearth-lobby:delve-shaft');
    expect(ties(base)).not.toContain('hearth-lobby:door:descent');
    const space=[...base.spaces.values()].find(row=>row.generator==='delve_lobby')!;
    const without={...base,spaces:new Map(base.spaces).set(space.id,{...space,hearthLobby:{...space.hearthLobby!,fixtures:space.hearthLobby!.fixtures.filter(row=>row[2]!=='delve_shaft')}})};
    expect(ties(without)).toContain('hearth-lobby:door:descent');
    expect(delveLobbyLights(5n,base).length).toBeGreaterThan(delveLobbyLights(5n,without).length);
  });
  it('renders nothing when an authored lobby object edge is unavailable',()=>{
    const base=bootstrapContentRegistry(),objects=new Map(base.objects);
    objects.delete('object:standing_torch');
    const registry={...base,objects};
    const queue:WorldDepthItem[]=[];
    enqueueHearthLobbyFurniture({} as CanvasRenderingContext2D,{} as OverworldArt,registry,0,0,3,
      (_x,_y,item)=>queue.push(item));
    expect(queue).toEqual([]);
    expect(hearthLobbyPointLights(120n,registry)).toEqual([]);
  });
});
