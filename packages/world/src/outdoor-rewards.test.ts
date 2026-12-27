import { defeatedPattern } from './recipe-finds.js';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {describe,it,expect,vi} from 'vitest';
import {Identity} from 'spacetimedb';
import * as sim from '@orchard/sim';
import { isPrivateSpace } from '@orchard/sim/private-places';
import { heightAt } from './decks.js';
import * as enemyAbilities from './enemy-abilities.js';
import * as enemyLevel from './enemy-level.js';
import * as enemyWatch from './enemy-watch.js';
import * as spellGuards from './spell-guards.js';
vi.mock('spacetimedb/server',()=>({table:()=>({}),t:new Proxy({},{get:()=>()=>({primaryKey:()=>({})})})}));
import {currentContainerLayout,playerCellDependencies} from './player-cells.fixture.js';
const source=ts.createSourceFile('index.ts',readFileSync(new URL('./index.ts',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true);
function production(dependencies:Record<string,unknown>,names:readonly string[]=['clearOutdoorAdds','outdoorInsideCamp','combatElevationAt','outdoorEnemyDamageAllowed','recordWhenKnown','recordDefeat','campWatchers','campLevel','damageOutdoorEnemy','outdoorProjectileSegmentAllowed','persistOutdoorEncounterDamage','claimOutdoorReward','insertEscrowStacksIntoInventory','tradeStack','storedStack']){
  const definitions=names.map(name=>{
    const fn=source.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text===name);
    if(fn)return fn.getText(source);
    for(const node of source.statements){
      if(!ts.isVariableStatement(node))continue;
      const declaration=node.declarationList.declarations.find(row=>row.name.getText(source)===name);
      if(!declaration?.initializer||!ts.isCallExpression(declaration.initializer))continue;
      const callback=declaration.initializer.arguments.find(ts.isArrowFunction);
      if(callback)return `const ${name}=${callback.getText(source)};`;
    }
    throw new Error(`missing production function:${name}`);
  }).join('\n');
  return new Function(...Object.keys(dependencies),ts.transpileModule(`${definitions}\nreturn {${names.join(',')}};`,{
    compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None},
  }).outputText)(...Object.values(dependencies));
}
function records<T extends {id:string}>(){
  const rows=new Map<string,T>();const id={find:(key:string)=>rows.get(key)??null,
    update:(row:T)=>{rows.set(row.id,row);return row;},delete:(key:string)=>rows.delete(key)};
  return {rows,id,insert:(row:T)=>{if(rows.has(row.id))throw new Error('duplicate');return id.update(row);}};
}
function scheduledAmbientNpcPass(ctx:unknown,occupiedNpcs:readonly unknown[]):void {
  let loop:ts.ForOfStatement|undefined;
  const visit=(node:ts.Node):void=>{
    if(ts.isForOfStatement(node)&&node.expression.getText(source)==='occupiedNpcs')loop=node;
    ts.forEachChild(node,visit);
  };
  visit(source);if(loop===undefined)throw new Error('scheduled ambient NPC loop missing');
  const code=ts.transpileModule(loop.getText(source),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
  new Function('ctx','occupiedNpcs','residents','townPeople','additional','collisionBySpace','SERPENT',code)(ctx,occupiedNpcs,new Set(),new Set(),{owned:new Set()},{get:()=>{throw new Error('deleted add reached ambient NPC processing');}},'sea_serpent');
}
function fixture(contentMode:'active'|'missing'|'retired'='active',before=false,more:object={}){
  const sender=Identity.fromString('a'.repeat(64)),other=Identity.fromString('b'.repeat(64));
  const encounters=records<{id:string;generation:bigint;phase:string;maximumHealthCenti:number;healthCenti:number;
    worldSeed:number;rewardJson:string;respawnAfterTick:bigint;respawnDelayTicks:bigint}>();
  const contributions=records<{id:string;identity:Identity;encounterId:string;generation:bigint;damageCenti:number;supportCenti:number;lastUsefulTick:bigint}>();
  const completions=records<{id:string;encounterId:string;generation:bigint;completedTick:bigint;rewardRevision:string}>();
  const claims=records<{id:string;identity:Identity;completionId:string;itemsJson:string;combatExperience:number;claimed:boolean;claimedTick:bigint}>();
  encounters.insert({id:'camp',generation:1n,phase:'active',maximumHealthCenti:1000,healthCenti:1000,worldSeed:123,
    rewardJson:JSON.stringify({revision:'test-v1',combatExperience:24,drops:[{itemKind:'stone',minimum:2,maximum:2,chanceBasisPoints:10000}]}),
    respawnAfterTick:0n,respawnDelayTicks:6000n});
  const statistics:Array<{identity:string;kind:string;value:bigint;subject:string}>=[];
  const xpTracks=new Map<string,string>();
  const shown:Identity[]=[];const skills=new Map<string,bigint>();enemyLevel.forgetLevels();
  const xp=new Map<string,bigint>();let locked=false;let recoveryAvailable=true;
  type Npc={id:bigint;kind:string;spaceId:number;health:number;x:number;y:number;facing:string;moving:boolean;wanderDirection:string;authorityTick:bigint;lastHitCritical:boolean};
  const npcs=new Map<bigint,Npc>();
  const profiles=new Map<bigint,{npcId:bigint;encounterId:string;generation:bigint;enemyKind:string;maximumHealth?:number;role?:string;summonState?:string;level:number;elite:string}>();
  const unit=sim.TILE_SIZE_FIXED;
  const player={spaceId:sim.TOPSIDE_SPACE_ID,x:unit*3,y:unit*4};
  const collision={width:32,height:32,blocked:new Uint8Array(1024),elevations:Array(1024).fill(0),obstacles:[]};
  const policy=new sim.CombatRegionPolicy([{id:'island',spaceId:sim.TOPSIDE_SPACE_ID,minX:0,minY:0,maxX:31,maxY:31,policy:'hostile'}]);

  const byNpc=()=>{const rows=new Map<bigint,{npcId:bigint}>();const save=(row:{npcId:bigint})=>rows.set(row.npcId,row);
    return {rows,insert:save,npcId:{find:(id:bigint)=>rows.get(id)??null,update:save,delete:(id:bigint)=>rows.delete(id)}};},doubts=byNpc(),alarms=byNpc();
  let containers:Readonly<Record<string,sim.ContainerSnapshot>>=Object.fromEntries(['hotbar','backpack','equipment','crafting'].map(id=>[id,{id,capacity:1,slots:[null]}]));
  const ctx={sender,senderAuth:{jwt:{}},db:{membership:{identity:{find:()=>({})}},
    outdoor_encounter:encounters,outdoor_encounter_contribution:{...contributions,by_encounter:{filter:(id:string)=>[...contributions.rows.values()].filter(row=>row.encounterId===id)}},
    outdoor_encounter_completion:completions,outdoor_reward_claim:claims,
    world_npc:{id:{find:(id:bigint)=>npcs.get(id)??null,delete:(id:bigint)=>npcs.delete(id)}},
    outdoor_enemy_profile:{by_encounter:{filter:(id:string)=>[...profiles.values()].filter(row=>row.encounterId===id)},npcId:{find:(id:bigint)=>profiles.get(id)??null,delete:(id:bigint)=>profiles.delete(id),update:(row:NonNullable<ReturnType<typeof profiles.get>>)=>profiles.set(row.npcId,row)}},player_position:{identity:{find:()=>player}},
    spell_state:{by_space:{filter:()=>[]},id:{find:()=>null,delete:()=>{},update:()=>{}}},enemy_attack:{npcId:{delete:()=>{}}},enemy_fight:{npcId:{find:()=>null,delete:()=>{}}},enemy_patch:{by_encounter:{filter:()=>[]}},player_skill_track:{by_identity:{filter:(who:Identity)=>[{track:'combat',experience:skills.get(who.toHexString())??0n}]}},player_container_cell:{by_identity:{filter:()=>[]}},npc_doubt:doubts,enemy_alarm:alarms,world_clock:{id:{find:()=>({authorityTick:101n})}},inventory_migration:currentContainerLayout()}};
  const campDefinition={id:'encounter:test_camp',kind:'encounter',schemaVersion:1,
      runtimeId:'camp',runtimeIndex:99,tileX:4,tileY:4,radiusTiles:6,elevation:0,activation:'proximity',
      respawnDelayTicks:6000,roles:[],members:[{enemy:'enemy:ember_slime',tileX:4,tileY:4}],
      reward:{revision:'test-v1',combatExperience:24,drops:[{item:'item:stone',minimum:2,maximum:2,chanceBasisPoints:10000}]},
      ...more,...(contentMode==='retired'?{retired:true,replacement:'encounter:cinder_ash_shore'}:{})};
  // The content of before 0.103: the module is always a moment ahead of it.
  const registry=sim.buildContentRegistry([...sim.bootstrapContentRows().map(row=>before&&row.id==='statistic:enemies_defeated'?{...row,json:{...(typeof row.json==='string'?JSON.parse(row.json):row.json) as object,reserved:true}}:row),
    ...(contentMode==='missing'?[]:[{id:campDefinition.id,kind:campDefinition.kind,json:campDefinition}])]).registry;
  const api=production({...sim,defeatedPattern,heightAt,...enemyAbilities,...enemyLevel,showThemself:(_db:unknown,who:Identity)=>shown.push(who),isUnseen:()=>false,isAsleep:()=>false,SERPENT:'sea_serpent',...enemyWatch,...spellGuards,...playerCellDependencies,Identity,SenderError:Error,RECENT_HELP_TICKS:600n,OUTDOOR_RETURN_PATHS:new Map(),OUTDOOR_SEARCH_TICKS:new Map(),MISSED_OUTDOOR_PATHS:new Map(),HEARTH_ENCOUNTERS:[{id:'camp',tileX:4,tileY:4,radiusTiles:6,elevation:0}],
    liveIslandCombatPolicy:()=>policy,collisionForSpace:()=>collision,outdoorCollisionMap:()=>collision,outdoorRecoveryPosition:()=>recoveryAvailable?{x:0,y:0}:null,
    updateWorldNpc:(_ctx:unknown,npc:Npc)=>npcs.set(npc.id,npc),recordPlayerStatistic:(_ctx:unknown,identity:Identity,kind:string,value:bigint,_tick:bigint,subject:string)=>statistics.push({identity:identity.toHexString(),kind,value,subject}),requireAuthorizedSender:()=>{},
    requirePersistentInventoryAvailable:()=>{if(locked)throw new Error('descent_inventory_locked');},contentRegistry:()=>registry,
    grantSkillExperience:(_ctx:unknown,identity:Identity,track:string,amount:bigint)=>{
      xpTracks.set(identity.toHexString(),track);
      xp.set(identity.toHexString(),(xp.get(identity.toHexString())??0n)+amount);
    },
    loadPlayerInventory:()=>({containers,builds:{}}),activeItemContainerContent:()=>sim.itemContainerContentResolver(registry),
    writePlayerInventory:(_ctx:unknown,_rows:unknown,_old:unknown,next:typeof containers)=>{containers=next;},
    updateEquippedForIdentity:()=>{},noteFight:()=>{},stashOverflow:()=>{throw new Error('unexpected_overflow');},
    grantEnemySpellPageDrops:()=>[],grimoireServices:{},
  });
  return {ctx,api,shown,skilled:(who:Identity,level:number)=>{skills.set(who.toHexString(),sim.skillExperienceForLevel(level,sim.runtimeProgression(registry)));enemyLevel.forgetLevels();},doubts,alarms,statistics,sender,other,encounters,contributions,completions,claims,xp,xpTracks,player,collision,npcs,profiles,
    spawn:(id:bigint,health:number,level=0)=>{
      const npc:Npc={id,kind:'slime_small_red',spaceId:sim.TOPSIDE_SPACE_ID,health,x:unit*4,y:unit*4,
        facing:'down',moving:false,wanderDirection:'idle',authorityTick:100n,lastHitCritical:false};
      npcs.set(id,npc);profiles.set(id,{npcId:id,encounterId:'camp',generation:1n,enemyKind:'ember_slime',maximumHealth:health,level,elite:''});return npc;
    },
    blockRecovery:()=>{recoveryAvailable=false;},lock:()=>{locked=true;},inventory:()=>containers,fill:()=>{containers={...containers,
      hotbar:{id:'hotbar',capacity:1,slots:[{itemKind:'wood',quantity:99}]},backpack:{id:'backpack',capacity:1,slots:[{itemKind:'wood',quantity:99}]}};},
    empty:()=>{containers={...containers,hotbar:{id:'hotbar',capacity:1,slots:[null]}};}};
}
describe('outdoor completion and reserved item authority',()=>{
  it.each(['missing','retired'] as const)('fails closed before combat or reward writes when encounter content is %s',contentMode=>{
    const f=fixture(contentMode),npc=f.spawn(1n,10);
    expect(f.api.damageOutdoorEnemy(f.ctx,npc,f.sender,1000,false,101n)).toBe(0);
    expect(f.npcs.get(npc.id)?.health).toBe(10);
    expect(f.encounters.id.find('camp')).toMatchObject({healthCenti:1000,phase:'active'});
    expect(f.contributions.rows.size).toBe(0);expect(f.completions.rows.size).toBe(0);expect(f.claims.rows.size).toBe(0);
  });
  it('credits each eligible participant from authored completion statistics once even with full bags',()=>{
    const f=fixture();f.fill();
    f.encounters.insert({...f.encounters.id.find('camp')!,id:'cinder-ash-shore'});
    f.api.persistOutdoorEncounterDamage(f.ctx,'cinder-ash-shore',f.sender,500,100n);
    expect(f.statistics).toEqual([]);
    f.api.persistOutdoorEncounterDamage(f.ctx,'cinder-ash-shore',f.other,500,101n);
    expect(f.statistics).toEqual([f.sender,f.other].map(identity=>({identity:identity.toHexString(),kind:'quest_actions',value:1n,subject:'hearth_ash_shore_cleared'})));
    f.api.persistOutdoorEncounterDamage(f.ctx,'cinder-ash-shore',f.sender,500,102n);
    expect(f.statistics).toHaveLength(2);
    const claim=[...f.claims.rows.values()].find(row=>row.identity.isEqual(f.sender))!;
    expect(()=>f.api.claimOutdoorReward(f.ctx,{claimId:claim.id})).toThrow('inventory_full');
    expect(f.statistics).toHaveLength(2);expect(f.claims.id.find(claim.id)!.claimed).toBe(false);
    f.empty();f.api.claimOutdoorReward(f.ctx,{claimId:claim.id});f.api.claimOutdoorReward(f.ctx,{claimId:claim.id});
    expect(f.statistics).toHaveLength(2);
  });
  it('is not hurt from outside an arena, while a camp allows two tiles',()=>{
    const arena={resetTicks:160,healthPermillePerPlayer:0,damagePermillePerPlayer:0,mostPlayers:6};
    for(const [more,inside,outside] of [[{},5,5],[{arena},5,0]] as const){
      const f=fixture('active',false,more),npc=f.spawn(1n,10);
      f.player.x=sim.TILE_SIZE_FIXED*10;expect(f.api.damageOutdoorEnemy(f.ctx,npc,f.sender,500,false,101n)).toBe(inside);
      f.player.x=sim.TILE_SIZE_FIXED*12;expect(f.api.damageOutdoorEnemy(f.ctx,f.npcs.get(1n)!,f.sender,500,false,102n)).toBe(outside);
    }
  });
  it('credits a spell finisher to Magic without redirecting another contributor’s Combat award',()=>{
    const f=fixture();
    f.api.persistOutdoorEncounterDamage(f.ctx,'camp',f.sender,500,100n);
    f.api.persistOutdoorEncounterDamage(f.ctx,'camp',f.other,500,101n,'magic');
    expect(f.xpTracks.get(f.sender.toHexString())).toBe('combat');
    expect(f.xpTracks.get(f.other.toHexString())).toBe('magic');
    const paid=new Map(f.xp);
    f.api.persistOutdoorEncounterDamage(f.ctx,'camp',f.other,500,102n,'magic');
    expect(f.xp).toEqual(paid);
  });
  it('does not award introductory clear credit for another camp or an ineligible contributor',()=>{
    const f=fixture();f.api.persistOutdoorEncounterDamage(f.ctx,'camp',f.sender,1000,100n);expect(f.statistics).toEqual([]);
    f.encounters.insert({...f.encounters.id.find('camp')!,id:'cinder-ash-shore',phase:'active',healthCenti:1000});
    f.api.persistOutdoorEncounterDamage(f.ctx,'cinder-ash-shore',f.sender,1,100n);
    f.api.persistOutdoorEncounterDamage(f.ctx,'cinder-ash-shore',f.other,999,101n);
    expect(f.statistics.map(row=>row.identity)).toEqual([f.other.toHexString()]);
  });
  it('keeps add damage outside completion credit and cleans surviving adds on the final base death',()=>{
    const f=fixture(),boss=f.spawn(1n,10),add=f.spawn(2n,36),survivor=f.spawn(3n,36);
    f.profiles.set(add.id,{...f.profiles.get(add.id)!,role:'add',summonState:'spawned'});
    f.profiles.set(survivor.id,{...f.profiles.get(survivor.id)!,role:'add',summonState:'spawned'});
    expect(f.api.damageOutdoorEnemy(f.ctx,add,f.sender,3600,false,101n)).toBe(36);
    expect(f.encounters.id.find('camp')?.healthCenti).toBe(1000);
    expect(f.contributions.rows.size).toBe(0);expect(f.xp.size).toBe(0);expect(f.claims.rows.size).toBe(0);
    expect(f.profiles.get(add.id)?.summonState).toBe('dead');
    f.api.damageOutdoorEnemy(f.ctx,boss,f.sender,1000,false,102n);
    expect(f.completions.rows.size).toBe(1);expect(f.claims.rows.size).toBe(1);expect(f.xp.get(f.sender.toHexString())).toBe(24n);
    expect(f.npcs.has(survivor.id)).toBe(false);expect(f.profiles.has(add.id)).toBe(false);expect(f.profiles.has(survivor.id)).toBe(false);
    // Run the real scheduled ambient loop over its pre-projectile snapshots.
    // Removed profiles must not make dead adds fall back to generic NPC updates.
    scheduledAmbientNpcPass(f.ctx,[add,survivor]);
    expect(f.api.damageOutdoorEnemy(f.ctx,survivor,f.sender,3600,false,102n)).toBe(0);
    expect(f.claims.rows.size).toBe(1);
  });
  it('moves outdoor combat metadata across regional boundaries with its NPC without redundant writes',()=>{
    const api=production({contentRegistry:()=>sim.bootstrapContentRegistry(),keptWhole:sim.keptWhole,isPrivateSpace},['updateWorldNpc']);
    let profile={npcId:1n,encounterId:'camp',generation:1n,enemyKind:'ember_slime',chunkX:2,chunkY:3,spaceId:0};
    const writes:typeof profile[]=[];
    const ctx={db:{world_npc:{id:{update:()=>{}}},
      world_wildlife_profile:{npcId:{find:()=>null}},rogue_enemy_profile:{npcId:{find:()=>null}},
      outdoor_enemy_profile:{npcId:{find:()=>profile,update:(row:typeof profile)=>{profile=row;writes.push(row);}}}}};
    api.updateWorldNpc(ctx,{id:1n,chunkX:2,chunkY:3,spaceId:0});
    expect(writes).toHaveLength(0);
    api.updateWorldNpc(ctx,{id:1n,chunkX:3,chunkY:4,spaceId:0});
    expect(profile).toMatchObject({chunkX:3,chunkY:4,spaceId:0,encounterId:'camp',generation:1n});
    api.updateWorldNpc(ctx,{id:1n,chunkX:3,chunkY:4,spaceId:0});
    expect(writes).toHaveLength(1);
    api.updateWorldNpc(ctx,{id:1n,chunkX:3,chunkY:4,spaceId:7});
    expect(profile.spaceId).toBe(7);expect(writes).toHaveLength(2);
  });
  it('suspends outgoing camp damage when the dock cannot accept a knockout',()=>{
    const f=fixture(),npc=f.spawn(1n,10);f.blockRecovery();
    expect(f.api.damageOutdoorEnemy(f.ctx,npc,f.sender,1000,false,101n)).toBe(0);
    expect(f.npcs.get(1n)?.health).toBe(10);expect(f.claims.rows.size).toBe(0);
  });
  it('rejects damage outside the authored camp even if both participants remain on hostile terrain',()=>{
    const f=fixture(),npc={...f.spawn(1n,10),x:20*sim.TILE_SIZE_FIXED};f.player.x=npc.x;
    expect(f.api.damageOutdoorEnemy(f.ctx,npc,f.sender,1000,false,101n)).toBe(0);
    expect(f.claims.rows.size).toBe(0);
  });
  it('expires a projectile crossing the dock boundary, while preserving ordinary peaceful-world arrows',()=>{
    const f=fixture(),unit=sim.TILE_SIZE_FIXED,spaceId=sim.TOPSIDE_SPACE_ID;
    const policy=new sim.CombatRegionPolicy([{id:'island',spaceId,minX:0,minY:0,maxX:31,maxY:31,policy:'hostile'},
      {id:'dock',parentId:'island',spaceId,minX:8,minY:8,maxX:10,maxY:10,policy:'sanctuary'}]);
    const point=(x:number,y:number)=>({x:x*unit,y:y*unit});
    expect(f.api.outdoorProjectileSegmentAllowed(policy,spaceId,point(7,9),point(12,9))).toBe(false);
    expect(f.api.outdoorProjectileSegmentAllowed(policy,spaceId,point(9,9),point(12,9))).toBe(false);
    expect(f.api.outdoorProjectileSegmentAllowed(policy,spaceId,point(7,7),point(12,7))).toBe(true);
    expect(f.api.outdoorProjectileSegmentAllowed(undefined,spaceId,point(7,9),point(12,9))).toBe(true);
  });
  it('conserves whole-NPC HP through centi-health credit and rewards only a full two-member pack',()=>{
    const f=fixture(),first=f.spawn(1n,6),second=f.spawn(2n,4);
    expect(f.api.damageOutdoorEnemy(f.ctx,first,f.sender,9999,false,100n)).toBe(6);
    expect(f.encounters.id.find('camp')!.healthCenti).toBe(400);expect(f.claims.rows.size).toBe(0);
    expect(f.npcs.get(1n)!.health).toBe(0);
    expect(f.api.damageOutdoorEnemy(f.ctx,f.npcs.get(1n),f.sender,9999,false,100n)).toBe(0);
    expect(f.api.damageOutdoorEnemy(f.ctx,second,f.sender,9999,false,101n)).toBe(4);
    expect(f.encounters.id.find('camp')!.healthCenti).toBe(0);expect(f.claims.rows.size).toBe(1);
    expect([...f.contributions.rows.values()][0]!.damageCenti).toBe(1000);
  });
  it('counts a defeated enemy for everybody who fought it just now, once, and not for who left long ago',()=>{
    const f=fixture(),defeats=()=>f.statistics.filter(row=>row.kind==='enemies_defeated').map(({identity,value,subject})=>[identity[0],value,subject]);
    f.spawn(1n,4);const second=f.spawn(2n,6);
    f.api.damageOutdoorEnemy(f.ctx,f.npcs.get(1n),f.other,200,false,100n);expect(defeats()).toEqual([]);
    f.api.damageOutdoorEnemy(f.ctx,f.npcs.get(1n),f.sender,9999,false,101n);
    expect(defeats()).toEqual([['a',1n,'ember_slime'],['b',1n,'ember_slime']]);
    f.api.damageOutdoorEnemy(f.ctx,second,f.sender,9999,false,2000n);
    expect(defeats().slice(2)).toEqual([['a',1n,'ember_slime']]);
  });
  it('lets nobody down while the content does not count defeats yet',()=>{
    const f=fixture('active',true);f.spawn(1n,10);
    expect(f.api.damageOutdoorEnemy(f.ctx,f.npcs.get(1n),f.sender,9999,false,100n)).toBe(10);
    expect(f.statistics.map(({kind})=>kind)).not.toContain('enemies_defeated');expect(f.claims.rows.size).toBe(1);
  });
  it('rejects a stale member generation and an incompatible elevation before touching health or rewards',()=>{
    const f=fixture(),npc=f.spawn(1n,10);
    f.profiles.set(1n,{...f.profiles.get(1n)!,generation:2n});
    expect(f.api.damageOutdoorEnemy(f.ctx,npc,f.sender,1000,false,100n)).toBe(0);
    f.profiles.set(1n,{...f.profiles.get(1n)!,generation:1n});f.collision.elevations[4*32+4]=1;
    expect(f.api.damageOutdoorEnemy(f.ctx,npc,f.sender,1000,false,100n)).toBe(0);
    expect(f.encounters.id.find('camp')!.healthCenti).toBe(1000);expect(f.claims.rows.size).toBe(0);
  });
  it('commits one XP receipt and one stored item entitlement despite repeated killing blows',()=>{
    const f=fixture();f.api.persistOutdoorEncounterDamage(f.ctx,'camp',f.sender,1000,100n);
    f.api.persistOutdoorEncounterDamage(f.ctx,'camp',f.other,1000,101n);
    expect(f.completions.rows.size).toBe(1);expect(f.claims.rows.size).toBe(1);
    expect(f.xp.get(f.sender.toHexString())).toBe(24n);expect(f.xp.has(f.other.toHexString())).toBe(false);
    const claim=[...f.claims.rows.values()][0]!;expect(JSON.parse(claim.itemsJson)).toEqual([{itemKind:'stone',quantity:2}]);
    f.api.claimOutdoorReward(f.ctx,{claimId:claim.id});f.api.claimOutdoorReward(f.ctx,{claimId:claim.id});
    expect(f.inventory().hotbar!.slots[0]).toMatchObject({itemKind:'stone',quantity:2});
    expect(f.xp.get(f.sender.toHexString())).toBe(24n);expect(f.claims.id.find(claim.id)!.claimed).toBe(true);
  });
  it('puts a drawing into the bag with what it teaches on it, and refuses a receipt that says nonsense there',()=>{
    const f=fixture(),drop={itemKind:'drawing_uncommon',minimum:1,maximum:1,chanceBasisPoints:10000,label:'recipe:riding_boots'};
    f.encounters.id.update({...f.encounters.id.find('camp')!,rewardJson:JSON.stringify({revision:'sheet',combatExperience:24,drops:[drop]})});
    f.api.persistOutdoorEncounterDamage(f.ctx,'camp',f.sender,1000,100n);
    const claim=[...f.claims.rows.values()][0]!;f.claims.id.update({...claim,itemsJson:'[{"itemKind":"drawing_uncommon","quantity":1,"label":7}]'});
    expect(()=>f.api.claimOutdoorReward(f.ctx,{claimId:claim.id})).toThrow('reward_data_invalid');
    f.claims.id.update(claim);f.api.claimOutdoorReward(f.ctx,{claimId:claim.id});
    expect(f.inventory().hotbar!.slots[0]).toMatchObject({itemKind:'drawing_uncommon',quantity:1,label:'recipe:riding_boots'});
  });
  it('keeps an older unclaimed entitlement when the next generation completes',()=>{
    const f=fixture();f.api.persistOutdoorEncounterDamage(f.ctx,'camp',f.sender,1000,100n);
    const first=[...f.claims.rows.values()][0]!;
    const old=f.encounters.id.find('camp')!;
    f.encounters.id.update({...old,generation:2n,phase:'active',healthCenti:1000});
    f.api.persistOutdoorEncounterDamage(f.ctx,'camp',f.sender,1000,7000n);
    expect(f.claims.rows.size).toBe(2);expect(f.completions.rows.size).toBe(2);expect(f.xp.get(f.sender.toHexString())).toBe(48n);
    expect(f.claims.id.find(first.id)).toEqual(first);
    f.api.claimOutdoorReward(f.ctx,{claimId:first.id});
    const second=[...f.claims.rows.values()].find(row=>row.completionId==='camp:2')!;
    f.api.claimOutdoorReward(f.ctx,{claimId:second.id});
    expect(f.inventory().hotbar!.slots[0]).toMatchObject({itemKind:'stone',quantity:4});
  });
  it('fails closed if an incomplete encounter is restored beside an existing completion key',()=>{
    const f=fixture();f.api.persistOutdoorEncounterDamage(f.ctx,'camp',f.sender,1000,100n);
    f.encounters.id.update({...f.encounters.id.find('camp')!,phase:'active',healthCenti:1000});
    expect(()=>f.api.persistOutdoorEncounterDamage(f.ctx,'camp',f.sender,1000,101n)).toThrow('encounter_completion_conflict');
    expect(f.xp.get(f.sender.toHexString())).toBe(24n);expect(f.claims.rows.size).toBe(1);
  });
  it.each([
    ['stone',100,1,[99,1]],['stone',75,2,[99,51]],['sword',2,1,[1,1]],
  ] as const)('splits %s rewards into valid source stacks before atomic insertion', (itemKind,quantity,lines,expected)=>{
    const f=fixture(),camp=f.encounters.id.find('camp')!;
    f.encounters.id.update({...camp,rewardJson:JSON.stringify({revision:'large-test',combatExperience:24,
      drops:Array.from({length:lines},()=>({itemKind,minimum:quantity,maximum:quantity,chanceBasisPoints:10000}))})});
    f.api.persistOutdoorEncounterDamage(f.ctx,'camp',f.sender,1000,100n);
    const claim=[...f.claims.rows.values()][0]!;f.api.claimOutdoorReward(f.ctx,{claimId:claim.id});
    const stacks=[f.inventory().hotbar!.slots[0],f.inventory().backpack!.slots[0]];
    expect(stacks.map(row=>row?.quantity)).toEqual(expected);expect(stacks.every(row=>row?.itemKind===itemKind)).toBe(true);
    if(itemKind==='sword')expect(stacks.every(row=>(row?.durability??0)>0)).toBe(true);
  });
  it('full inventory keeps the stored grant unchanged and permits a later exact retry',()=>{
    const f=fixture();f.api.persistOutdoorEncounterDamage(f.ctx,'camp',f.sender,1000,100n);
    const claim=[...f.claims.rows.values()][0]!;f.fill();const before=f.inventory();
    expect(()=>f.api.claimOutdoorReward(f.ctx,{claimId:claim.id})).toThrow('reward_inventory_full');
    expect(f.inventory()).toEqual(before);expect(f.claims.id.find(claim.id)).toEqual(claim);
    f.empty();f.api.claimOutdoorReward(f.ctx,{claimId:claim.id});
    expect(f.inventory().hotbar!.slots[0]).toMatchObject({itemKind:'stone',quantity:2});
  });
  it('rejects another identity and a Delve-locked inventory without changing custody',()=>{
    const f=fixture();f.api.persistOutdoorEncounterDamage(f.ctx,'camp',f.sender,1000,100n);
    const claim=[...f.claims.rows.values()][0]!;f.ctx.sender=f.other;
    expect(()=>f.api.claimOutdoorReward(f.ctx,{claimId:claim.id})).toThrow('reward_not_found');
    f.ctx.sender=f.sender;f.lock();expect(()=>f.api.claimOutdoorReward(f.ctx,{claimId:claim.id})).toThrow('descent_inventory_locked');
    expect(f.claims.id.find(claim.id)).toEqual(claim);
  });
});
describe('the first blow',()=>{
  const low=(f:ReturnType<typeof fixture>,y:number,more:object={})=>Object.assign(f.player,{x:f.npcs.get(1n)!.x,y:f.npcs.get(1n)!.y+y*sim.TILE_SIZE_FIXED,low:true,shroud:0,...more});
  const noticed=(f:ReturnType<typeof fixture>)=>f.statistics.filter(({kind})=>kind==='times_noticed').length;
  it('from behind is worth three, and the others only hear something fall',()=>{
    const f=fixture();f.spawn(1n,30);f.spawn(2n,30);f.encounters.id.update({...f.encounters.id.find('camp')!,maximumHealthCenti:6000,healthCenti:6000});
    low(f,-1);
    expect(f.api.damageOutdoorEnemy(f.ctx,f.npcs.get(1n),f.sender,1000,false,101n)).toBe(30);
    expect(f.alarms.rows.size).toBe(0);expect([...f.doubts.rows.keys()]).toEqual([2n]);expect(noticed(f)).toBe(0);
    expect(f.npcs.get(1n)).toMatchObject({health:0,wanderDirection:'defeated',lastHitCritical:true});
  });
  it('wakes the camp when it does not kill, and the second blow is like any other',()=>{
    const f=fixture();f.spawn(1n,60);f.spawn(2n,40);f.encounters.id.update({...f.encounters.id.find('camp')!,maximumHealthCenti:10000,healthCenti:10000});
    low(f,-1);
    expect(f.api.damageOutdoorEnemy(f.ctx,f.npcs.get(1n),f.sender,1500,true,101n)).toBe(30);
    expect([...f.alarms.rows.keys()].sort()).toEqual([1n,2n]);expect(noticed(f)).toBe(1);
    expect(f.api.damageOutdoorEnemy(f.ctx,f.npcs.get(1n),f.sender,1000,false,110n)).toBe(10);expect(noticed(f)).toBe(1);
  });
  it.each([['upright',-1,{low:false}],['in front',1,{}]] as const)('is a plain blow %s, and a kill is heard',(_name,y,more)=>{
    const f=fixture();f.spawn(1n,10);f.spawn(2n,40);f.encounters.id.update({...f.encounters.id.find('camp')!,maximumHealthCenti:5000,healthCenti:5000});
    low(f,y,more);
    expect(f.api.damageOutdoorEnemy(f.ctx,f.npcs.get(1n),f.sender,500,false,101n)).toBe(5);
    f.api.damageOutdoorEnemy(f.ctx,f.npcs.get(1n),f.sender,500,false,110n);
    expect([...f.alarms.rows.keys()]).toEqual([2n]);
  });
  it('from hiding makes an arrow half as strong again, and never a spell',()=>{
    const f=fixture();f.spawn(1n,60);f.encounters.id.update({...f.encounters.id.find('camp')!,maximumHealthCenti:6000,healthCenti:6000});
    low(f,2,{shroud:1});const from={x:f.player.x,y:f.player.y};
    expect(f.api.damageOutdoorEnemy(f.ctx,f.npcs.get(1n),f.sender,1000,false,101n,from)).toBe(15);
    const g=fixture();g.spawn(1n,60);g.encounters.id.update({...g.encounters.id.find('camp')!,maximumHealthCenti:6000,healthCenti:6000});low(g,-1,{shroud:3});
    expect(g.api.damageOutdoorEnemy(g.ctx,g.npcs.get(1n),g.sender,1000,false,101n,{x:g.player.x,y:g.player.y},'magic')).toBe(10);
  });
});
describe('levels in a fight',()=>{
  const meet=(enemy:number,own:number)=>{const f=fixture();f.spawn(1n,60,enemy);f.encounters.id.update({...f.encounters.id.find('camp')!,maximumHealthCenti:6000,healthCenti:6000});f.skilled(f.sender,own);return f;};
  const blow=(f:ReturnType<typeof fixture>,damage=1000,tick=101n)=>f.api.damageOutdoorEnemy(f.ctx,f.npcs.get(1n),f.sender,damage,false,tick);
  it('a blow does little against one far above, and all of it against an equal, one below or one without a level',()=>{
    expect([blow(meet(0,8)),blow(meet(9,8)),blow(meet(3,40)),blow(meet(12,8)),blow(meet(40,8),1000)]).toEqual([10,10,10,9,1]);
  });
  it('whoever strikes is seen again',()=>{const f=meet(9,8);blow(f);expect(f.shown).toHaveLength(1);});
  it.each([['of equal level',20,20,24,1],['above',30,20,31,1],['a little below',14,20,14,1],['far below',5,20,0,0]] as const)('a camp %s pays by the difference',(_name,camp,own,experience,claims)=>{
    const f=meet(camp,own);for(let tick=101n;Number(f.npcs.get(1n)!.health)>0;tick++)blow(f,5000,tick);
    expect(f.xp.get(f.sender.toHexString())??0n).toBe(BigInt(experience));
    // The die of a grey camp falls at a tenth of its chance: this one falls to nothing.
    expect(JSON.parse([...f.claims.rows.values()][0]?.itemsJson??'[]')).toHaveLength(claims);
  });
  it('each is paid by their own level, not by that of a friend',()=>{
    const f=meet(20,20);f.skilled(f.other,40);
    f.api.persistOutdoorEncounterDamage(f.ctx,'camp',f.other,3000,100n);f.api.persistOutdoorEncounterDamage(f.ctx,'camp',f.sender,3000,101n);
    expect(f.xp.get(f.sender.toHexString())).toBe(24n);expect(f.xp.get(f.other.toHexString())??0n).toBe(0n);
  });
});
