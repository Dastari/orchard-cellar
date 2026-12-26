import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {describe,it,expect} from 'vitest';
import {cellarLadderApproachClear,cellarLadderPortal,cellarPlayableTile,CELLAR_ENTRY_TILE,CELLAR_EXIT_TILE,
  hearthLobbyPortalApproachClear,movePlayer,PLAYER_HITBOX_FOOT_OFFSET,RESIDENCE_TRAPDOOR_TILE,residencePlayableTile,
  TILE_SIZE_FIXED,type CollisionMap,type PlayerState} from '@orchard/sim';

const source=ts.createSourceFile('overworld-main.ts',readFileSync(new URL('./overworld-main.ts',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true);
const declaration=source.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='targetPortal');
if(!declaration)throw new Error('targetPortal missing');
function fixture(){
  const unit=TILE_SIZE_FIXED;
  const position={spaceId:0,x:12*unit,y:10.5*unit,facing:'up'};
  const portal={kind:'hearth_lobby_exit',fromSpace:0,fromTileX:10,fromTileY:10,toSpace:65532};
  const collision={width:32,height:32,blocked:new Uint8Array(1024),elevations:new Int16Array(1024)} satisfies CollisionMap;
  const active={generator:'island'};
  const dependencies={network:{ownPosition:()=>position},TILE_SIZE_FIXED,hearthLobbyPortalApproachClear,
    cellarLadderApproachClear,cellarLadderPortal,farmLandDoor:()=>false,
    authoredSpacePortalPrompt:()=>({authored:false,prompt:null}),
    activeSpaceDefinition:active,
    runtimeHearthLobbyDefinition:(_registry:unknown,id:number)=>id===65532
      ||(id===0&&active.generator==='delve_lobby')?{}:null,
    runtimeSpaceDefinition:(_registry:unknown,id:number)=>({spaceId:id,
      generator:id===65532?'delve_lobby':'island'}),
    worldCollision:collision};
  const target=new Function(...Object.keys(dependencies),ts.transpileModule(`${declaration!.getText(source)}\nreturn targetPortal;`,{
    compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText)(...Object.values(dependencies));
  return {position,portal,collision,active,unit,target:()=>target({portals:[portal],content:{registry:null}})};
}
describe('lobby portal prompt parity',()=>{
  it('shows the exact positive radial boundary and hides a square corner and upper cliff',()=>{
    const f=fixture();expect(f.target()).toBe(f.portal);
    f.position.x=11.9*f.unit;f.position.y=11.9*f.unit;expect(f.target()).toBeNull();
    f.position.x=11.5*f.unit;f.position.y=10.5*f.unit;f.collision.elevations[10*32+11]=1;
    expect(f.target()).toBeNull();
  });
  it('prompts the cellar ladder at the foot and pressed against the wall when facing north, and prompts the trapdoor across its approach',()=>{
    const f=fixture();f.portal.toSpace=1;f.portal.kind='cellar_exit:toby';
    f.position.x=10.5*f.unit;f.position.y=11.5*f.unit;expect(f.target()).toBe(f.portal);
    for(const facing of ['down','left','right','upLeft','upRight','idle']){
      f.position.facing=facing;expect(f.target()).toBeNull();
    }
    f.position.facing='up';
    // Pressed against the north wall under the ladder (BUG-217): anchor lies on fromTileY + 0.75.
    f.position.y=10.75*f.unit;expect(f.target()).toBe(f.portal);
    f.position.y=10.5*f.unit;expect(f.target()).toBe(f.portal);
    f.position.y=9.5*f.unit;expect(f.target()).toBeNull();
    f.position.y=12.5*f.unit;expect(f.target()).toBeNull();
    f.position.y=11.5*f.unit;f.position.x=11.5*f.unit;expect(f.target()).toBeNull();
    f.position.x=9.5*f.unit;expect(f.target()).toBeNull();
    f.position.y=10.75*f.unit;f.position.x=11.5*f.unit;expect(f.target()).toBeNull();
    f.position.x=9.5*f.unit;expect(f.target()).toBeNull();

    // Real movement against the cellar north wall keeps the prompt active until stopped.
    f.portal.fromTileX=CELLAR_EXIT_TILE.tileX;f.portal.fromTileY=CELLAR_EXIT_TILE.tileY;
    const originX=CELLAR_EXIT_TILE.tileX-4,originY=CELLAR_EXIT_TILE.tileY-4,size=12;
    const cellarBlocked=new Uint8Array(size*size);
    for(let y=0;y<size;y+=1)for(let x=0;x<size;x+=1)cellarBlocked[y*size+x]=cellarPlayableTile(originX+x,originY+y)?0:1;
    const cellarMap:CollisionMap={width:size,height:size,originX,originY,blocked:cellarBlocked};
    let climber:PlayerState={position:{x:CELLAR_ENTRY_TILE.tileX*f.unit+f.unit/2,y:CELLAR_ENTRY_TILE.tileY*f.unit+f.unit/2+PLAYER_HITBOX_FOOT_OFFSET},facing:'up',moving:true,location:'estate'};
    for(let step=0;step<80;step+=1){
      const prevY=climber.position.y;
      climber=movePlayer(climber,'up',cellarMap);
      f.position.x=climber.position.x;f.position.y=climber.position.y;f.position.facing=climber.facing;
      expect(f.target()).toBe(f.portal);
      if(climber.position.y===prevY)break;
    }
    expect(f.position.y).toBe(CELLAR_EXIT_TILE.tileY*f.unit+192);

    // Same walk check for the way down through the residence trapdoor.
    f.portal.kind='cellar_enter:toby';
    f.portal.fromTileX=RESIDENCE_TRAPDOOR_TILE.tileX;f.portal.fromTileY=RESIDENCE_TRAPDOOR_TILE.tileY;
    const resBlocked=new Uint8Array(16*16);
    for(let y=0;y<16;y+=1)for(let x=0;x<16;x+=1)resBlocked[y*16+x]=residencePlayableTile(x,y,0)?0:1;
    const resMap:CollisionMap={width:16,height:16,blocked:resBlocked};
    let visitor:PlayerState={position:{x:RESIDENCE_TRAPDOOR_TILE.tileX*f.unit+f.unit/2,y:(RESIDENCE_TRAPDOOR_TILE.tileY+1)*f.unit+f.unit/2+PLAYER_HITBOX_FOOT_OFFSET},facing:'up',moving:true,location:'estate'};
    f.position.x=visitor.position.x;f.position.y=visitor.position.y;f.position.facing=visitor.facing;
    expect(f.target()).toBe(f.portal);
    for(let step=0;step<16;step+=1)visitor=movePlayer(visitor,'up',resMap);
    f.position.x=visitor.position.x;f.position.y=visitor.position.y;f.position.facing=visitor.facing;
    expect(f.target()).toBe(f.portal);
    for(let step=0;step<40;step+=1)visitor=movePlayer(visitor,'right',resMap);
    f.position.x=visitor.position.x;f.position.y=visitor.position.y;f.position.facing=visitor.facing;
    expect(f.target()).toBe(f.portal);
  });
  it('checks geometry on lobby exits and preserves generic square targeting',()=>{
    const f=fixture();f.portal.toSpace=1;expect(f.target()).toBeNull();
    f.position.x=11.9*f.unit;f.position.y=11.9*f.unit;expect(f.target()).toBe(f.portal);
    f.active.generator='delve_lobby';expect(f.target()).toBeNull();
    f.position.x=10.5*f.unit;f.position.y=10.5*f.unit;expect(f.target()).toBe(f.portal);
    f.collision.blocked[10*32+10] = 1;expect(f.target()).toBeNull();
  });
});
