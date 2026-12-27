import {readFileSync} from 'node:fs';
import ts from 'typescript';
import { chance, chanceNumber } from './chance.js';
import {describe,it,expect} from 'vitest';
import * as sim from '@orchard/sim';
const source=ts.createSourceFile('index.ts',readFileSync(new URL('./index.ts',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true);
function admission(dependencies:Record<string,unknown>){
  const callback = (name: string) => {
    const declaration = source.statements.flatMap(node => ts.isVariableStatement(node) ? [...node.declarationList.declarations] : [])
      .find(row => row.name.getText(source) === name);
    if (!declaration?.initializer || !ts.isCallExpression(declaration.initializer)) throw new Error(`missing ${name}`);
    return declaration.initializer.arguments.find(ts.isArrowFunction)!.getText(source);
  };
  const helpers=['beginDescent','isRogueRoomKind','clearBowCharge','authorityBowChargeMs','spendPlayerHunger'].map(name=>{
    const fn=source.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text===name);
    if(!fn)throw new Error(`missing ${name}`);return fn.getText(source);
  }).join('\n');
  return new Function(...Object.keys(dependencies),ts.transpileModule(`${helpers}\nreturn { beginDescent, start: ${callback('startRogueRun')}, door: ${callback('chooseRogueDoor')}, own: ${callback('ownRogueRun')} };`,{
    compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText)(...Object.values(dependencies));
}
function fixture(player = 'player'){
  type Row=Record<string,unknown>;
  const unit=sim.TILE_SIZE_FIXED,width=24;
  const position={spaceId:42,x:12.5*unit,y:6.5*unit,facing:'up'};
  const collision:sim.CollisionMap={width,height:width,blocked:new Uint8Array(width*width),elevations:new Int16Array(width*width)};
  let stats={healthCenti:10000,manaCenti:9000,vigourCenti:8000,healthRemainder:1,manaRemainder:2,vigourRemainder:3};
  let survival={hungerCenti:7500,hungerUpdatedTick:0n};
  let charge:Row|null={itemKind:'bow',startedTick:0n,fullChargeCostCenti:2200,minimumSwingTicks:8};
  let run: Row | null = null;
  let arrival: { x: number; y: number } | undefined;
  let member:Row|null=null,created=0,teleported=false,advances=0;
  let entrances:sim.SpaceRunEntrance[]=[{id:'descent',kind:'roguelike',tileX:12,tileY:4,reachTiles:2}];
  const ctx={sender:{toHexString:()=> player},senderAuth:{jwt:{}},db:{
    membership:{identity:{find:()=>null}},player_position:{identity:{find:()=>position}},
    player_survival:{identity:{find:()=>survival,update:(row:Row)=>{survival=row as typeof survival;}}},
    player_effect:{by_identity:{filter:()=>[]}},
    player_stats:{identity:{update:(row:Row)=>{stats=row as typeof stats;return row;}}},
    world_clock:{id:{find:()=>({authorityTick:20n})}},chance_key: { id: { find: () => null } },world_seed:{id:{find:()=>({seed:1})}},
    bow_charge:{identity:{find:()=>charge,delete:()=>{charge=null;}}},
    rogue_run:{insert:(row:Row)=>{created++;run={...row,id:1n};return run;},id:{find:()=>run}},
    rogue_room_exit:{id:{find:()=>({tileX:12,tileY:6,destinationKind:'combat'})}},
    rogue_run_member:{identity:{find:()=>member},insert:(row:Row)=>{member=row;}},
  }};
  const api=admission({...sim,chance,chanceNumber,SenderError:Error,requireAuthorizedSender:()=>{},rogueRunForIdentity:()=>run, throughDelveDoor:()=>false, delveServices:{},
    activeSpaceDefinition:()=>({runEntrances:entrances}),collisionForSpace:()=>collision,
    combatElevationAt:(_c:unknown,x:number,y:number)=>collision.elevations![Math.floor(y/unit)*width+Math.floor(x/unit)],
    handsOccupiedFor:()=>false,mountedNpcFor:()=>null,advancePlayerStats:()=>{advances++;return stats;},
    contentRegistry:()=>sim.bootstrapContentRegistry(),combatRecovery:()=>{},updateEquippedForIdentity:()=>{},
    nextRogueSpaceId:()=>50000,playerPartyId:()=>null,initializeRogueRoom:(_ctx:unknown,next:Row)=>{run=next;return next;},
    teleportPlayer:(_ctx:unknown,_position:unknown,spaceId:number,x:number,y:number)=>{teleported=true;position.spaceId=spaceId;arrival={x,y};},triesScene:()=>false,heldInScene:()=>false,questServices:{},
  });
  return {
    start: () => api.start(ctx),
    landing: (joining: Row | null) => api.beginDescent(ctx, joining, 'landing').run as Row,
    own: () => api.own(ctx) as Row | undefined,
    door: () => {
      run = { ...run, phase: 'doors' };
      api.door(ctx, { slot: 0 });
      return arrival;
    },
    roomSeed: (room: number) => chanceNumber(ctx.db, ['solo.room', run!['id'] as bigint, room]),
    position,collision,unit,removeEntrance:()=>{entrances=[];},kill:()=>{stats.healthCenti=0;},
    state:()=>({stats,survival,charge,member,created,teleported,advances})};
}
describe('Delve admission resource boundary',()=>{
  it('settles bow costs before freezing return resources and never carries its charge into a run',()=>{
    const f=fixture();f.start();const s=f.state();
    expect(s.created).toBe(1);expect(s.teleported).toBe(true);expect(s.charge).toBeNull();
    expect(s.stats.vigourCenti).toBeLessThan(8000);
    expect(s.member).toMatchObject({returnSpaceId:42,returnX:f.position.x,returnY:f.position.y,returnFacing:'up',
      savedHealthCenti:10000,savedManaCenti:9000,savedVigourCenti:s.stats.vigourCenti,
      savedHealthRemainder:1,savedManaRemainder:2,savedVigourRemainder:3,
      savedHungerCenti:7500-sim.HUNGER_WEAPON_USE_CENTI});
    expect(s.survival.hungerCenti).toBe(sim.HUNGER_MAX_CENTI);
  });
  it.each(['removed','remote','plane','wall','threshold'] as const)('rejects %s admission before resource settlement or run creation',kind=>{
    const f=fixture();
    if(kind==='removed')f.removeEntrance();
    if(kind==='remote')f.position.x=2.5*f.unit;
    if(kind==='plane')(f.collision.elevations as Int16Array)[6*24+12]=1;
    if(kind==='wall')f.collision.blocked[5*24+12] = 1;
    if(kind==='threshold')f.collision.blocked[4*24+12] = 1;
    expect(f.start).toThrow('descent_entrance_unavailable');
    expect(f.state()).toMatchObject({created:0,teleported:false,advances:0});expect(f.state().charge).not.toBeNull();
  });
  it('rejects a dead player without creating a run',()=>{
    const f=fixture();f.kill();expect(f.start).toThrow('player_not_ready');expect(f.state().created).toBe(0);
  });
});

describe('drawing a solo Delve at each door', () => {
  it.each([false, true])('keeps the caller row and spawns on its layout (new run: %s)', fresh => {
    const f = fixture();
    expect(f.own()).toBeUndefined();
    f.start();
    const member = f.state().member!;
    expect(member['perRoom']).toBe(true);
    if (!fresh) member['perRoom'] = false; // The default for runs already in progress.
    const first = f.own()!;
    expect(Object.keys(first).sort()).toEqual([
      'id', 'owner', 'partyId', 'spaceId', 'instanceKind', 'seed', 'roomNumber', 'roomKind', 'theme',
      'phase', 'wave', 'maximumWaves', 'currency', 'createdTick', 'updatedTick',
    ].sort());
    for (let room = 1; room < sim.ROGUE_RUN_ROOM_COUNT; room++) {
      const arrival = f.door();
      const current = f.own()!;
      expect(current).toMatchObject({ roomNumber: room, theme: sim.rogueThemeForRoom(room) });
      expect(Object.keys(current)).toEqual(Object.keys(first));
      const seed = current['seed'] as number;
      expect(seed).toBe(fresh ? f.roomSeed(room) : first['seed']);
      const kind = sim.rogueRoomKindFor(room, 'combat');
      const spawn = sim.generateRogueRoomLayout(seed, room, kind).playerSpawn;
      expect(arrival).toEqual({ x: (spawn.tileX + .5) * f.unit, y: (spawn.tileY + .5) * f.unit });
    }
  });

  it('leaves both members on the shared path when the second joins at the landing', () => {
    const leader = fixture('leader'), guest = fixture('guest');
    const run = leader.landing(null);
    expect(guest.landing(run)).toBe(run);
    for (const player of [leader, guest]) expect(player.state().member).toMatchObject({ runId: run['id'], perRoom: false });
  });
});
