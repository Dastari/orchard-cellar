import { chance, chanceNumber } from './chance.js';
import * as campChanges from './camp-changes.js';
import * as decks from './decks.js';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {describe,it,expect,vi} from 'vitest';
import {Identity} from 'spacetimedb';
import * as sim from '@orchard/sim';
import * as enemyAbilities from './enemy-abilities.js';
import * as enemyLevel from './enemy-level.js';
import * as combatStatus from './combat-status.js';
import * as enemyWatch from './enemy-watch.js';
import * as spellGuards from './spell-guards.js';
import {watchTick} from './watching.js';
vi.mock('spacetimedb/server',()=>({table:()=>({}),t:new Proxy({},{get:()=>()=>({primaryKey:()=>({})})})}));
const source=ts.createSourceFile('index.ts',readFileSync(new URL('./index.ts',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true);
function production(dependencies:Record<string,unknown>,actualAttacks=false,boundedCollision=false){
  const names=['landIsOpen','npcTraversalActor','attackCommitmentFromRow','clearOutdoorAdds','settleOutdoorCamps','prepareOutdoorAdds','stepOutdoorSummons','outdoorHostileSegment','outdoorInsideCamp','outdoorMovementAllowed','outdoorRecoveryPosition',
    'disableOutdoorEncounter','spawnOutdoorEncounter','outdoorReturnWaypoint','moveOutdoorNpc','metAt','fightGround','callOutdoorHelper','growArena','campLevel','campWatchers','stepQuietEnemy','stepOutdoorEncounters','activateOutdoorEncounter',
    ...(actualAttacks?['applyOrRefreshPlayerEffect','recoverOutdoorKnockout','wakeAfterKnockout','stepCommittedRogueAttack']:[]),
    ...(boundedCollision?['outdoorCollisionMap']:[])];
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
type Row=Record<string,unknown>;
function table(primary:string){
  const rows=new Map<string,Row>();
  const key={find:(id:unknown)=>rows.get(String(id))??null,delete:(id:unknown)=>rows.delete(String(id)),
    update:(row:Row)=>{rows.set(String(row[primary]),row);return row;}};
  return {rows,iter:()=>rows.values(),id:key,npcId:key,identity:key,insert:(row:Row)=>{if(key.find(row[primary]))throw new Error('duplicate');return key.update(row);},
    by_encounter:{filter:(id:string)=>[...rows.values()].filter(row=>row.encounterId===id)},
    by_space:{filter:(space:number)=>[...rows.values()].filter(row=>row.spaceId===space)},
    by_chunk:{filter:(scope:readonly number[])=>[...rows.values()].filter(row=>row.spaceId===scope[0]&&row.chunkX===scope[1]&&row.chunkY===scope[2])},
    by_target:{filter:(id:Identity)=>[...rows.values()].filter(row=>(row.targetIdentity as Identity).isEqual(id))}};
}
function effectTable(){
  const rows:Row[]=[];
  return {rows,insert:(row:Row)=>{const saved={...row,id:BigInt(rows.length+1)};rows.push(saved);return saved;},
    id:{update:(row:Row)=>{rows[rows.findIndex(saved=>saved.id===row.id)]=row;return row;}},
    by_identity:{filter:(id:Identity)=>rows.filter(row=>(row.identity as Identity).isEqual(id))}};
}
function fixture(actualAttacks=false,boundedCollision=false,registry=sim.bootstrapContentRegistry()){
  const unit=sim.TILE_SIZE_FIXED,width=832,blocked=new Uint8Array(width*width),elevations=new Int16Array(width*width);
  for(const camp of sim.HEARTH_ENCOUNTERS)for(let y=camp.tileY-camp.radiusTiles-3;y<=camp.tileY+camp.radiusTiles+3;y++)
    for(let x=camp.tileX-camp.radiusTiles-3;x<=camp.tileX+camp.radiusTiles+3;x++)elevations[y*width+x]=camp.elevation;
  const collision={width,height:width,blocked,elevations,obstacles:[]};
  let policy:sim.CombatRegionPolicy|undefined=new sim.CombatRegionPolicy(sim.HEARTH_COMBAT_REGIONS);
  const counted:string[]=[];
  const scopeKeys:string[]=[];const scopeQueries:unknown[]=[];let collisionBuilds=0,waterBuilds=0;
  const scoped=()=>({by_chunk:{filter:(scope:unknown)=>{scopeQueries.push(scope);return [];}}});
  const db={world_wildlife_profile:table('npcId'),world_resource:scoped(),world_chest:scoped(),world_combat_target:scoped(),outdoor_encounter:table('id'),world_npc:table('id'),outdoor_enemy_profile:table('npcId'),
    outdoor_encounter_contribution:table('id'),enemy_attack:table('npcId'),player_position:table('identity'),
    membership:table('identity'),world_seed:table('id'),chance_key:table('id'),world_clock:table('id'),player_stats:table('identity'),player_combat_state:table('identity'),
    inventory_slot:table('id'),player_wallet:table('identity'),player_effect:effectTable(),
    player_cover:table('identity'),player_input:table('identity'),npc_doubt:table('npcId'),enemy_alarm:table('npcId'),enemy_fight:table('npcId'),player_skill_track:effectTable(),player_container_cell:{by_identity:{filter:()=>[]}},enemy_patch:table('id'),spell_state:table('id'),world_placeable:scoped()};
  const sender=Identity.fromString('a'.repeat(64));
  const player={identity:sender,spaceId:sim.TOPSIDE_SPACE_ID,x:676.5*unit,y:203.5*unit,moving:false,low:false,shroud:0,
    actionKind:'none',actionStartedTick:0n,equippedKind:'empty',equippedLit:false,chunkX:42,chunkY:12};
  db.player_position.insert(player);db.player_stats.insert({identity:sender,healthCenti:500,vigourCenti:0,regenTick:20n});
  db.inventory_slot.insert({id:'keepsake',itemKind:'guardian_seal',quantity:1});db.player_wallet.insert({identity:sender,bronze:99n});
  db.world_clock.insert({id:0,authorityTick:20n});
  const ctx={db,sender,senderAuth:{jwt:{}}};
  const kinds={ember_slime:'slime_small_red',ember_cowling:'cowling',cowling_pyromancer:'cowling_mage',cinder_skull:'flying_skull',caldera_warden:'cowling'};
  const searches=new Map<bigint,bigint>();
  let calendar=0n;
  const api=production({...sim,cropCalendarTick:()=>calendar,chance,chanceNumber,...campChanges,...decks,...enemyAbilities,...enemyLevel,...enemyWatch,...spellGuards,SenderError:Error,OUTDOOR_NPC_ID_BASE:8_900_000_000_000n,OUTDOOR_NATIVE_KINDS:kinds,OUTDOOR_NAMES:kinds,OUTDOOR_RETURN_PATHS:new Map(),OUTDOOR_SEARCH_TICKS:searches,MISSED_OUTDOOR_PATHS:new Map(),SLEEPING_CAMPS:new Map(),CAMPS_TO_SETTLE:{registry:null,ids:new Set()},
    contentRegistry:()=>registry,liveIslandCombatPolicy:()=>policy,
    publishedRuntime:()=>({staticView:{onPath:()=>true}}),
    liveIslandCollisionRuntime:()=>policy===undefined?null:{combatPolicy:policy},mapThingsNear:()=>[],
    waterCollisionForSpace:()=>{waterBuilds++;return collision;},
    collisionForSpace:(_ctx:unknown,_space:number,_actor:unknown,rows?:{chunkScope:Set<string>})=>{if(rows)scopeKeys.push(...rows.chunkScope);collisionBuilds++;return collision;},outdoorCollisionMap:()=>collision,combatElevationAt:(_collision:unknown,x:number,y:number)=>elevations[Math.floor(y/unit)*width+Math.floor(x/unit)]??-32768,
    chunkAt:(value:number)=>Math.floor(value/(unit*16)),parseNpcFacing:(value:string)=>value,requireAuthorizedSender:()=>{},stepCommittedRogueAttack:()=>true,
    updateWorldNpc:(_ctx:unknown,row:Row)=>db.world_npc.id.update(row),console:{warn:()=>{}},
    advancePlayerStats:()=>db.player_stats.identity.find(sender),resolvedStatsForRow:()=>({maxHealthCenti:10000,maxVigourCenti:10000}),
    resolveDefendedPlayerHit:(_ctx:unknown,_identity:unknown,_tick:unknown,_origin:unknown,damageCenti:number)=>({damageCenti,vigourCenti:0}),
    challengedBy:()=>undefined,enemyPace:()=>100,enemyHeld:()=>false,isAsleep:()=>false,clearBowCharge:()=>{},cancelFishingCastFor:()=>{},noteFight:()=>{},...combatStatus,
    recordWhenKnown:(_ctx:unknown,_who:unknown,kind:string)=>counted.push(kind),protectedInScene:()=>false,pauseScenesFor:()=>{},magicServices:{},questServices:{},
    teleportPlayer:(_ctx:unknown,row:Row,spaceId:number,x:number,y:number)=>db.player_position.identity.update({...row,spaceId,x,y}),
    combatRecovery:(_ctx:unknown,identity:Identity,tick:bigint,readyTick:bigint)=>db.player_combat_state.identity.update({identity,tick,readyTick}),
  },actualAttacks,boundedCollision);
  /** Noon on open grass. */
  const noises:object[]=[];
  const watch=(tick:bigint,players:readonly typeof player[])=>watchTick(ctx as never,registry,tick,players as never,
    ()=>({collision:collision as unknown as sim.CollisionMap,radiance:255,raining:false,lampsLit:false,map:null,biomeAt:()=>'meadow'}),{noises:noises as never});
  return {clock:(hour:number)=>{calendar=BigInt(Math.round(sim.AUTHORITY_TICKS_PER_DAY*sim.dayProgressAtClockTime(hour)));},noises,searches,publish:(next:sim.ContentRegistry)=>{registry=next;},counted,api,ctx,db,player,unit,collision,scopeKeys,scopeQueries,collisionBuilds:()=>collisionBuilds,waterBuilds:()=>waterBuilds,policy:()=>policy!,removePolicy:()=>{policy=undefined;},restorePolicy:()=>{policy=new sim.CombatRegionPolicy(sim.HEARTH_COMBAT_REGIONS);},
    watch,hurt:(id='cinder-ash-shore')=>{const camp=db.outdoor_encounter.id.find(id)!;db.outdoor_encounter.id.update({...camp,healthCenti:Number(camp.healthCenti)-600});},wake:(id='cinder-ash-shore')=>{for(const {npcId} of db.outdoor_enemy_profile.by_encounter.filter(id))enemyWatch.alarmEnemy(ctx as never,npcId as bigint,player,99n);},
    spawn:()=>api.stepOutdoorEncounters(ctx,20n,[],policy,watch(20n,[])),camp:(id='cinder-ash-shore')=>db.outdoor_encounter.id.find(id)!,
    tick:(tick:bigint,players:readonly typeof player[]=[player])=>api.stepOutdoorEncounters(ctx,tick,players,policy,watch(tick,players))};
}
describe('outdoor population authority',()=>{
  it('creates exactly five packs/seven members once and leaves the Warden dormant',()=>{
    const f=fixture();f.spawn();f.tick(40n);
    expect(f.db.outdoor_encounter.rows.size).toBe(5);expect(f.db.world_npc.rows.size).toBe(7);
    expect(f.camp('cinder-caldera-warden').phase).toBe('dormant');
    expect(f.db.outdoor_enemy_profile.rows.size).toBe(7);
    expect(f.camp().maximumHealthCenti).toBe(7200);
  });
  it('gathers resource collision by bounded chunk keys once for a whole population tick',()=>{
    const f=fixture(false,true);f.spawn();
    expect(f.collisionBuilds()).toBe(1);
    expect(f.scopeKeys).toContain('42:12'); // Static terrain buckets and live rows agree (BUG-234).
    expect(f.scopeQueries.length).toBeGreaterThan(0);expect(f.scopeQueries.length).toBeLessThan(400);
    for(const query of f.scopeQueries){
      expect(Array.isArray(query)).toBe(true);expect(query).toHaveLength(3);
      expect((query as number[])[0]).toBe(sim.TOPSIDE_SPACE_ID);
    }
    f.tick(21n,[]);expect(f.collisionBuilds()).toBe(1);
  });
  it('gathers only round the camps somebody is near, and never asks for the water under them',()=>{
    const f=fixture(false,true);f.spawn();f.scopeQueries.length=0;
    for(let tick=100n;tick<110n;tick++)f.tick(tick,[{...f.player,x:715.5*f.unit,y:209.5*f.unit}]);
    expect(f.collisionBuilds()).toBe(11);expect(f.waterBuilds()).toBe(0);
    const chunks=new Set(f.scopeQueries.map(query=>(query as number[]).slice(1).join())),near=(tileX:number,tileY:number)=>chunks.has([Math.floor(tileX/16),Math.floor(tileY/16)].join());
    const away=sim.HEARTH_ENCOUNTERS.find(camp=>camp.id==='cinder-caldera-warden')!;
    expect(near(715,209)).toBe(true);expect(near(away.tileX,away.tileY)).toBe(false);
  });
  it('prewarms the beginner pack before a first ferry arrival and keeps it on the shore approach',()=>{
    const f=fixture();f.spawn();
    const arrival=sim.HEARTH_ISLANDS.cinderwake.arrival;
    for(let x=arrival.tileX;x<=676;x++)f.tick(BigInt(40+x-arrival.tileX),[{...f.player,x:(x+.5)*f.unit,y:203.5*f.unit}]);
    expect(f.camp().generation).toBe(1n);expect(f.db.world_npc.id.find(8_900_000_000_000n)).not.toBeNull();
  });
  it('never first-spawns a pack on an arriving player',()=>{
    const f=fixture();f.tick(20n);
    expect(f.db.outdoor_encounter.id.find('cinder-ash-shore')).toBeNull();
    expect(f.db.world_npc.id.find(8_900_000_000_000n)).toBeNull();
  });
  it('refuses missing policy and foreign NPC id collisions without partial pack writes',()=>{
    const f=fixture();f.removePolicy();f.spawn();expect(f.db.world_npc.rows.size).toBe(0);
    const g=fixture();g.db.world_npc.insert({id:8_900_000_000_001n,kind:'foreign'});g.spawn();
    expect(g.db.outdoor_encounter.id.find('cinder-ash-shore')).toBeNull();
    expect(g.db.world_npc.id.find(8_900_000_000_000n)).toBeNull();
    expect(g.db.world_npc.id.find(8_900_000_000_001n)?.kind).toBe('foreign');
  });
  it('stages the first two tells six ticks apart even when engagement starts long after spawning',()=>{
    const f=fixture();f.spawn();
    const second={...f.player,identity:Identity.fromString('b'.repeat(64)),x:680.5*f.unit,y:206.5*f.unit};
    const players=[f.player,second];f.wake();f.tick(100n,players);
    expect(f.db.enemy_attack.rows.size).toBe(1);
    f.tick(105n,players);expect(f.db.enemy_attack.rows.size).toBe(1);
    f.tick(106n,players);expect(f.db.enemy_attack.rows.size).toBe(2);
  });
  it('persists the mage bolt/bolt/burst cadence at commitment, including the burst damage snapshot',()=>{
    const f=fixture();f.spawn();const npcId=8_900_000_000_032n;
    const player={...f.player,x:725.5*f.unit,y:172.5*f.unit};
    let tick=100n;f.wake('cinder-terrace-kiln');
    for(const pattern of ['bolt','bolt','burst','bolt']){
      f.tick(tick,[player]);
      const attack=f.db.enemy_attack.npcId.find(npcId)!;
      expect(attack.pattern).toBe(pattern);expect(attack.damageCenti).toBe(pattern==='burst'?700:800);
      const profile=f.db.outdoor_enemy_profile.npcId.find(npcId)!;
      tick=BigInt(String(profile.nextAttackTick));f.db.enemy_attack.npcId.delete(npcId);
    }
  });
  it('requires both a completed cooldown and thirty quiet seconds before advancing generation',()=>{
    const f=fixture();f.spawn();f.db.outdoor_encounter.id.update({...f.camp(),phase:'completed',healthCenti:0,respawnAfterTick:6000n});
    f.tick(6000n);expect(f.camp().generation).toBe(1n);
    f.tick(6580n,[]);expect(f.camp().generation).toBe(1n);
    f.tick(6600n,[]);expect(f.camp().generation).toBe(2n);expect(f.camp().healthCenti).toBe(7200);
  });
  it('clears commitments immediately on policy removal and preserves the generation for inspection',()=>{
    const f=fixture();f.spawn();f.wake();f.tick(100n);expect(f.db.enemy_attack.rows.size).toBeGreaterThan(0);
    f.removePolicy();f.tick(101n);
    expect(f.db.enemy_attack.rows.size).toBe(0);expect(f.camp().phase).toBe('active');
    expect(f.camp().conflict).toBe('combat_policy_removed');expect(f.camp().generation).toBe(1n);
  });
  it('leashes after eighty targetless ticks and resets the whole pack without rerolling',()=>{
    const f=fixture();f.spawn();f.wake();f.tick(100n);f.hurt();f.tick(179n,[]);expect(f.camp().phase).toBe('active');
    f.tick(180n,[]);expect(f.camp().phase).toBe('returning');expect(f.db.enemy_attack.rows.size).toBe(0);
    f.db.outdoor_encounter_contribution.insert({id:'credit',encounterId:'cinder-ash-shore',generation:1n});
    f.tick(700n,[]);expect(f.camp().phase).toBe('active');expect(f.camp().generation).toBe(1n);
    expect(f.db.outdoor_encounter_contribution.rows.size).toBe(0);
  });
  it('fights again as soon as everybody is home, although whoever left stays near, and pays nothing for the fight before (BUG-253)',()=>{
    const f=fixture();f.spawn();f.wake();f.tick(100n);const [first]=f.db.outdoor_enemy_profile.by_encounter.filter('cinder-ash-shore');
    const body=()=>f.db.world_npc.id.find(first!.npcId)!;
    f.hurt();f.db.world_npc.id.update({...body(),health:1,x:Number(body().x)+2*f.unit});
    f.db.outdoor_encounter_contribution.insert({id:'credit',encounterId:'cinder-ash-shore',generation:1n});
    // Three tiles beyond the edge of the camp.
    const beside={...f.player,x:687.5*f.unit};
    for(let tick=101n;tick<=181n;tick++)f.tick(tick,[beside]);
    expect(f.camp()).toMatchObject({phase:'returning',healthCenti:6600});
    for(let tick=182n;tick<=300n;tick++)f.tick(tick,[beside]);
    expect(f.camp()).toMatchObject({phase:'active',generation:1n,healthCenti:7200,activated:false});
    expect(body()).toMatchObject({health:first!.maximumHealth,x:body().homeX,y:body().homeY});
    expect(f.db.outdoor_encounter_contribution.rows.size).toBe(0);
    f.wake();for(let tick=301n;tick<=340n;tick++)f.tick(tick);
    expect(f.camp().activated).toBe(true);expect(f.db.enemy_attack.rows.size).toBeGreaterThan(0);
  });
  it('fills up again only after thirty quiet seconds when nobody has stayed near',()=>{
    const f=fixture();f.spawn();f.wake();f.tick(100n);f.hurt();
    for(let tick=101n;tick<=699n;tick++)f.tick(tick,[]);
    expect(f.camp()).toMatchObject({phase:'returning',healthCenti:6600});
    f.tick(700n,[]);expect(f.camp()).toMatchObject({phase:'active',generation:1n,healthCenti:7200});
  });
  it('preserves completed cooldown through a temporary policy conflict and resumes after revalidation',()=>{
    const f=fixture();f.spawn();f.db.outdoor_encounter.id.update({...f.camp(),phase:'completed',healthCenti:0,respawnAfterTick:6000n});
    f.removePolicy();f.tick(40n,[]);expect(f.camp().phase).toBe('completed');
    f.restorePolicy();f.tick(60n,[]);expect(f.camp().conflict).toBe('');
    f.tick(660n,[]);expect(f.camp().generation).toBe(1n);
    f.tick(6000n,[]);expect(f.camp().generation).toBe(2n);
  });
  it('does not immediately leash an old idle pack on its first obstructed approach',()=>{
    const f=fixture();f.spawn();
    for(let y=200;y<=208;y++)for(const x of [677,679])f.collision.blocked[y*832+x] = 1;
    f.tick(1000n,[{...f.player,x:678.5*f.unit,y:203.5*f.unit}]);
    expect(f.camp().phase).toBe('active');expect(f.camp().activated).toBe(false);
    expect(f.db.enemy_attack.rows.size).toBe(0);
  });
  it('shares two searches a tick and remembers a fenced-off destination for a second (BUG-234)',()=>{
    const f=fixture();f.spawn();const definition=sim.HEARTH_ENCOUNTERS[0]!,u=f.unit;
    const target={x:678.5*u,y:206.5*u},npc={id:9n,x:674.5*u,y:206.5*u,homeX:675.5*u,homeY:206.5*u};
    for(let x=677;x<=679;x++)for(let y=205;y<=207;y++)if(x!==678||y!==206)f.collision.blocked[y*832+x]=1;
    const find=(id:bigint,budget:{tick:bigint;left:number},x=npc.x)=>f.api.outdoorReturnWaypoint({...npc,id,x},definition,f.policy(),f.collision,target,budget);
    const first={tick:100n,left:2};
    for(const id of [9n,10n,11n])expect(find(id,first)).toBeNull();
    expect(first.left).toBe(0);
    const later={tick:101n,left:2};
    expect(find(9n,later)).toBeNull();expect(later.left).toBe(2);
    expect(find(11n,later)).toBeNull();expect(later.left).toBe(1);
    expect(find(10n,later,npc.x+u)).toBeNull();expect(later.left).toBe(1);
    const retry={tick:100n+BigInt(sim.AUTHORITY_HZ),left:2};
    expect(find(9n,retry)).toBeNull();expect(retry.left).toBe(1);
  });
  it('bounds new searches for a single foe even when its target moves (BUG-234)',()=>{
    const f=fixture(),definition=sim.HEARTH_ENCOUNTERS[0]!,u=f.unit;
    const npc={id:99n,x:678.5*u,y:206.5*u,homeX:676.5*u,homeY:203.5*u};
    for(let y=202;y<=208;y++)f.collision.blocked[y*832+677]=1;
    const budget={tick:100n,left:2};
    for(let n=0;n<5;n++){
      budget.tick=100n+BigInt(n);
      f.api.outdoorReturnWaypoint(npc,definition,f.policy(),f.collision,{x:676.5*u,y:(203.5+n)*u},budget);
    }
    expect(budget.left).toBe(1);
    budget.tick=105n;
    expect(f.api.outdoorReturnWaypoint(npc,definition,f.policy(),f.collision,undefined,budget)).not.toBeNull();
    expect(budget.left).toBe(0);
  });
  it.each(['charge','bolt','dive','pulse','burst'] as const)('checks the same trunk for %s, arrows and thrown stones (BUG-234)',pattern=>{
    for(const covered of [false,true]){
      const f=fixture(true); f.spawn();
      const definition=sim.HEARTH_ENCOUNTERS[0]!,u=f.unit,id=8_900_000_000_000n;
      const npc={...f.db.world_npc.id.find(id)!,x:674.5*u,y:205.5*u};
      f.db.world_npc.id.update(npc);
      const target={...f.player,x:678.5*u,y:npc.y};
      f.db.player_position.identity.update(target);
      const stats=f.db.player_stats.identity.find(target.identity)!;
      f.db.player_stats.identity.update({...stats,healthCenti:10000});
      const attack={...sim.commitEnemyAttack(pattern,1n,100n,npc,target,5*u),npcId:id,targetIdentity:target.identity,lastProcessedTick:100n,
        elevation:definition.elevation,damageCenti:1000,hitIdentities:[],spaceId:0,chunkX:42,chunkY:12};
      f.db.enemy_attack.insert(attack);
      const left=676*u;
      if(covered)(f.collision.obstacles as sim.CollisionObstacle[]).push({left,right:left+u-1,top:204*u,bottom:207*u-1});
      expect(sim.shotObstructed(target,npc,f.collision)).toBe(covered);
      const stone=sim.lureLanding(npc,target,{nearestTiles:1,farthestTiles:6},f.collision);
      expect(covered?stone!.x<left:stone!.x===target.x).toBe(true);
      for(let n=1;n<=attack.tellTicks+attack.activeTicks;n++){
        const row=f.db.enemy_attack.npcId.find(id);
        if(!row||row.activeTicks===0)break;
        f.api.stepCommittedRogueAttack(f.ctx,f.db.world_npc.id.find(id),row,100n+BigInt(n),f.collision,{players:[target],policy:f.policy(),definition});
      }
      expect(Number(f.db.player_stats.identity.find(target.identity)?.healthCenti)<10000).toBe(!covered);
      if(covered)expect(Number(f.db.world_npc.id.find(id)?.x)).toBeLessThan(left);
    }
  });
  it('can step out of a footprint but cannot go deeper into it (BUG-234)',()=>{
    const f=fixture(),u=f.unit,definition=sim.HEARTH_ENCOUNTERS[0]!,from={x:678.5*u,y:206.5*u};
    (f.collision.obstacles as sim.CollisionObstacle[]).push({left:from.x+u/8,right:from.x+u,top:from.y-u,bottom:from.y});
    const step=(dx:number)=>f.api.outdoorMovementAllowed(f.policy(),definition,from,{x:from.x+dx,y:from.y},f.collision);
    expect(step(-u/16)).toBe(true);
    expect(step(u/16)).toBe(false);
  });
  it('walks home and lets the reset clock run when a challenger is fenced in (BUG-234)',()=>{
    const f=fixture();f.spawn();const id=8_900_000_000_064n,encounterId='cinder-caldera-warden',u=f.unit;
    const player={...f.player,x:721.5*u,y:120.5*u};
    f.db.player_position.identity.update(player);
    f.api.activateOutdoorEncounter(f.ctx,{encounterId});
    const behind={...player,y:123.5*u};
    f.db.player_position.identity.update(behind);
    for(let x=720;x<=722;x++)for(let y=122;y<=124;y++)if(x!==721||y!==123)f.collision.blocked[y*832+x]=1;
    const npc=f.db.world_npc.id.find(id)!;
    f.db.world_npc.id.update({...npc,x:722.5*u});
    f.tick(40n,[behind]);
    expect(f.db.world_npc.id.find(id)?.wanderDirection).toBe('returning');
    expect(Number(f.db.world_npc.id.find(id)?.x)).toBeLessThan(722.5*u);
    f.tick(41n,[behind]);
    expect(f.camp(encounterId).lastTargetTick).toBe(40n);
  });
  it('routes a chase around a pillar without replacing the way home (BUG-234)',()=>{
    const f=fixture();f.spawn();const definition=sim.HEARTH_ENCOUNTERS[0]!,unit=f.unit;
    const npc={id:8_900_000_000_000n,x:678.5*unit,y:206.5*unit,homeX:679.5*unit,homeY:206.5*unit};
    const target={x:676.5*unit,y:206.5*unit};
    (f.collision.obstacles as sim.CollisionObstacle[]).push({left:677*unit,right:678*unit-1,top:205*unit,bottom:207*unit-1});
    const next=f.api.outdoorReturnWaypoint(npc,definition,f.policy(),f.collision,target);
    expect(next).not.toBeNull();
    expect(next.y).not.toBe(npc.y);
    expect(f.api.outdoorMovementAllowed(f.policy(),definition,npc,next,f.collision)).toBe(true);
    expect(f.api.outdoorReturnWaypoint(npc,definition,f.policy(),f.collision)).toEqual({x:npc.homeX,y:npc.homeY});
  });
  it('returns around a wall using a bounded route that temporarily moves away from home',()=>{
    const f=fixture();f.spawn();const definition=sim.HEARTH_ENCOUNTERS[0]!;
    for(let y=200;y<=207;y++)f.collision.blocked[y*832+677] = 1;
    let npc={id:8_900_000_000_000n,x:678.5*f.unit,y:206.5*f.unit,homeX:676.5*f.unit,homeY:203.5*f.unit};
    let detoured=false;
    for(let step=0;step<64&&(npc.x!==npc.homeX||npc.y!==npc.homeY);step++){
      const next=f.api.outdoorReturnWaypoint(npc,definition,f.policy(),f.collision) as {x:number;y:number}|null;
      expect(next).not.toBeNull();if(next===null)return;
      expect(f.api.outdoorMovementAllowed(f.policy(),definition,npc,next,f.collision)).toBe(true);
      detoured ||= next.y/f.unit<200||next.y/f.unit>208;
      npc={...npc,...next};
    }
    expect(npc.x).toBe(npc.homeX);expect(npc.y).toBe(npc.homeY);expect(detoured).toBe(true);
  });
  it('recovers a lethal outdoor hit at the dock without touching inventory/currency and ignores a second old-position hit',()=>{
    const f=fixture(true);f.spawn();const definition=sim.HEARTH_ENCOUNTERS[0]!;
    const npc=f.db.world_npc.id.find(8_900_000_000_000n)!;
    const attack={...sim.commitEnemyAttack('burst',1n,100n,{x:Number(npc.x),y:Number(npc.y)},f.player,2*f.unit),
      npcId:npc.id,targetIdentity:f.player.identity,lastProcessedTick:113n,elevation:0,damageCenti:1000,hitIdentities:[],spaceId:0,chunkX:npc.chunkX,chunkY:npc.chunkY};
    f.db.enemy_attack.insert(attack);
    f.api.stepCommittedRogueAttack(f.ctx,npc,attack,114n,f.collision,{players:[f.player],policy:f.policy(),definition});
    const recovered=f.db.player_position.identity.find(f.player.identity)!;
    expect(recovered.x).toBe((sim.HEARTH_ISLANDS.cinderwake.arrival.tileX+.5)*f.unit);
    expect(recovered.y).toBe((sim.HEARTH_ISLANDS.cinderwake.arrival.tileY+.5)*f.unit+sim.PLAYER_HITBOX_FOOT_OFFSET);
    expect(f.db.player_stats.identity.find(f.player.identity)?.healthCenti).toBe(3500);
    expect(f.db.player_stats.identity.find(f.player.identity)?.vigourCenti).toBe(2500);
    f.api.stepCommittedRogueAttack(f.ctx,npc,{...attack,hitIdentities:[]},114n,f.collision,{players:[f.player],policy:f.policy(),definition});
    expect(f.db.player_stats.identity.find(f.player.identity)?.healthCenti).toBe(3500);
    expect(f.db.inventory_slot.id.find('keepsake')).toMatchObject({itemKind:'guardian_seal',quantity:1});
    expect(f.db.player_wallet.identity.find(f.player.identity)?.bronze).toBe(99n);
  });
  it('leaves a knocked-out player Winded for 90 seconds, once, and restarts the timer on the next knockout',()=>{
    const f=fixture(true);const collision=f.collision;
    f.api.recoverOutdoorKnockout(f.ctx,f.player,114n,f.policy(),collision);
    expect(f.db.player_effect.rows).toHaveLength(1);
    expect(f.db.player_effect.rows[0]).toMatchObject({identity:f.player.identity,effectKind:'winded',stacks:1,appliedTick:114n,expiresTick:1914n});
    f.api.recoverOutdoorKnockout(f.ctx,f.player,1000n,f.policy(),collision);
    expect(f.db.player_effect.rows).toHaveLength(1);
    expect(f.db.player_effect.rows[0]).toMatchObject({stacks:1,appliedTick:1000n,expiresTick:2800n});
    const modifiers=sim.modifiersForEffects(f.db.player_effect.rows as unknown as sim.PlayerEffectState[],1001n,
      kind=>sim.runtimeEffectDefinition(sim.bootstrapContentRegistry(),kind));
    expect(modifiers).toEqual([expect.objectContaining({target:'vigourRegen',layer:'pctAdd',value:-5000})]);
  });
  it('still recovers the player when the content pack has no Winded effect',()=>{
    const full=sim.bootstrapContentRegistry();
    const effects=Object.fromEntries(Object.entries(full.compiled.effects).filter(([kind])=>kind!=='winded'));
    const f=fixture(true,false,{...full,compiled:{...full.compiled,effects}} as typeof full);
    f.api.recoverOutdoorKnockout(f.ctx,f.player,114n,f.policy(),f.collision);
    expect(f.db.player_effect.rows).toHaveLength(0);
    expect(f.db.player_stats.identity.find(f.player.identity)?.healthCenti).toBe(3500);
  });
  it('keeps a blocked skull dive stationary through its full recovery before repositioning',()=>{
    const f=fixture(true);f.spawn();
    const profile=[...f.db.outdoor_enemy_profile.rows.values()].find(row=>row.enemyKind==='cinder_skull')!;
    const npc=f.db.world_npc.id.find(profile.npcId)!;
    const definition=sim.HEARTH_ENCOUNTERS.find(row=>row.id===profile.encounterId)!;
    const target={...f.player,x:Number(npc.x)+2*f.unit,y:Number(npc.y)};
    const attack={...sim.commitEnemyAttack('dive',1n,100n,{x:Number(npc.x),y:Number(npc.y)},target,3*f.unit),
      npcId:npc.id,targetIdentity:f.player.identity,lastProcessedTick:111n,elevation:definition.elevation,damageCenti:1000,hitIdentities:[],spaceId:0,chunkX:npc.chunkX,chunkY:npc.chunkY};
    f.db.enemy_attack.insert(attack);
    // Block the first active movement, then remove the obstruction: recovery
    // must remain committed even though movement becomes possible next tick.
    const tile=Math.floor(Number(npc.y)/f.unit)*832+Math.floor(Number(npc.x)/f.unit);
    f.collision.blocked[tile] = 1;
    f.api.stepCommittedRogueAttack(f.ctx,npc,attack,112n,f.collision,{players:[target],policy:f.policy(),definition});
    f.collision.blocked[tile] = 0;
    expect(f.db.enemy_attack.npcId.find(npc.id)).toMatchObject({tellTicks:0,activeTicks:0,startedTick:112n});
    expect(f.db.outdoor_enemy_profile.npcId.find(npc.id)?.nextAttackTick).toBe(204n);
    for(let tick=113n;tick<124n;tick++){
      const current=f.db.world_npc.id.find(npc.id)!;
      f.api.stepCommittedRogueAttack(f.ctx,current,f.db.enemy_attack.npcId.find(npc.id),tick,f.collision,{players:[target],policy:f.policy(),definition});
      expect(f.db.world_npc.id.find(npc.id)).toMatchObject({x:npc.x,y:npc.y,moving:false,wanderDirection:'recovery'});
    }
    expect(f.api.stepCommittedRogueAttack(f.ctx,f.db.world_npc.id.find(npc.id),f.db.enemy_attack.npcId.find(npc.id),124n,f.collision,{players:[target],policy:f.policy(),definition})).toBe(false);
    expect(f.db.enemy_attack.npcId.find(npc.id)).toBeNull();
  });
  it('keeps the awakened guardian looking for a way around cover without shooting through it (BUG-234)',()=>{
    const f=fixture();f.spawn();const id=8_900_000_000_064n,encounterId='cinder-caldera-warden';
    const player={...f.player,x:721.5*f.unit,y:120.5*f.unit};
    f.db.player_position.identity.update(player);
    f.api.activateOutdoorEncounter(f.ctx,{encounterId});
    (f.collision.obstacles as sim.CollisionObstacle[]).push({left:721*f.unit,right:722*f.unit-1,top:119*f.unit,bottom:120*f.unit-1});
    const behind={...player,y:122.5*f.unit};
    f.db.player_position.identity.update(behind);
    f.tick(600n,[behind]);
    expect(f.camp(encounterId)).toMatchObject({phase:'active',activated:true,lastTargetTick:600n});
    expect(f.db.enemy_attack.npcId.find(id)).toBeNull();
    expect(f.db.world_npc.id.find(id)).toMatchObject({moving:true,wanderDirection:'pursuing'});
  });
  it.each([41n,57n,67n])('defers a Warden threshold crossed at tick %s until the committed recovery ends',crossingTick=>{
    const f=fixture(true);f.spawn();const id=8_900_000_000_064n,encounterId='cinder-caldera-warden';
    const player={...f.player,x:721.5*f.unit,y:120.5*f.unit};
    f.db.player_position.identity.update(player);f.db.player_stats.identity.update({...f.db.player_stats.identity.find(player.identity),healthCenti:10000});
    f.api.activateOutdoorEncounter(f.ctx,{encounterId});f.tick(40n,[player]);
    const committed={...f.db.enemy_attack.npcId.find(id)};
    expect(committed).toMatchObject({pattern:'charge',tellTicks:16,activeTicks:8,recoveryTicks:16,startedTick:40n});
    for(let tick=41n;tick<80n;tick++){
      if(tick===crossingTick){
        f.db.world_npc.id.update({...f.db.world_npc.id.find(id),health:300});
        f.db.outdoor_encounter.id.update({...f.camp(encounterId),healthCenti:30000});
      }
      f.tick(tick,[player]);
      expect(f.db.outdoor_enemy_profile.npcId.find(id)?.wardenPhase).toBe(1);
      expect(f.db.enemy_attack.npcId.find(id)).toMatchObject({pattern:'charge',startedTick:40n,tellTicks:16,activeTicks:8,recoveryTicks:16});
    }
    f.tick(80n,[player]);
    expect(f.db.outdoor_enemy_profile.npcId.find(id)).toMatchObject({wardenPhase:2,attackCycle:0,phaseCueUntilTick:100n});
    expect(f.db.enemy_attack.npcId.find(id)).toBeNull();
    for(let tick=81n;tick<100n;tick++)f.tick(tick,[player]);
    expect(f.db.world_npc.id.find(id)?.wanderDirection).toBe('phase_2');
    f.tick(100n,[player]);
    expect(f.db.enemy_attack.npcId.find(id)).toMatchObject({pattern:'burst',startedTick:100n,tellTicks:23,activeTicks:1,recoveryTicks:16});
  });
  it('applies a skipped phase directly and preserves the transition cue across a resumed controller',()=>{
    const f=fixture();f.spawn();const id=8_900_000_000_064n,encounterId='cinder-caldera-warden';
    const player={...f.player,x:721.5*f.unit,y:119.5*f.unit};f.db.player_position.identity.update(player);
    f.api.activateOutdoorEncounter(f.ctx,{encounterId});
    f.db.world_npc.id.update({...f.db.world_npc.id.find(id),health:149});
    f.db.outdoor_encounter.id.update({...f.camp(encounterId),healthCenti:14900});
    f.tick(40n,[player]);
    expect(f.db.outdoor_enemy_profile.npcId.find(id)).toMatchObject({wardenPhase:3,phaseCueUntilTick:60n});
    f.tick(59n,[player]);expect(f.db.enemy_attack.npcId.find(id)).toBeNull();
    f.tick(60n,[player]);expect(f.db.enemy_attack.npcId.find(id)).toMatchObject({pattern:'charge',tellTicks:16,recoveryTicks:16});
  });
  it('telegraphs two stable add slots, respects spawn grace, and keeps the base health pool unchanged',()=>{
    const f=fixture();f.spawn();const bossId=8_900_000_000_064n,encounterId='cinder-caldera-warden';
    const player={...f.player,x:721.5*f.unit,y:119.5*f.unit};f.db.player_position.identity.update(player);
    f.api.activateOutdoorEncounter(f.ctx,{encounterId});
    f.db.world_npc.id.update({...f.db.world_npc.id.find(bossId),health:150});
    f.db.outdoor_encounter.id.update({...f.camp(encounterId),healthCenti:15000});f.tick(40n,[player]);
    const adds=()=>[...f.db.outdoor_enemy_profile.by_encounter.filter(encounterId)].filter(row=>row.role==='add');
    expect(adds().map(row=>row.npcId)).toEqual([bossId+1n,bossId+2n]);
    expect(adds().map(row=>row.summonState)).toEqual(['marking','marking']);
    for(let tick=41n;tick<=59n;tick++)f.tick(tick,[player]);expect(f.db.world_npc.id.find(bossId+1n)).toBeNull();
    f.tick(60n,[player]);expect(adds().map(row=>row.summonState)).toEqual(['spawned','spawned']);
    expect(adds().map(row=>row.nextAttackTick)).toEqual([80n,86n]);
    const positions=adds().map(row=>f.db.world_npc.id.find(row.npcId)!);
    for(let tick=61n;tick<80n;tick++)f.tick(tick,[player]);
    expect(f.camp(encounterId)).toMatchObject({maximumHealthCenti:45000,healthCenti:15000,conflict:''});
    for(const npc of positions)expect(f.db.world_npc.id.find(npc.id)).toMatchObject({x:npc.x,y:npc.y,moving:false});
    f.db.world_npc.id.update({...positions[0]!,health:0});
    f.db.outdoor_enemy_profile.npcId.update({...adds()[0]!,summonState:'dead'});
    f.tick(100n,[player]);expect(f.db.world_npc.id.find(bossId+1n)?.health).toBe(0);
    f.db.world_npc.id.delete(bossId+1n);f.tick(120n,[player]);
    expect(f.camp(encounterId).conflict).toBe('');expect(adds()).toHaveLength(2);
    f.removePolicy();f.tick(121n,[player]);expect(adds()).toHaveLength(0);
    expect(f.db.world_npc.id.find(bossId+2n)).toBeNull();
  });
  it('defers occupied summon pads independently and rechecks occupancy at the end of the mark',()=>{
    const f=fixture();f.spawn();const bossId=8_900_000_000_064n,encounterId='cinder-caldera-warden';
    const player={...f.player,x:721.5*f.unit,y:119.5*f.unit};f.db.player_position.identity.update(player);
    f.api.activateOutdoorEncounter(f.ctx,{encounterId});
    f.db.world_npc.id.update({...f.db.world_npc.id.find(bossId),health:150});
    f.db.outdoor_encounter.id.update({...f.camp(encounterId),healthCenti:15000});
    const left={...player,x:715.5*f.unit,y:116.5*f.unit},right={...player,x:727.5*f.unit,y:116.5*f.unit};
    f.tick(40n,[left]);
    expect(f.db.outdoor_enemy_profile.npcId.find(bossId+1n)?.summonState).toBe('pending');
    expect(f.db.outdoor_enemy_profile.npcId.find(bossId+2n)?.summonState).toBe('marking');
    f.tick(60n,[right]);
    expect(f.db.world_npc.id.find(bossId+2n)).toBeNull();
    expect(f.db.outdoor_enemy_profile.npcId.find(bossId+2n)?.summonState).toBe('pending');
    for(let tick=61n;tick<=80n;tick++)f.tick(tick,[player]);expect(f.db.world_npc.id.find(bossId+1n)).not.toBeNull();
    expect(f.db.world_npc.id.find(bossId+2n)).toBeNull();
    for(let tick=81n;tick<=100n;tick++)f.tick(tick,[player]);expect(f.db.world_npc.id.find(bossId+2n)).not.toBeNull();
    expect(f.camp(encounterId).conflict).toBe('');
  });
  it('re-arms a stale summon warning without duplicating already spawned slots',()=>{
    const f=fixture();f.spawn();const bossId=8_900_000_000_064n,encounterId='cinder-caldera-warden';
    const player={...f.player,x:721.5*f.unit,y:119.5*f.unit};f.db.player_position.identity.update(player);
    f.api.activateOutdoorEncounter(f.ctx,{encounterId});
    f.db.world_npc.id.update({...f.db.world_npc.id.find(bossId),health:150});
    f.db.outdoor_encounter.id.update({...f.camp(encounterId),healthCenti:15000});f.tick(40n,[player]);
    f.tick(1000n,[player]);
    expect(f.db.outdoor_enemy_profile.npcId.find(bossId+1n)).toMatchObject({summonState:'marking',summonTick:1000n});
    expect(f.db.world_npc.id.find(bossId+1n)).toBeNull();
    for(let tick=1001n;tick<1020n;tick++)f.tick(tick,[player]);
    expect(f.db.world_npc.id.find(bossId+1n)).toBeNull();f.tick(1020n,[player]);
    const count=f.db.world_npc.rows.size;
    expect(f.db.outdoor_enemy_profile.npcId.find(bossId+1n)).toMatchObject({summonState:'spawned',nextAttackTick:1040n});
    f.tick(1100n,[player]);expect(f.db.world_npc.rows.size).toBe(count);
    expect(f.db.outdoor_enemy_profile.npcId.find(bossId+1n)?.summonState).toBe('spawned');
  });
  it('resets the phase and add wave only with a full quiet leash reset, keeping generation and reward identity',()=>{
    const f=fixture();f.spawn();const bossId=8_900_000_000_064n,encounterId='cinder-caldera-warden';
    const player={...f.player,x:721.5*f.unit,y:119.5*f.unit};f.db.player_position.identity.update(player);
    f.api.activateOutdoorEncounter(f.ctx,{encounterId});
    f.db.world_npc.id.update({...f.db.world_npc.id.find(bossId),health:150});
    f.db.outdoor_encounter.id.update({...f.camp(encounterId),healthCenti:15000});f.tick(40n,[player]);
    const before=f.camp(encounterId);
    f.db.outdoor_encounter.id.update({...before,phase:'returning',activated:false,lastNearbyTick:40n,returnStartedTick:41n});
    f.tick(100n,[]);
    expect(f.db.outdoor_enemy_profile.npcId.find(bossId+1n)).toBeNull();
    expect(f.db.outdoor_enemy_profile.npcId.find(bossId)?.wardenPhase).toBe(3);
    f.tick(640n,[]);
    expect(f.camp(encounterId)).toMatchObject({phase:'dormant',generation:before.generation,rewardJson:before.rewardJson,healthCenti:45000});
    expect(f.db.outdoor_enemy_profile.npcId.find(bossId)).toMatchObject({wardenPhase:1,attackCycle:0,phaseCueUntilTick:0n});
    expect(f.db.world_npc.id.find(bossId)?.health).toBe(450);
  });
  it('rejects a cached add impact after the boss completion has removed its authority rows',()=>{
    const f=fixture(true);f.spawn();const bossId=8_900_000_000_064n,encounterId='cinder-caldera-warden';
    const boss=f.db.world_npc.id.find(bossId)!,profile=f.db.outdoor_enemy_profile.npcId.find(bossId)!;
    const npc:Row={...boss,id:bossId+1n,health:36};const player={...f.player,x:Number(boss.x),y:Number(boss.y)};
    f.db.world_npc.insert(npc);f.db.outdoor_enemy_profile.insert({...profile,npcId:npc.id,role:'add',summonState:'spawned'});
    f.db.player_position.identity.update(player);
    const attack={...sim.commitEnemyAttack('burst',1n,100n,{x:Number(npc.x),y:Number(npc.y)},player,2*f.unit),
      npcId:npc.id,targetIdentity:player.identity,lastProcessedTick:113n,elevation:3,damageCenti:1000,hitIdentities:[],spaceId:0,chunkX:npc.chunkX,chunkY:npc.chunkY};
    f.db.enemy_attack.insert(attack);f.db.outdoor_encounter.id.update({...f.camp(encounterId),phase:'completed',healthCenti:0});
    f.api.clearOutdoorAdds(f.ctx,encounterId);
    expect(f.api.stepCommittedRogueAttack(f.ctx,npc,attack,114n,f.collision,{players:[player],policy:f.policy(),definition:sim.HEARTH_ENCOUNTERS[4]})).toBe(false);
    expect(f.db.player_stats.identity.find(player.identity)?.healthCenti).toBe(500);
    expect(f.db.enemy_attack.npcId.find(npc.id)).toBeNull();expect(f.db.world_npc.id.find(npc.id)).toBeNull();
  });
  it('requires an in-range Warden interaction, then rejects duplicate activation',()=>{
    const f=fixture();f.spawn();const encounterId='cinder-caldera-warden';
    expect(()=>f.api.activateOutdoorEncounter(f.ctx,{encounterId})).toThrow('encounter_out_of_reach');
    f.db.player_position.identity.update({...f.player,x:721.5*f.unit,y:119.5*f.unit});
    f.api.activateOutdoorEncounter(f.ctx,{encounterId});expect(f.camp(encounterId).phase).toBe('active');
    expect(()=>f.api.activateOutdoorEncounter(f.ctx,{encounterId})).toThrow('encounter_unavailable');
  });
});
describe('a camp that looks and listens',()=>{
  type F=ReturnType<typeof fixture>;
  const basalt='cinder-south-basalt';
  const npc=(f:F,id:bigint)=>f.db.world_npc.id.find(id)!;
  /** The one enemy of the basalt field stands in the middle and looks south. */
  const basaltCamp=()=>{const f=fixture();f.spawn();const enemy=[...f.db.outdoor_enemy_profile.by_encounter.filter(basalt)][0]!.npcId as bigint;return {f,enemy};};
  const at=(f:F,x:number,y:number,more:Row={})=>({...f.player,x:x*f.unit,y:y*f.unit,...more});
  const run=(f:F,from:number,to:number,player:Row)=>{f.db.player_position.identity.update(player as never);for(let tick=from;tick<=to;tick++)f.tick(BigInt(tick),[f.db.player_position.identity.find(player.identity) as never]);};

  it('rests a scout stranded behind a wall without a path search at an empty camp (BUG-234)',()=>{
    const {f,enemy}=basaltCamp(),home=npc(f,enemy);
    f.db.world_npc.id.update({...home,x:719.5*f.unit});
    f.collision.blocked[205*832+717]=1;
    for(let tick=100n;tick<620n;tick++)f.tick(tick,[]);
    expect(f.searches.size).toBe(0);
    expect(npc(f,enemy).x).toBe(719.5*f.unit);
    f.tick(620n,[]);
    expect(npc(f,enemy)).toMatchObject({x:home.x,y:home.y,moving:false});
    expect(f.searches.size).toBe(0);
  });
  it('never notices somebody who stands still behind it, however near and however bright the day',()=>{
    const {f,enemy}=basaltCamp();expect(npc(f,enemy).x).toBe(715.5*f.unit);
    run(f,100,1100,at(f,715.5,203.5));
    expect(f.db.enemy_alarm.rows.size).toBe(0);expect(f.camp(basalt).activated).toBe(false);expect(f.counted).toEqual([]);
    expect(['watching','turning']).toContain(npc(f,enemy).wanderDirection);
  });
  it('is suspicious of somebody in front of it first, and attacks when it is sure',()=>{
    const {f,enemy}=basaltCamp(),player=at(f,715.5,209.5);
    let first=0,awake=0;
    for(let tick=100;tick<=400&&awake===0;tick++){run(f,tick,tick,player);
      if(first===0&&npc(f,enemy).wanderDirection==='suspicious')first=tick;
      if(f.db.enemy_alarm.rows.size>0)awake=tick;}
    expect(first).toBeGreaterThan(0);expect(awake-first).toBeGreaterThanOrEqual(10);expect(awake-first).toBeLessThanOrEqual(60);
    expect(f.camp(basalt).activated).toBe(true);
    // Once, however long it goes on seeing them.
    run(f,awake+1,awake+200,player);expect(f.counted).toEqual(['times_noticed']);expect(f.db.enemy_attack.rows.size+Number(npc(f,enemy).y!==205.5*f.unit)).toBeGreaterThan(0);
  });
  it('goes and looks where it heard steps behind it, and comes home when there is nobody',()=>{
    const {f,enemy}=basaltCamp(),home=npc(f,enemy).y;
    run(f,100,106,at(f,715.5,203,{moving:true}));
    expect(npc(f,enemy)).toMatchObject({wanderDirection:'suspicious'});
    // The walker has gone on, far out of the camp. It finishes its look all the same.
    run(f,107,130,at(f,715.5,150.5));expect(Number(npc(f,enemy).y)).toBeLessThan(Number(home));
    run(f,131,700,at(f,715.5,150.5));
    expect(npc(f,enemy).moving).toBe(false);expect(Math.abs(Number(npc(f,enemy).y)-Number(home))).toBeLessThan(.15*f.unit);expect(f.db.npc_doubt.rows.size).toBe(0);expect(f.camp(basalt).phase).toBe('active');
  });
  it.each([['a pebble that lands behind it',1,true],['a shout from the same place',0,false]] as const)('is drawn by somebody far outside the camp through %s: %#',(_what,lure,drawn)=>{
    const {f,enemy}=basaltCamp(),home=Number(npc(f,enemy).y),{radiusTiles}=sim.activeHearthEncounterDefinitions(sim.bootstrapContentRegistry()).find(({id})=>id===basalt)!;
    // Whoever throws stands where the camp sleeps, and nobody else is near.
    const player=at(f,715.5,205.5-radiusTiles-7,{low:true});run(f,100,140,player);expect(f.db.npc_doubt.rows.size).toBe(0);
    f.noises.push({maker:player.identity,spaceId:0,x:715.5*f.unit,y:202.5*f.unit,reach:6*f.unit,madeTick:0n,lure,fromX:player.x,fromY:player.y});
    run(f,141,145,player);f.noises.length=0;run(f,146,190,player);
    expect(f.db.npc_doubt.rows.size).toBe(drawn?1:0);expect(Number(npc(f,enemy).y)<home).toBe(drawn);
    // Nobody is sure of anybody through it, and it comes home again.
    run(f,191,800,player);expect([f.db.npc_doubt.rows.size,f.db.enemy_alarm.rows.size,f.camp(basalt).activated]).toEqual([0,0,false]);
    expect(Math.abs(Number(npc(f,enemy).y)-home)).toBeLessThan(.15*f.unit);
  });
  it.each([[14,true],[10,false]] as const)('hears a wild lock outside the patrol area only within its reach of %i tiles',(reach,heard)=>{
    const {f,enemy}=basaltCamp(),player=at(f,727.5,207.5,{low:true});
    run(f,100,140,player);
    expect(f.db.npc_doubt.rows.size).toBe(0);
    const x=726.5*f.unit,y=208.875*f.unit;
    f.noises.push({maker:player.identity,spaceId:0,x,y,reach:reach*f.unit,wildLock:true,madeTick:0n,lure:0,fromX:x,fromY:y});
    run(f,141,145,player);
    expect(f.db.npc_doubt.rows.size).toBe(heard?1:0);
    if(heard)expect(f.db.npc_doubt.npcId.find(enemy)).toMatchObject({x,y,seen:false});
    expect(f.db.enemy_alarm.rows.size).toBe(0);
  });
  it('hears a low walk only from very near',()=>{
    const {f}=basaltCamp();run(f,100,400,at(f,715.5,203.5,{moving:true,low:true}));
    expect(f.db.npc_doubt.rows.size+f.db.enemy_alarm.rows.size).toBe(0);
  });
  it('remembers the final visible step between looks, never the next step behind a rock (BUG-234)',()=>{
    const {f,enemy}=basaltCamp();f.wake(basalt);
    const last=at(f,715.5,208.5),hidden=at(f,718.5,208.5,{low:true});
    run(f,100,101,at(f,715.5,209.5));run(f,102,102,last);
    const rock={left:716*f.unit,top:204*f.unit,right:718*f.unit-1,bottom:211*f.unit};
    (f.collision.obstacles as sim.CollisionObstacle[]).push(rock);
    run(f,103,110,hidden);
    expect(f.db.enemy_alarm.npcId.find(enemy)).toMatchObject({x:last.x,y:last.y});
  });
  it('searches where it lost somebody, gives up after a minute and forgets',()=>{
    const {f,enemy}=basaltCamp();f.wake(basalt);const player=at(f,715.5,209.5);
    run(f,100,101,player);expect(f.camp(basalt).activated).toBe(true);
    // Deep in the leaves, two tiles away from where it last saw them.
    f.db.enemy_attack.npcId.delete(enemy);
    const hidden=at(f,709.5,199.5,{low:true});f.db.player_cover.insert({identity:hidden.identity,cover:95,stillSince:0n,plant:0,rustlesUntil:0n});
    const cover=()=>f.db.player_cover.identity.update({identity:hidden.identity,cover:95,stillSince:100n,plant:0,rustlesUntil:0n});
    for(let tick=102;tick<=700;tick++){cover();run(f,tick,tick,hidden);}
    expect(npc(f,enemy).wanderDirection).toBe('searching');expect(f.camp(basalt).activated).toBe(true);
    for(let tick=701;tick<=1700;tick++){cover();run(f,tick,tick,hidden);}
    expect(f.db.enemy_alarm.rows.size).toBe(0);expect(f.camp(basalt)).toMatchObject({activated:false,phase:'active'});
    expect(Math.hypot(Number(npc(f,enemy).x)-715.5*f.unit,Number(npc(f,enemy).y)-205.5*f.unit)).toBeLessThan(.15*f.unit);
  });
  it('fills a camp up again that somebody thinned out unseen and left',()=>{
    const f=fixture();f.spawn();f.hurt();f.tick(100n,[]);expect(f.camp().phase).toBe('active');
    f.tick(700n,[]);expect(f.camp().phase).toBe('active');expect(f.camp().healthCenti).toBe(7200);
  });
  it('wakes those who hear the call, and leaves the guardian of the brazier to its brazier',()=>{
    const f=fixture();f.spawn();const player=at(f,722.5,178.5);
    for(let tick=100;tick<=400&&f.db.enemy_alarm.rows.size===0;tick++)run(f,tick,tick,player);
    const camp=[...f.db.outdoor_enemy_profile.by_encounter.filter('cinder-terrace-kiln')].map(row=>String(row.npcId));
    expect([...f.db.enemy_alarm.rows.keys()].sort()).toEqual(camp.sort());
    expect(f.camp('cinder-caldera-warden')).toMatchObject({phase:'dormant',activated:false});
  });
});
describe('a camp that new content has changed (BUG-250)',()=>{
  const id='cinder-ash-shore',first=8_900_000_000_000n;
  type Camp=sim.ContentRegistry['encounters'] extends ReadonlyMap<string,infer Each>?Each:never;
  /** The content of today with this camp changed, or without it. */
  const content=(change:(camp:Camp)=>Camp|null)=>{const registry=sim.bootstrapContentRegistry(),encounters=new Map(registry.encounters);
    for(const [key,camp] of encounters)if(camp.runtimeId===id){const next=change(camp);if(next===null)encounters.delete(key);else encounters.set(key,next);}
    return {...registry,encounters} as sim.ContentRegistry;};
  const three=()=>content(camp=>({...camp,members:[...camp.members,{...camp.members[0]!,tileX:678,tileY:206}]}));
  const one=()=>content(camp=>({...camp,members:camp.members.slice(0,1)}));
  const people=(f:ReturnType<typeof fixture>)=>[...f.db.outdoor_enemy_profile.by_encounter.filter(id)].map(({npcId})=>f.db.world_npc.id.find(npcId));
  const run=(f:ReturnType<typeof fixture>,from:bigint,to:bigint,players:readonly (typeof f.player)[]=[])=>{for(let tick=from;tick<=to;tick++)f.tick(tick,players);};
  it('opens an island dock without waking or reading the camps of another land',()=>{
    const registry=content(camp=>({...camp,spaceId:1}));
    const dock=sim.runtimeHearthFerryNetwork(registry)!.destinations.find(row=>row.requiresOutdoorEncounters)!;
    const f=fixture(false,false,registry);
    expect(f.api.landIsOpen(f.ctx,dock.id)).toBe(false);
    const reads=vi.spyOn(f.db.outdoor_encounter.id,'find');
    const profiles=vi.spyOn(f.db.outdoor_enemy_profile.by_encounter,'filter');
    f.spawn();
    for(let tick=21n;tick<=60n;tick++)f.tick(tick);
    // The fixture map has only Cinderwake. Also stand up the road camps of the full island.
    for(const row of sim.activeHearthEncounterDefinitions(registry))if(row.spaceId===0&&!f.db.outdoor_encounter.rows.has(row.id))
      f.db.outdoor_encounter.insert({id:row.id});
    expect(profiles).not.toHaveBeenCalledWith(id);
    expect(f.api.landIsOpen(f.ctx,dock.id)).toBe(true);
    expect(reads).not.toHaveBeenCalledWith(id);
    expect(people(f)).toHaveLength(0);
  });
  it('leaves even an already populated land asleep after a content change',()=>{
    const f=fixture();f.spawn();
    const bodies=people(f).map(row=>row!.id);
    const encounters=vi.spyOn(f.db.outdoor_encounter.id,'find');
    const profiles=vi.spyOn(f.db.outdoor_enemy_profile.by_encounter,'filter');
    const npcs=vi.spyOn(f.db.world_npc.id,'find');
    f.publish(content(camp=>({...camp,spaceId:1})));
    const harbour=sim.HEARTH_ISLANDS.willowharbour.arrival;
    run(f,21n,220n,[{...f.player,x:harbour.tileX*f.unit,y:harbour.tileY*f.unit}]);
    expect(encounters).not.toHaveBeenCalledWith(id);
    expect(profiles).not.toHaveBeenCalledWith(id);
    for(const body of bodies)expect(npcs).not.toHaveBeenCalledWith(body);
  });
  it('lets somebody on a path walk past a quiet group but still answers a blow',()=>{
    const f=fixture(false,false,content(camp=>({...camp,roles:['off_road']})));
    f.spawn();run(f,21n,120n,[f.player]);
    expect(f.db.enemy_alarm.rows.size).toBe(0);
    f.hurt();run(f,121n,220n,[f.player]);
    expect(f.db.enemy_alarm.rows.size).toBeGreaterThan(0);
  });
  it('changes watches out of sight without paying a second generation or shortening a cooldown',()=>{
    for(const [role,open,closed] of [['night_watch',22,12],['day_watch',12,22]] as const){
      const f=fixture(false,false,content(camp=>({...camp,roles:[role]})));
      f.clock(closed);f.spawn();expect(people(f)).toHaveLength(0);
      f.clock(open);f.tick(40n,[]);expect(people(f)).toHaveLength(2);
      const seed=f.camp().worldSeed;
      f.clock(closed);f.tick(60n,[{...f.player,x:f.player.x+20*f.unit}]);expect(people(f)).toHaveLength(2);
      f.tick(80n,[]);expect(people(f)).toHaveLength(0);
      expect(f.camp().phase).toBe('resting');
      f.clock(open);f.tick(100n,[]);expect(people(f)).toHaveLength(2);
      expect(f.camp()).toMatchObject({generation:1n,worldSeed:seed});
      f.db.outdoor_encounter.id.update({...f.camp(),phase:'completed',respawnAfterTick:2000n});
      f.clock(closed);f.tick(800n,[]);f.clock(open);f.tick(1000n,[]);
      expect(f.camp()).toMatchObject({phase:'completed',generation:1n});
      f.tick(2000n,[]);expect(f.camp().generation).toBe(2n);
    }
  });
  it('gets its new number as soon as nobody is near, more or fewer',()=>{
    for(const [next,count] of [[three(),3],[one(),1]] as const){
      const f=fixture();f.spawn();const others=f.db.world_npc.rows.size-2;f.publish(next);run(f,21n,60n);
      expect(people(f)).toHaveLength(count);expect(f.db.world_npc.rows.size).toBe(others+count);
      expect(f.camp()).toMatchObject({phase:'active',conflict:'',generation:1n,healthCenti:3600*count,maximumHealthCenti:3600*count});
      f.wake();run(f,61n,100n,[f.player]);expect(f.camp()).toMatchObject({activated:true,conflict:''});expect(f.db.enemy_attack.rows.size).toBeGreaterThan(0);
    }
  });
  it('is not changed under the eyes of somebody, nor in the middle of a fight',()=>{
    const f=fixture();f.spawn();f.wake();f.tick(30n);f.hurt();f.db.outdoor_encounter_contribution.insert({id:'credit',encounterId:id,generation:1n});
    f.publish(three());run(f,31n,200n,[f.player]);expect(people(f)).toHaveLength(2);
    run(f,201n,240n);expect(people(f)).toHaveLength(3);
    // The same life of the camp: what was done before pays nothing, and the pay is still that of this life.
    expect(f.camp()).toMatchObject({phase:'active',conflict:'',generation:1n,healthCenti:10_800});
    expect(f.db.outdoor_encounter_contribution.rows.size).toBe(0);
  });
  it('of a camp with levels only those within its own distance count as near, as when it fills up again',()=>{
    const leveled=(next:sim.ContentRegistry)=>({...next,encounters:new Map([...next.encounters].map(([key,camp])=>[key,camp.runtimeId===id?{...camp,levels:[7,7]}:camp]))}) as sim.ContentRegistry;
    const start=(tiles:number)=>{const f=fixture(false,false,leveled(sim.bootstrapContentRegistry()));f.spawn();f.publish(leveled(three()));run(f,21n,60n,[{...f.player,x:(678.5-tiles)*f.unit}]);return people(f).length;};
    expect(start(100)).toBe(3);expect(start(30)).toBe(2);
  });
  it('mends a camp that already stood still for it, also after a restart',()=>{
    const f=fixture(false,false,three());f.spawn();
    f.db.world_npc.id.delete(first+2n);f.db.outdoor_enemy_profile.npcId.delete(first+2n);f.db.outdoor_encounter.id.update({...f.camp(),conflict:'summon_state_conflict'});
    // A module that has just started has looked at nothing yet.
    f.publish(three());run(f,21n,60n);
    expect(people(f)).toHaveLength(3);expect(f.camp()).toMatchObject({phase:'active',conflict:''});
  });
  it('waits as long as before when it was beaten, and keeps nobody of the old number',()=>{
    for(const [next,count] of [[three(),3],[one(),1]] as const)for(const conflict of ['','member_state_conflict']){
      const f=fixture();f.spawn();for(const body of people(f))f.db.world_npc.id.update({...body!,health:0});
      f.db.outdoor_encounter.id.update({...f.camp(),phase:'completed',healthCenti:0,respawnAfterTick:6000n,conflict});
      f.publish(next);run(f,21n,5999n);
      expect(f.camp()).toMatchObject({phase:'completed',generation:1n,respawnAfterTick:6000n,conflict:''});expect(people(f).every(body=>body!.health===0)).toBe(true);
      f.tick(6000n,[]);expect(f.camp()).toMatchObject({phase:'active',generation:2n});
      expect(people(f)).toHaveLength(count);expect(people(f).every(body=>Number(body!.health)>0)).toBe(true);
      run(f,6001n,6060n);expect(f.camp()).toMatchObject({conflict:'',generation:2n});
    }
  });
  it('takes its people with it when the content has it no more, and comes back in the life it had',()=>{
    const f=fixture(),before=()=>f.db.world_npc.rows.size;f.spawn();const all=before();f.wake();f.tick(30n);
    f.db.world_npc.insert({id:77n,kind:'horse',spaceId:sim.TOPSIDE_SPACE_ID,x:f.player.x,y:f.player.y});
    f.publish(content(()=>null));run(f,31n,100n,[f.player]);
    expect(people(f)).toHaveLength(2);
    run(f,101n,140n);expect(people(f)).toHaveLength(0);
    expect(f.db.world_npc.rows.size).toBe(all-2+1);expect(f.db.world_npc.id.find(77n)).not.toBeNull();
    expect(f.db.enemy_attack.rows.size).toBe(0);expect(f.db.enemy_alarm.rows.size).toBe(0);
    // Its row stays: with a new one the same life would be paid twice.
    f.db.outdoor_encounter.id.update({...f.camp(),generation:5n});
    f.publish(three());run(f,141n,200n);
    expect(people(f)).toHaveLength(3);expect(f.camp()).toMatchObject({phase:'active',generation:5n,conflict:''});
  });
  it('a beaten camp that left and came back still waits',()=>{
    const f=fixture();f.spawn();f.db.outdoor_encounter.id.update({...f.camp(),phase:'completed',healthCenti:0,respawnAfterTick:6000n});
    f.publish(content(()=>null));run(f,21n,60n);expect(people(f)).toHaveLength(0);
    f.publish(sim.bootstrapContentRegistry());run(f,61n,5999n);expect(people(f)).toHaveLength(0);expect(f.camp()).toMatchObject({phase:'completed',generation:1n});
    f.tick(6000n,[]);expect(people(f)).toHaveLength(2);expect(f.camp()).toMatchObject({phase:'active',generation:2n});
  });
  it('is looked at once after new content and then left alone',()=>{
    const f=fixture();f.spawn();run(f,21n,60n);const reads={count:0},iter=f.db.outdoor_encounter.iter;
    f.db.outdoor_encounter.iter=()=>{reads.count++;return iter();};
    run(f,61n,200n);expect(reads.count).toBe(0);f.publish(three());run(f,201n,400n);expect(reads.count).toBe(1);
  });
});
describe('an arena',()=>{
  const id='cinder-south-basalt',arena={resetTicks:160,healthPermillePerPlayer:700,damagePermillePerPlayer:80,mostPlayers:3};
  const withArena=()=>{const registry=sim.bootstrapContentRegistry(),encounters=new Map(registry.encounters);
    for(const [key,row] of encounters)if(row.runtimeId===id)encounters.set(key,{...row,arena});
    const f=fixture(false,false,{...registry,encounters} as sim.ContentRegistry);f.spawn();f.wake(id);
    const who=(letter:string,x=715.5)=>({...f.player,identity:Identity.fromString(letter.repeat(64)),x:x*f.unit,y:209.5*f.unit});
    const enemy=()=>{const profile=[...f.db.outdoor_enemy_profile.by_encounter.filter(id)][0]!;return {profile,npc:f.db.world_npc.id.find(profile.npcId)!};};
    return {f,who,enemy};};
  it('grows with each who comes in, keeps the share of Health, and never shrinks',()=>{
    const {f,who,enemy}=withArena(),before=enemy().profile;f.tick(100n,[who('a')]);
    expect(enemy().profile.maximumHealth).toBe(before.maximumHealth);
    f.db.world_npc.id.update({...enemy().npc,health:Number(enemy().npc.health)/2});f.db.outdoor_encounter.id.update({...f.camp(id),healthCenti:Number(enemy().npc.health)*100});
    f.tick(101n,[who('a'),who('b')]);
    const most=Math.round(Number(before.maximumHealth)*1.7),left=Math.ceil(Number(before.maximumHealth)/2*1.7);
    expect(enemy().profile).toMatchObject({maximumHealth:most,damageCenti:Math.round(Number(before.damageCenti)*1.08)});
    expect(enemy().npc.health).toBe(left);expect(f.camp(id)).toMatchObject({players:2,maximumHealthCenti:most*100,healthCenti:left*100});
    f.tick(102n,[who('a')]);expect(enemy().profile.maximumHealth).toBe(most);
    f.tick(103n,['a','b','c','d'].map(letter=>who(letter)));expect(f.camp(id).players).toBe(3);
  });
  it('grows no further than a row can hold',()=>{
    const {f,who,enemy}=withArena();f.db.outdoor_enemy_profile.npcId.update({...enemy().profile,maximumHealth:60_000});f.db.world_npc.id.update({...enemy().npc,health:60_000});
    f.db.outdoor_encounter.id.update({...f.camp(id),healthCenti:6_000_000,maximumHealthCenti:6_000_000});f.tick(100n,[who('a'),who('b')]);
    expect(enemy().profile.maximumHealth).toBe(65_535);expect(enemy().npc.health).toBe(65_535);expect(f.camp(id).healthCenti).toBe(6_553_500);
  });
  it('waits its own time, then begins anew at once, whoever stands at its edge',()=>{
    const {f,who,enemy}=withArena();f.tick(100n,[who('a'),who('b')]);f.hurt(id);
    const edge=who('a',735.5);f.tick(259n,[edge]);expect(f.camp(id).phase).toBe('active');
    for(let tick=260n;tick<330n;tick++)f.tick(tick,[edge]);
    const {profile,npc}=enemy();
    expect(f.camp(id)).toMatchObject({phase:'active',players:1,generation:1n});expect(npc.health).toBe(profile.maximumHealth);
    expect(f.camp(id).healthCenti).toBe(Number(profile.maximumHealth)*100);
  });
});
describe('levels of a camp',()=>{
  const id='cinder-south-basalt';
  /** The camp in a zone of these levels, and a player of a level who wears nothing. */
  const zoned=(levels:readonly [number,number]|undefined,own:number)=>{
    enemyLevel.forgetLevels();const registry=sim.bootstrapContentRegistry();
    const zone={id:'zone:test',kind:'zone',schemaVersion:1,name:'Test',space:'space:island',levels,biome:'moor',areas:[[[0,0],[831,0],[831,831],[0,831]]]};
    const f=fixture(false,false,levels===undefined?registry:{...registry,zones:new Map([['zone:test',zone]])} as never);
    f.db.player_skill_track.insert({identity:f.player.identity,track:'combat',experience:sim.skillExperienceForLevel(own,sim.runtimeProgression(registry))});
    f.spawn();
    const enemy=()=>{const profile=[...f.db.outdoor_enemy_profile.by_encounter.filter(id)][0]!;return {profile,npc:f.db.world_npc.id.find(profile.npcId)!};};
    const at=(x:number,y:number,more:Row={})=>({...f.player,x:x*f.unit,y:y*f.unit,...more});
    const run=(from:number,to:number,where:Row)=>{f.db.player_position.identity.update(where as never);for(let tick=from;tick<=to;tick++)f.tick(BigInt(tick),[f.db.player_position.identity.find(f.player.identity) as never]);};
    /** The first tick on which it knows of somebody who stands there. */
    const noticed=(from:number,to:number,where:Row)=>{for(let tick=from;tick<=to;tick++){run(tick,tick,where);if(f.db.enemy_alarm.rows.size>0)return tick;}return null;};
    return {f,enemy,at,run,noticed};};
  it('come from the zone and make its Health, and there are none without a zone',()=>{
    const plain=zoned(undefined,8),high=zoned([40,40],8),row=plain.enemy().profile;
    expect(row.level).toBe(0);expect(high.enemy().profile.level).toBe(40);
    expect(high.enemy().profile.maximumHealth).toBe(Math.round(Number(row.maximumHealth)*1.04**39));expect(high.enemy().npc.health).toBe(high.enemy().profile.maximumHealth);
    expect(high.f.camp(id).healthCenti).toBe(Number(high.enemy().npc.health)*100);
  });
  it('one far above notices from further away, one far below lets somebody walk past its nose',()=>{
    const sees=(levels:readonly [number,number]|undefined,own:number,y:number)=>{const w=zoned(levels,own);return w.noticed(100,300,w.at(715.5,y))!==null;};
    const sight=sim.runtimeHearthEnemyDefinition(sim.bootstrapContentRegistry(),zoned(undefined,8).enemy().profile.enemyKind as string)!.senses.sightTiles,edge=205.5+sight+.6;
    expect([sees(undefined,8,edge),sees([8,8],8,edge),sees([40,40],8,edge)]).toEqual([false,false,true]);
    expect([sees([8,8],8,208.5),sees([8,8],40,208.5)]).toEqual([true,false]);
  });
  it('somebody far below may still sneak past behind its back',()=>{
    const w=zoned([40,40],8);w.run(100,500,w.at(715.5,202.5,{low:true,moving:true}));
    expect(w.f.db.enemy_alarm.rows.size).toBe(0);
  });
  it('does not notice somebody who has just woken after a knockout, for a while',()=>{
    const w=zoned([40,40],8);combatStatus.wakeUnseen(w.f.ctx as never,sim.bootstrapContentRegistry(),{identity:w.f.player.identity,spaceId:sim.TOPSIDE_SPACE_ID},100n);
    expect(w.noticed(100,700,w.at(715.5,208.5))).toBeGreaterThanOrEqual(500);
    const seen=zoned([40,40],8);expect(seen.noticed(100,700,seen.at(715.5,208.5))).toBeLessThan(200);
  });
  it('a beaten camp of a zone comes back when nobody sees it, one without levels only when nobody is far around',()=>{
    const back=(levels:readonly [number,number]|undefined,away:number)=>{const w=zoned(levels,8),old=w.f.camp(id);
      w.f.db.outdoor_encounter.id.update({...old,phase:'completed',healthCenti:0,respawnAfterTick:200n,lastNearbyTick:100n});
      w.run(780,800,w.at(715.5+away,205.5));return w.f.camp(id).generation;};
    expect([back([8,8],60),back([8,8],50),back(undefined,60)]).toEqual([2n,1n,1n]);
  });
  it('one far below fights back when it is struck',()=>{
    const w=zoned([8,8],40);w.f.wake(id);w.run(100,300,w.at(715.5,209.5));
    expect(w.f.db.enemy_alarm.rows.size).toBe(1);expect(w.f.camp(id).activated).toBe(true);
  });
});
describe('elites of a camp',()=>{
  const id='cinder-south-basalt',base=sim.bootstrapContentRegistry(),encounter=[...base.encounters.values()].find(row=>row.runtimeId===id)!;
  const world=(elite?:string)=>{
    enemyLevel.forgetLevels();
    const f=fixture(true,false,elite===undefined?base:{...base,encounters:new Map<string,unknown>([...base.encounters,[encounter.id,{...encounter,members:encounter.members.map((member,slot)=>slot===0?{...member,elite}:member)}]])} as never);f.spawn();
    const profiles=[...f.db.outdoor_enemy_profile.by_encounter.filter(id)];return {f,profile:profiles[0]!,npc:f.db.world_npc.id.find(profiles[0]!.npcId)!,members:profiles.length};};
  it('one named by its camp has more Health, hits harder, wears its word and pays more',()=>{
    const plain=world(),{f,profile,npc,members}=world('combat_ability:elite_stomp');
    expect(plain.profile.elite).toBe('');expect(profile.elite).toBe('elite_stomp');
    expect(npc.health).toBe(Math.round(Number(plain.npc.health)*2.5));expect(profile.damageCenti).toBe(Math.round(Number(plain.profile.damageCenti)*1.3));
    expect(npc.displayName).toBe(`Heavy ${String(plain.npc.displayName)}`);
    expect(Number(f.camp(id).healthCenti)-Number(plain.f.camp(id).healthCenti)).toBe((Number(npc.health)-Number(plain.npc.health))*100);
    const paid=(camp:Row)=>(JSON.parse(String(camp.rewardJson)) as sim.EncounterRewardProfile);
    expect(paid(f.camp(id)).combatExperience).toBe(Math.round(paid(plain.f.camp(id)).combatExperience*(1+2/members)));
    expect(paid(f.camp(id)).drops).toHaveLength(paid(plain.f.camp(id)).drops.length*2);
  });
  it('plays its ability, and between two of them the blows of its kind',()=>{
    const {f,profile,npc}=world('combat_ability:elite_stomp'),patterns=new Set<string>();f.wake(id);
    for(let tick=100;tick<500;tick++){
      const now=f.db.world_npc.id.find(npc.id)!;f.tick(BigInt(tick),[{...f.player,x:Number(now.homeX)+f.unit,y:Number(now.homeY)}]);
      const attack=f.db.enemy_attack.npcId.find(profile.npcId);if(attack!==null){patterns.add(String(attack.ability||attack.pattern));if(!attack.ability&&tick%30===0)f.db.enemy_attack.npcId.delete(profile.npcId);}
    }
    expect([...patterns]).toContain('elite_stomp');expect(patterns.size).toBeGreaterThan(1);
  });
  it('goes on with the blows of its kind when a release takes its ability away in the middle of it',()=>{
    for(const at of ['in the cast','while it rests'] as const){
      // As it stood in the world of 0.111: marked, shielded and with the ability among those that rest.
      const shell={...base.combatAbilities.get('combat_ability:elite_stone_shield' as never)!,id:'combat_ability:elite_shell',use:undefined},abilities=new Map<string,unknown>([...base.combatAbilities,[shell.id,shell]]);
      enemyLevel.forgetLevels();const members=encounter.members.map((member,slot)=>slot===0?{...member,elite:shell.id}:member);
      const f=fixture(true,false,{...base,combatAbilities:abilities,encounters:new Map<string,unknown>([...base.encounters,[encounter.id,{...encounter,members}]])} as never);f.spawn();f.wake(id);
      const {npcId}=[...f.db.outdoor_enemy_profile.by_encounter.filter(id)][0]!,patterns=new Set<string>();let gone=false;
      for(let tick=100;tick<700;tick++){
        const now=f.db.world_npc.id.find(npcId)!;f.tick(BigInt(tick),[{...f.player,x:Number(now.homeX)+f.unit,y:Number(now.homeY)}]);
        const attack=f.db.enemy_attack.npcId.find(npcId),fight=f.db.enemy_fight.npcId.find(npcId) as {resting:string[]}|null;
        if(gone&&attack!==null){patterns.add(String(attack.ability||attack.pattern));if(!attack.ability&&tick%30===0)f.db.enemy_attack.npcId.delete(npcId);}
        if(!gone&&(at==='in the cast'?attack?.ability==='elite_shell':fight?.resting.includes('elite_shell')===true&&attack?.ability!=='elite_shell')){abilities.delete(shell.id);gone=true;f.tick(BigInt(tick+1),[f.player]);expect(f.db.enemy_attack.npcId.find(npcId)?.ability??'').not.toBe('elite_shell');tick++;}
      }
      expect(gone,at).toBe(true);expect(patterns.size,at).toBeGreaterThan(0);expect([...patterns],at).not.toContain('elite_shell');
      // It keeps its strength, and can be struck and fall like before.
      expect(f.db.outdoor_enemy_profile.npcId.find(npcId)).toMatchObject({elite:'elite_shell'});expect(enemyAbilities.fightTakes(f.ctx as never,npcId as bigint,7,10_000n,false)).toBe(7);
    }
  });
  it('a new life of a camp draws anew, and pays what the content says today',()=>{
    const {f}=world('combat_ability:elite_stomp'),old=f.camp(id);
    f.db.outdoor_encounter.id.update({...old,phase:'completed',healthCenti:0,respawnAfterTick:0n,rewardJson:JSON.stringify({revision:'long-ago',combatExperience:1,drops:[]})});
    f.tick(6000n,[]);expect(f.camp(id).generation).toBe(2n);expect(f.camp(id).rewardJson).toBe(old.rewardJson);
  });
});
describe('a group in a camp',()=>{
  const id='cinder-ash-shore',base=sim.bootstrapContentRegistry(),kind='enemy:ember_slime';
  const world=(group:object)=>{const enemies=new Map<string,unknown>([...base.enemies,[kind,{...base.enemies.get(kind as never)!,group}]]);
    const f=fixture(false,false,{...base,enemies} as never);f.spawn();const ids=[...f.db.outdoor_enemy_profile.by_encounter.filter(id)].map(row=>row.npcId as bigint);
    return {f,ids,npc:(at:number)=>f.db.world_npc.id.find(ids[at])!};};
  const far=(a:Row,b:Row)=>Math.hypot(Number(a.x)-Number(b.x),Number(a.y)-Number(b.y))/sim.TILE_SIZE_FIXED;
  it('runs to its friend once when it is hurt, and then fights on',()=>{
    const {f,ids,npc}=world({fleeBelowPermille:500});f.wake(id);
    f.db.world_npc.id.update({...npc(0),health:Math.floor(Number(npc(0).health)*.4)});
    const player={...f.player,x:Number(npc(0).x)-3*f.unit,y:Number(npc(0).y)},before=far(npc(0),npc(1));
    for(let tick=100n;tick<140n;tick++)f.tick(tick,[player]);
    expect(npc(0).wanderDirection).toBe('retreat');expect(f.db.enemy_attack.npcId.find(ids[0])).toBeNull();expect(far(npc(0),npc(1))).toBeLessThan(before-.5);
    for(let tick=140n;tick<240n;tick++)f.tick(tick,[player]);
    expect(npc(0).wanderDirection).not.toBe('retreat');expect(f.db.enemy_fight.npcId.find(ids[0])).toMatchObject({fleeUntil:160n});
  });
  it('a guard stays at its place, whoever stands beyond it',()=>{
    const {f,npc}=world({role:'guard',keepTiles:.5});f.wake(id);const player={...f.player,x:Number(npc(0).homeX)-5*f.unit,y:Number(npc(0).homeY)};
    for(let tick=100n;tick<200n;tick++)f.tick(tick,[player]);
    expect(far(npc(0),{x:npc(0).homeX,y:npc(0).homeY})).toBeLessThan(.6);
    const free=world({});free.f.wake(id);for(let tick=100n;tick<200n;tick++)free.f.tick(tick,[player]);
    expect(far(free.npc(0),{x:npc(0).homeX,y:npc(0).homeY})).toBeGreaterThan(1);
  });
  it('sleeps while nobody is near: a camp is read once a second, and wakes at once',()=>{
    const {f}=world({}),reads={count:0},filter=f.db.outdoor_enemy_profile.by_encounter.filter;
    f.db.outdoor_enemy_profile.by_encounter.filter=(key:string)=>{reads.count++;return filter(key);};
    f.tick(100n,[]);reads.count=0;for(let tick=101n;tick<=300n;tick++)f.tick(tick,[]);
    // Four camps and the sleeping guardian, ten seconds.
    expect(reads.count).toBeLessThanOrEqual(5*10);
    f.wake(id);const near={...f.player,x:678*f.unit,y:206.5*f.unit};f.tick(301n,[near]);expect(f.camp(id).activated).toBe(true);
  });
});
