vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { chance, chanceNumber } from './chance.js';
import * as decks from './decks.js';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import * as sim from '@orchard/sim';
import { crewShip } from '@orchard/sim/sea-passage';
import { visibleGear } from './resident-projection.js';
import * as blowState from './blow-state.js';
import {CURRENT_PROTOCOL,PLAYER_CELL_HELPER_NAMES,currentContainerLayout,legacySlotCellTable,playerCellDependencies} from './player-cells.fixture.js';
import {toolSpendResult,sprintIntentSuppressesVigourRegen,nextActionStartedTick,itemDropPosition,settleMovementRun,queueMovementAcknowledgement} from './world-rules.js';

const source = ts.createSourceFile('index.ts', readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
/** Execute production functions/reducer callbacks, with only persistence and
 * unrelated world services replaced. No duplicate combat or settlement algorithm. */
function authority(names: readonly string[], dependencies: Record<string, unknown>) {
  const definitions = names.map(name => {
    const fn = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
    if (fn) return fn.getText(source);
    for (const statement of source.statements) {
      if (!ts.isVariableStatement(statement)) continue;
      const declaration=statement.declarationList.declarations.find(node=>node.name.getText(source)===name);
      if (!declaration?.initializer || !ts.isCallExpression(declaration.initializer)) continue;
      // The callback may stand in a `whileTrying(…)` of its own.
      const callback=declaration.initializer.arguments.flatMap(node=>ts.isCallExpression(node)?[...node.arguments]:[node]).find(ts.isArrowFunction);
      if (callback) return `const ${name} = ${callback.getText(source)};`;
    }
    throw new Error(`Missing authority ${name}`);
  }).join('\n');
  const javascript=ts.transpileModule(`${definitions}\nreturn {${names.join(',')}};`,{
    compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None},
  }).outputText;
  return new Function(...Object.keys(dependencies),javascript)(...Object.values(dependencies));
}
// Database-shaped fixtures deliberately retain exact stored metadata.
function table<T extends object = Record<string,unknown>>(initial: T | null = null) {
  let row = initial;
  const index={find:()=>row,update:(next:T)=>{row=next;return row;},delete:()=>{row=null;}};
  return {identity:index,id:index,npcId:index,connectionId:index,insert:index.update};
}
type FixtureIdentity={toHexString:()=>string;isEqual:(other:unknown)=>boolean};
/** Legacy-slot keyed rows, served as container cells by `legacySlotCellTable`. */
type FixtureInventory={slot:number;itemKind:string;quantity:number;id:string;identity:FixtureIdentity;durability:number;lit:boolean};
type FixtureAttack=sim.EnemyAttackCommitment & {npcId:bigint;targetIdentity:FixtureIdentity;lastProcessedTick:bigint;
  elevation:number;damageCenti:number;hitIdentities:FixtureIdentity[];spaceId:number;chunkX:number;chunkY:number};
function fixture(ranks:Record<string,number>={}) {
  const sender:FixtureIdentity={toHexString:()=> 'gear-player',isEqual:(other:unknown)=>other===sender};
  const clock={authorityTick:100n};
  const input=table({direction:'idle',sprinting:false,settleDirection:'idle',updatedAtMicros:0n,sequence:0n,runStartClientTick:0n,
    settleSteps:0,settledSequence:0n,pendingSequence:0n,creditStartedAtMicros:0n,creditedSteps:0n,appliedSteps:0n});
  const inventory=new Map<number,FixtureInventory>([
    [0,{id:'gear-player:0',identity:sender,slot:0,itemKind:'axe',quantity:1,durability:100,lit:true}],
    [33,{id:'gear-player:33',identity:sender,slot:33,itemKind:'hearth_rare_bow',quantity:1,durability:100,lit:true}],
    [35,{id:'gear-player:35',identity:sender,slot:35,itemKind:'hearth_rare_shield',quantity:1,durability:0,lit:true}],
    [1,{id:'gear-player:1',identity:sender,slot:1,itemKind:'arrow',quantity:30,durability:0,lit:true}],
  ]);
  const survival=table({selectedSlot:33,debugBackpackSlots:0});
  const bow=table();
  const stats=table({...sim.BASE_ATTRIBUTES,...sim.createFullVitalState(sim.resolveStats(sim.BASE_ATTRIBUTES),100n),lastSwingTick:0n});
  const position=table({identity:sender,x:sim.TILE_SIZE_FIXED*3,y:sim.TILE_SIZE_FIXED*3,facing:'down',spaceId:0,equippedKind:'hearth_rare_shield',equippedLit:true,actionKind:'none',actionStartedTick:0n});
  const protocol=table({identity:sender,version:CURRENT_PROTOCOL});
  const state={special:new WeakSet<object>(),strokes:[] as Record<string,unknown>[],run:false,mounted:false,boat:false,rooted:false,stale:false,ward:0,projectiles:[] as Record<string,unknown>[],charges:[] as Record<string,unknown>[],drops:[] as Record<string,unknown>[]};
  const defenseInputs=new Map<string,{connectionId:{toHexString:()=>string};sequence:bigint}>();
  const defenseInputIndex={find:(id:{toHexString:()=>string})=>defenseInputs.get(id.toHexString())??null,
    update:(row:{connectionId:{toHexString:()=>string};sequence:bigint})=>{defenseInputs.set(row.connectionId.toHexString(),row);return row;}};
  const charges=table();
  const ctx={sender,connectionId:{toHexString:()=> 'connection'},senderAuth:{jwt:{}},timestamp:{microsSinceUnixEpoch:0n},db:{
    membership:table({}),player_seat:table(),player_defense_input:{connectionId:defenseInputIndex,insert:defenseInputIndex.update},player_combat_state:table(),player_blow:table(),player_jump_state:table(),inventory_protocol:protocol,player_survival:survival,player_position:position,
    player_appearance:table({identity:sender,visibleGear:''}),
    player_stats:stats,player_input:input,bow_charge:bow,world_clock:table(clock),world_seed:table({seed:123}),chance_key: { id: { find: () => null } },
    inventory_overflow_retry: { identity: { find: () => null } },
    player_container_cell:legacySlotCellTable(inventory,sender),inventory_migration:currentContainerLayout(sender),
    world_projectile:{insert:(row:Record<string,unknown>)=>{const next={...row,id:BigInt(state.projectiles.length+1)};state.projectiles.push(next);return next;}},
    projectile_charge:{...charges,insert:(row:Record<string,unknown>)=>{state.charges.push(row);return charges.insert(row);}},enemy_attack:table<FixtureAttack>(),
    rogue_run_member:{by_run:{filter:()=>[{identity:sender}]}},
  }};
  // The loadout reads the player's carried cells, container addressed, as the world's activePlayerModifiers does.
  const modifiers=()=>sim.compileEquipmentLoadout({registry:sim.bootstrapContentRegistry(),inventory:[...ctx.db.player_container_cell.by_identity.filter(sender)],
    selectedSlot:survival.identity.find()!.selectedSlot,trainedRanks:ranks,bowDrawn:bow.identity.find()!==null}).modifiers;
  const containers=()=>({equipment:{slots:Array.from({length:10},(_,index)=>inventory.get(30+index)??null)},
    hotbar:{slots:Array.from({length:10},(_,index)=>inventory.get(index)??null)}});
  const names=['activitySuppressesVigourRegen','advancePlayerStats','previewPlayerStats','resolvedStatsForRow','vitalStateFromRow',
    'clearBowCharge','updateEquippedForIdentity','writeInventorySlot','playerCanAffordSprintStep','spendToolVigour','validateToolVigourSpend',
    'authorityBowChargeMs','applyBowBeginLifecycle','applyBowCancelLifecycle','applyBowFireLifecycle','selectHotbar','dropSelected',
    'projectilePlayerTarget','combatElevationAt','metAt','asBoatsGo','attackCommitmentFromRow','stepCommittedRogueAttack',
    'setInput','setMovement','acceptMovementIntent','brokenGuardTicks','requireOffDeck','requireCombatActionReady','climbsNow','combatRecovery','hasActiveShield','combatDefense','stepPlayerDefense','resolveDefendedPlayerHit','resolveUnwardedPlayerHit','shieldInHand','parries','pushingShield','applyWeaponBlow','leapLanding','startLeap',
    'requireInventoryProtocol','requirePersistentInventoryAvailable','loadOpenMenuInventory','inventoryCursorClick','inventoryCursorQuickCraft',
    'inventoryCursorPickupAll','inventoryCursorSwapHotbar','sortMenuContainer','closeCrafting',
    'inventoryContainerCapacity','accessibleInventoryContainerCapacity','equippedInventoryCapacity','deepPocketsRank','carriedInventoryFor',
    'carriedAmmunitionRows','cellsInReach','goodsInPouches','takeFromPouches','spendAmmunition','expeditionPreparationFor',...PLAYER_CELL_HELPER_NAMES];
  const api=authority(names,{
    ...sim,drillStrike:()=>undefined,chance,chanceNumber,...decks,crewShip,...playerCellDependencies,...blowState,SPECIAL_SHOTS:state.special,STRIKER_REACH:3*sim.TILE_SIZE_FIXED,LEAP_TICKS:4,isEnemy:()=>true,resistOf:()=>({}),haltEnemy:()=>{},visibleGear,dyesOf:()=>():undefined=>undefined,settleMovementRun,steersBlind:()=>false,queueMovementAcknowledgement,toolSpendResult,sprintIntentSuppressesVigourRegen,nextActionStartedTick,itemDropPosition,SenderError:Error,requireAuthorizedSender:()=>{},ensurePlayerStats:()=>stats.identity.find(),
    activePlayerModifiers:modifiers,contentRegistry:sim.bootstrapContentRegistry,
    activeCharacterCombatBalance:()=>sim.runtimeCharacterCombatBalance(sim.bootstrapContentRegistry()),playerSkillRanks:()=>ranks,
    collisionForSpace:()=>({width:32,height:32,blocked:new Uint8Array(1024),elevations:Array(1024).fill(0),obstacles:[]}),
    applyToolSwingLifecycle:(_ctx:unknown,_mutate:boolean,stroke:Record<string,unknown>)=>{state.strokes.push(stroke);},accountOf:(who:unknown)=>who,
    inputIsStale:()=>state.stale,mountedNpcFor:()=>state.boat?{kind:'boat'}:state.mounted?{}:null,cancelFishingCastFor:()=>{},noteFight:()=>{},
    loadPlayerInventory:()=>({containers:containers()}),storedLit:(_kind:string,lit:boolean)=>lit,
    handsOccupiedFor:()=>false,requireUsableTool:()=>{},spendPlayerHunger:()=>{},recordPlayerStatistic:()=>{},
    rogueRunForIdentity:()=>state.run?{id:1n,phase:'combat',spaceId:0}:null,
    updateWorldNpc:()=>{},finishRogueRun:()=>{state.run=false;},activeItemContainerContent:()=>({maxStackFor:(kind:string)=>sim.runtimeMaxStack(sim.bootstrapContentRegistry(),kind),
      hasTag:(kind:string,tag:string)=>sim.runtimeItemHasTag(sim.bootstrapContentRegistry(),kind,tag)}),
    playerInventoryCursor:()=>null,parseDirection:(value:string)=>value,isUniqueQuestItemKind:()=>false,
    dropWorldItemStack:(_ctx:unknown,drop:Record<string,unknown>)=>state.drops.push(drop),
    /* Nobody of these runs is away, and who falls ends it: the newer Delve has its own tests. */delveAway:()=>false,delveFall:()=>false,delveServices:{},
    isRooted:()=>state.rooted,/* Domes and mirrors have their own test: spell-charms.test.ts. */shotStopped:()=>false,throughWard:(_db:unknown,_identity:unknown,damage:number)=>Math.max(0,damage-state.ward),
    chunkAt:()=>0,wearInventoryTool:()=>{},DEFAULT_BACKPACK_CAPACITY:sim.BASE_BACKPACK_CAPACITY,heldInScene:()=>false,protectedInScene:()=>false,sceneTick:()=>0n,questServices:{},
    syncCarriedGrimoireState:()=>{},grimoireServices:{},
  });
  return {ctx,api,state,inventory,stats,bow,position,survival,input,clock,protocol,modifiers};
}

describe('equipment authority transitions',()=>{
  it('projects the equipped helmet and shield and clears the helmet on removal without exposing weapons',()=>{
    const f=fixture();
    f.inventory.set(31,{...f.inventory.get(33)!,id:'gear-player:31',slot:31,itemKind:'hearth_common_head'});
    f.api.updateEquippedForIdentity(f.ctx,f.ctx.sender);
    expect(f.ctx.db.player_appearance.identity.find()?.visibleGear).toBe('hearth_common_head,hearth_rare_shield');
    f.inventory.delete(31);
    f.api.updateEquippedForIdentity(f.ctx,f.ctx.sender);
    expect(f.ctx.db.player_appearance.identity.find()?.visibleGear).toBe('hearth_rare_shield');
  });
  it('clamps off-hand reserves when drawing and does not refill them on cancellation',()=>{
    const f=fixture();
    const maximum=sim.resolveStats(sim.BASE_ATTRIBUTES,f.modifiers()).maxVigourCenti;
    f.stats.identity.update({...f.stats.identity.find()!,vigourCenti:maximum});
    f.api.applyBowBeginLifecycle(f.ctx);
    const during=f.stats.identity.find()!.vigourCenti;
    expect(during).toBeLessThan(maximum);
    expect(f.position.identity.find()!.equippedKind).toBe('hearth_rare_bow');
    f.clock.authorityTick+=20n;
    f.api.applyBowCancelLifecycle(f.ctx,500);
    expect(f.bow.identity.find()).toBeNull();
    expect(f.stats.identity.find()!.vigourCenti).toBeLessThan(during);
    expect(f.position.identity.find()!.equippedKind).toBe('hearth_rare_shield');
  });
  it.each(['bow','sprint'] as const)('repeated same-slot selection cannot regenerate Vigour during %s',activity=>{
    const f=fixture();
    f.stats.identity.update({...f.stats.identity.find()!,vigourCenti:2000});
    if(activity==='bow')f.api.applyBowBeginLifecycle(f.ctx);
    else f.input.identity.update({...f.input.identity.find()!,direction:'right',sprinting:true});
    const initial=f.stats.identity.find()!.vigourCenti;
    for(let tick=101n;tick<120n;tick++){
      f.clock.authorityTick=tick;f.api.selectHotbar(f.ctx,{slot:33});
      expect(f.stats.identity.find()!.vigourCenti).toBe(initial);
    }
  });
  it('switching or disconnect cleanup clears a draw and restores the equipped light immediately',()=>{
    for(const mode of ['switch','disconnect']){
      const f=fixture();f.inventory.set(35,{...f.inventory.get(35)!,itemKind:'torch',lit:true});
      f.api.applyBowBeginLifecycle(f.ctx);f.clock.authorityTick+=20n;
      const before=f.stats.identity.find()!.vigourCenti;
      if(mode==='switch')f.api.selectHotbar(f.ctx,{slot:0});
      else {f.api.clearBowCharge(f.ctx,f.ctx.sender);f.api.updateEquippedForIdentity(f.ctx,f.ctx.sender);}
      expect(f.bow.identity.find()).toBeNull();
      expect(f.stats.identity.find()!.vigourCenti).toBeLessThan(before);
      expect(f.stats.identity.find()!.lastSwingTick).toBe(f.clock.authorityTick);
      expect(f.position.identity.find()).toMatchObject({equippedKind:'torch',equippedLit:true});
    }
  });
  it('cancel cost is authoritative, paid once, and still permits an exhausted player to cancel',()=>{
    const f=fixture(); f.api.applyBowBeginLifecycle(f.ctx); f.clock.authorityTick+=20n;
    const before=f.stats.identity.find()!.vigourCenti;
    const balance=sim.runtimeVigourDefinition(sim.bootstrapContentRegistry(),'hearth_rare_bow')!;
    f.api.applyBowCancelLifecycle(f.ctx,0);
    expect(f.stats.identity.find()!.vigourCenti).toBe(before-sim.bowChargeVigourCostCenti(1000,balance.costCenti));
    const settled=f.stats.identity.find(); f.api.clearBowCharge(f.ctx,f.ctx.sender);
    expect(f.stats.identity.find()).toEqual(settled);
    f.clock.authorityTick+=100n; f.api.applyBowBeginLifecycle(f.ctx);
    f.stats.identity.update({...f.stats.identity.find()!,vigourCenti:1});
    expect(()=>f.api.applyBowCancelLifecycle(f.ctx,0)).not.toThrow();
    expect(f.stats.identity.find()!.vigourCenti).toBe(0);
    expect(f.bow.identity.find()).toBeNull();
  });
  it('looses a weaker shot when the Vigour ran out while the bow was drawn, and the bow is free again (BUG-294)',()=>{
    const f=fixture();f.api.applyBowBeginLifecycle(f.ctx);f.clock.authorityTick+=40n;
    const full=sim.runtimeVigourDefinition(sim.bootstrapContentRegistry(),'hearth_rare_bow')!.costCenti,left=Math.floor(full/3);
    f.stats.identity.update({...f.stats.identity.find()!,vigourCenti:left});
    f.api.applyBowFireLifecycle(f.ctx,64,0,sim.BOW_MAX_CHARGE_MS);
    expect(f.state.projectiles).toHaveLength(1);
    expect(f.state.charges[0]!.chargeMs).toBeGreaterThan(200);
    expect(f.state.charges[0]!.chargeMs).toBeLessThan(400);
    expect(f.stats.identity.find()!.vigourCenti).toBeGreaterThanOrEqual(0);
    expect(f.stats.identity.find()!.vigourCenti).toBeLessThan(left);
    expect(f.bow.identity.find()).toBeNull();
  });
  it('draws anew when an earlier draw was left behind, from the start and with its own time (BUG-294)',()=>{
    const f=fixture();f.api.applyBowBeginLifecycle(f.ctx);
    f.clock.authorityTick+=200n;
    f.api.applyBowBeginLifecycle(f.ctx);
    expect(f.bow.identity.find()).toMatchObject({startedTick:f.clock.authorityTick,itemKind:'hearth_rare_bow'});
    f.api.applyBowFireLifecycle(f.ctx,64,0,0);
    expect(f.state.projectiles).toHaveLength(1);
    expect(f.bow.identity.find()).toBeNull();
  });
  it('dropping a drawn Main Hand preserves exact custody and restores the off-hand',()=>{
    const f=fixture();f.api.applyBowBeginLifecycle(f.ctx);f.clock.authorityTick+=20n;
    f.api.dropSelected(f.ctx);
    expect(f.bow.identity.find()).toBeNull();
    expect(f.inventory.get(33)).toMatchObject({itemKind:'empty',quantity:0});
    expect(f.state.drops).toHaveLength(1);
    expect(f.state.drops[0]).toMatchObject({itemKind:'hearth_rare_bow',quantity:1,durability:100,lit:true});
    expect(f.position.identity.find()).toMatchObject({equippedKind:'hearth_rare_shield',actionKind:'drop'});
  });
  it('freezes the launch-time damage and restores off-hand presentation on release',()=>{
    const f=fixture();
    f.api.applyBowBeginLifecycle(f.ctx);f.clock.authorityTick+=20n;
    const modifiers=f.modifiers();
    const attributes=sim.resolveStats(sim.BASE_ATTRIBUTES,modifiers).attributes;
    const expected=sim.resolveCombatDamage({attackKind:'ranged',weaponBaseCenti:1750,scalingAttribute:attributes.dex,
      armorCenti:0,armorPctBasisPoints:0,attackerModifiers:modifiers,
      seedParts:[123,'gear-player',f.clock.authorityTick,1n,'hearth_rare_bow']});
    f.api.applyBowFireLifecycle(f.ctx,64,0,500);
    expect(f.ctx.db.projectile_charge.id.find()).toMatchObject({
      damageCenti:sim.bowChargeScaledDamageCenti(expected.damageCenti,500),critical:expected.critical,
    });
    expect(f.position.identity.find()!.equippedKind).toBe('hearth_rare_shield');
    expect(f.bow.identity.find()).toBeNull();
    expect(f.inventory.get(1)!.quantity).toBe(29);
  });
  it.each([
    ['inventoryCursorClick',{container:'equipment',index:9,button:'left'}],
    ['inventoryCursorQuickCraft',{targetContainers:['equipment'],targetIndexes:[9],mode:'one_each'}],
    ['inventoryCursorPickupAll',{containerOrder:['equipment','backpack']}],
    ['inventoryCursorSwapHotbar',{container:'equipment',index:9,hotbarIndex:0}],
    ['sortMenuContainer',{container:'backpack'}],['closeCrafting',{}],
  ])('rejects %s before any inventory access for a Delve run or obsolete client', (name,request)=>{
    const f=fixture();const before=[...f.inventory.values()];f.state.run=true;
    expect(()=>f.api[name as string](f.ctx,request)).toThrow('descent_inventory_locked');
    f.state.run=false;f.protocol.connectionId.delete();
    expect(()=>f.api[name as string](f.ctx,request)).toThrow('inventory_client_update_required');
    expect([...f.inventory.values()]).toEqual(before);
  });
});


describe('committed Delve attacks through production authority',()=>{
  function setup(pattern:sim.EnemyAttackPattern='bolt') {
    const f=fixture();f.state.run=true;
    const unit=sim.TILE_SIZE_FIXED;
    f.position.identity.update({...f.position.identity.find()!,x:unit*3,y:unit*3});
    const npc={id:1n,x:unit*2,y:unit*3,spaceId:0,health:100,moving:false,wanderDirection:'tell'};
    const commitment=sim.commitEnemyAttack(pattern,100n,100n,npc,{x:unit*3,y:unit*3},unit*6);
    f.ctx.db.enemy_attack.insert({...commitment,npcId:1n,targetIdentity:f.ctx.sender,lastProcessedTick:100n,
      elevation:0,damageCenti:1000,hitIdentities:[],spaceId:0,chunkX:0,chunkY:0});
    const collision={width:32,height:32,blocked:new Uint8Array(1024),elevations:Array(1024).fill(0),
      obstacles:[] as {left:number;right:number;top:number;bottom:number}[]};
    const step=(tick:bigint)=>{
      f.clock.authorityTick=tick;
      const attack=f.ctx.db.enemy_attack.npcId.find();
      return attack===null?false:f.api.stepCommittedRogueAttack(f.ctx,npc,attack,tick,collision);
    };
    return {...f,npc,collision,step};
  }
  it('has a visible tell, damages once per victim across a multi-tick sweep, then recovers',()=>{
    const f=setup();const initial=f.stats.identity.find()!.healthCenti;
    for(let tick=101n;tick<114n;tick++){f.step(tick);expect(f.stats.identity.find()!.healthCenti).toBe(initial);}
    for(let tick=114n;tick<129n;tick++)f.step(tick);
    const hits=f.ctx.db.enemy_attack.npcId.find()!.hitIdentities;
    expect(hits).toHaveLength(1);
    expect(f.stats.identity.find()!.healthCenti).toBeLessThan(initial);
    for(let tick=129n;tick<141n;tick++)f.step(tick);
    expect(f.ctx.db.enemy_attack.npcId.find()!.hitIdentities).toHaveLength(1);
    f.step(141n);expect(f.ctx.db.enemy_attack.npcId.find()).toBeNull();
  });
  it('does not wrap the pulse radius around a thin side wall',()=>{
    const f=setup('pulse'),unit=sim.TILE_SIZE_FIXED;
    f.position.identity.update({...f.position.identity.find()!,x:unit*3.75});
    f.collision.obstacles.push({left:unit*3.3,right:unit*3.4,top:unit*2.5,bottom:unit*3.5});
    const initial=f.stats.identity.find()!.healthCenti;
    for(let tick=101n;tick<=114n;tick++)f.step(tick);
    expect(f.stats.identity.find()!.healthCenti).toBe(initial);
  });
  it.each([[false,true],[true,false]])('an attack on a bridge meets whoever stands there, and nobody in a boat below (in a boat: %s)',(boat,hurt)=>{
    const f=setup('bolt'),initial=f.stats.identity.find()!.healthCenti,cells=[2*32+3,3*32+3];
    f.ctx.db.enemy_attack.npcId.update({...f.ctx.db.enemy_attack.npcId.find()!,elevation:2});f.collision.elevations[2*32+2]=2;f.collision.elevations[3*32+2]=2;
    for(const cell of cells)f.collision.blocked[cell]=1;
    Object.assign(f.collision,{decks:sim.deckLayer([{id:'bridge',tileX:3,tileY:2,height:2,rows:['.','.'],ends:[{tileX:3,tileY:3,side:'w',way:'level'}]}])});
    f.state.boat=boat;f.position.identity.update({...f.position.identity.find()!,...{deck:!boat}});
    for(let tick=101n;tick<129n;tick++)f.step(tick);
    expect(f.stats.identity.find()!.healthCenti<initial).toBe(hurt);
  });
  it.each(['sidestep','wall','elevation','stale'] as const)('does not hit after %s invalidates a commitment',mode=>{
    const f=setup('pulse');const initial=f.stats.identity.find()!.healthCenti;
    if(mode==='sidestep')f.position.identity.update({...f.position.identity.find()!,y:sim.TILE_SIZE_FIXED*5});
    // Where the victim's feet are: the anchor, a little below them, already lies on the next tile.
    if(mode==='wall')f.collision.blocked[2*32+3] = 1;
    if(mode==='elevation')f.collision.elevations[3*32+3]=1;
    if(mode==='stale')f.step(114n);
    else for(let tick=101n;tick<=114n;tick++)f.step(tick);
    expect(f.stats.identity.find()!.healthCenti).toBe(initial);
    if(mode==='stale')expect(f.ctx.db.enemy_attack.npcId.find()).toBeNull();
  });
});


describe('authoritative player defenses',()=>{
  const collision={width:32,height:32,blocked:new Uint8Array(1024),elevations:Array(1024).fill(0),
    obstacles:[] as {left:number;right:number;top:number;bottom:number}[]};
  function request(f:ReturnType<typeof fixture>, action:string,sequence=1n,aimX=1,aimY=0) {
    f.api.combatDefense(f.ctx,{action,sequence,aimX,aimY});
  }
  it('lets nobody dodge whose feet are held, and still block',()=>{
    const f=fixture();f.state.rooted=true;
    expect(()=>request(f,'dodge')).toThrow('defense_unavailable');expect(()=>request(f,'block',2n)).not.toThrow();
  });
  it('pays one committed dodge, moves exactly six steps, and retains its recovery',()=>{
    const f=fixture(),before=f.stats.identity.find()!.vigourCenti,origin=f.position.identity.find()!.x;
    request(f,'dodge'); request(f,'dodge');
    expect(f.stats.identity.find()!.vigourCenti).toBe(before-sim.DODGE.costCenti);
    for(let tick=101n;tick<=106n;tick++) {
      f.clock.authorityTick=tick;
      const next=f.api.stepPlayerDefense(f.ctx,f.position.identity.find(),tick,collision);
      expect(next).not.toBeNull(); f.position.identity.update(next);
      expect(next.x).toBe(origin+Math.round(Number(tick-100n)/6*sim.TILE_SIZE_FIXED*1.5));
    }
    const target=f.api.projectilePlayerTarget(f.ctx,f.ctx.sender,0);
    expect(target).toMatchObject(sim.playerHitboxBounds(f.position.identity.find()!));
    expect(target.left).toBeGreaterThan(origin);
    f.clock.authorityTick=107n;
    expect(f.api.stepPlayerDefense(f.ctx,f.position.identity.find(),107n,collision)).toBeNull();
    expect(()=>request(f,'dodge',2n)).toThrow('combat_recovery');
    expect(()=>f.api.applyBowBeginLifecycle(f.ctx)).toThrow('combat_recovery');
    f.clock.authorityTick=115n; expect(()=>request(f,'dodge',2n)).not.toThrow();
  });
  it('lets a ward take what armour and shield leave of a hit',()=>{
    const f=fixture(),hit=()=>f.api.resolveDefendedPlayerHit(f.ctx,f.ctx.sender,101n,f.position.identity.find()!,1000).damageCenti;
    const bare=hit(); expect(bare).toBeGreaterThan(300);
    f.state.ward=300; expect(hit()).toBe(bare-300);
    f.state.ward=5000; expect(hit()).toBe(0);
  });
  it.each(['wall','plane','missed_tick'])('cancels dodge motion on %s without refund or cooldown removal',reason=>{
    const f=fixture(); request(f,'dodge');
    const origin=f.position.identity.find()!;
    const blocked={...collision,obstacles:[...collision.obstacles],elevations:[...collision.elevations]};
    if(reason==='wall')blocked.obstacles.push({left:origin.x+10,right:origin.x+20,top:origin.y-1000,bottom:origin.y+1000});
    if(reason==='plane')blocked.elevations[3*32+3]=1;
    const tick=reason==='missed_tick'?103n:101n;
    const next=f.api.stepPlayerDefense(f.ctx,origin,tick,blocked);
    expect(next?.x??origin.x).toBe(origin.x);
    expect(f.ctx.db.player_combat_state.identity.find()).toMatchObject({kind:'recovery',readyTick:115n});
  });
  it('uses a dedicated guard lease and only the owning connection can release it',()=>{
    const f=fixture();request(f,'block');
    f.ctx.connectionId={toHexString:()=> 'another-tab'};
    request(f,'release',2n);expect(f.ctx.db.player_combat_state.identity.find()!.kind).toBe('block');
    f.ctx.connectionId={toHexString:()=> 'connection'};
    f.ctx.timestamp.microsSinceUnixEpoch=800_000n;
    expect(()=>request(f,'block',2n)).toThrow('defense_lease_expired');
    f.api.stepPlayerDefense(f.ctx,f.position.identity.find(),101n,collision);
    expect(f.ctx.db.player_combat_state.identity.find()!.kind).toBe('recovery');
  });
  it('drains held guard, pays each frontal hit from latest Vigour, then breaks',()=>{
    const f=fixture();request(f,'block');f.clock.authorityTick=101n;
    const before=f.stats.identity.find()!.vigourCenti;
    f.api.stepPlayerDefense(f.ctx,f.position.identity.find(),101n,collision);
    expect(f.stats.identity.find()!.vigourCenti).toBe(before-sim.BLOCK.drainCentiPerTick);
    f.stats.identity.update({...f.stats.identity.find()!,vigourCenti:2000});
    const player=f.position.identity.find()!,source={x:player.x+100,y:player.y};
    const first=f.api.resolveDefendedPlayerHit(f.ctx,f.ctx.sender,101n,source,1000);
    expect(first.vigourCenti).toBe(800);
    f.stats.identity.update({...f.stats.identity.find()!,vigourCenti:first.vigourCenti});
    const second=f.api.resolveDefendedPlayerHit(f.ctx,f.ctx.sender,101n,source,1000);
    expect(second.vigourCenti).toBe(0);expect(second.damageCenti).toBeGreaterThan(first.damageCenti);
    expect(f.ctx.db.player_combat_state.identity.find()).toMatchObject({kind:'recovery',readyTick:113n});
  });
  it('keeps per-connection replay protection after another tab controls the idle character',()=>{
    const f=fixture();request(f,'block',1n);request(f,'release',2n);
    f.ctx.connectionId={toHexString:()=> 'second'};request(f,'block',1n);request(f,'release',2n);
    f.ctx.connectionId={toHexString:()=> 'connection'};request(f,'dodge',1n);
    expect(f.ctx.db.player_combat_state.identity.find()!.kind).toBe('recovery');
  });
  it('cannot bank walking or sprint credit while defense owns movement',()=>{
    const f=fixture();request(f,'dodge');
    f.input.identity.update({...f.input.identity.find()!,direction:'right',sprinting:true,settleDirection:'right!',settleSteps:6});
    f.ctx.timestamp.microsSinceUnixEpoch=100_000n;
    f.api.setInput(f.ctx,{direction:'left',sprinting:true,sequence:1n,clientTick:20n});
    expect(f.input.identity.find()).toMatchObject({settleDirection:'idle',settleSteps:0,runStartClientTick:20n,
      creditedSteps:0n,creditStartedAtMicros:100_000n,settledSequence:1n});
  });
  it('does not drain twice on one tick and turns the avatar toward its frozen guard',()=>{
    const f=fixture();request(f,'block');f.clock.authorityTick=101n;
    const next=f.api.stepPlayerDefense(f.ctx,f.position.identity.find(),101n,collision);
    expect(next.facing).toBe('right');f.position.identity.update(next);
    const after=f.stats.identity.find()!.vigourCenti;
    f.api.stepPlayerDefense(f.ctx,f.position.identity.find(),101n,collision);
    expect(f.stats.identity.find()!.vigourCenti).toBe(after);
    f.state.mounted=true;f.api.stepPlayerDefense(f.ctx,f.position.identity.find(),102n,collision);
    expect(f.ctx.db.player_combat_state.identity.find()!.kind).toBe('recovery');
  });
  it('turns a hit from the front aside with a held blade, and only while it is held',()=>{
    const f=fixture(),p=f.position.identity.find()!,special=sim.weaponBlows(sim.bootstrapContentRegistry(),'sword')!.special,front={x:p.x,y:p.y+200},rear={x:p.x,y:p.y-200};
    const struck=(tick:bigint,parryUntilTick:bigint)=>f.ctx.db.player_blow.identity.update({identity:f.ctx.sender,itemKind:'sword',move:'special',startedTick:tick-4n,struckTick:tick,strikes:1,readyTick:tick+9n,parryUntilTick,riposteUntilTick:0n,ripostePercent:100});
    Object.assign(f.ctx.db,{world_npc:{by_chunk:{filter:()=>[]}}});
    struck(100n,100n+BigInt(special.parry!));
    expect(f.api.resolveDefendedPlayerHit(f.ctx,f.ctx.sender,101n,rear,1000).damageCenti).toBeGreaterThan(0);
    expect(f.api.resolveDefendedPlayerHit(f.ctx,f.ctx.sender,101n,front,1000).damageCenti).toBe(0);
    expect(f.ctx.db.player_blow.identity.find()).toMatchObject({ripostePercent:special.riposte!.damage,riposteUntilTick:101n+BigInt(special.riposte!.ticks)});
    struck(100n,103n);expect(f.api.resolveDefendedPlayerHit(f.ctx,f.ctx.sender,104n,front,1000).damageCenti).toBeGreaterThan(0);
  });
  it('lets a small shield stop part of a hit in a narrow front, and a tall one all of it in a wide one',()=>{
    const guards=(kind:string)=>sim.bootstrapContentRegistry().weaponKinds.get(`weapon_kind:${kind}`)!.guard!;
    const small=guards('buckler'),round=guards('round_shield'),tall=guards('tall_shield');
    expect(small.degrees).toBeLessThan(round.degrees);expect(round.degrees).toBeLessThan(tall.degrees);
    expect(small.through).toBeGreaterThan(tall.through);expect(small.drain).toBeLessThan(tall.drain);
  });
  it('gathers a blow and lets it fall in two steps, with the wind-up measured by the world',()=>{
    const f=fixture(),hand=(itemKind:string)=>f.inventory.set(33,{...f.inventory.get(33)!,itemKind}),light=sim.weaponBlows(sim.bootstrapContentRegistry(),'iron_great_sword')!.light;
    const at=(tick:bigint)=>{f.clock.authorityTick=tick;},action=()=>f.ctx.db.player_position.identity.find()!.actionKind;
    hand('iron_great_sword');
    expect(()=>f.api.applyWeaponBlow(f.ctx,'fire','light')).toThrow('blow_not_begun');
    f.api.applyWeaponBlow(f.ctx,'begin','light');expect(action()).toBe('blow_light_wind');
    expect(()=>f.api.applyWeaponBlow(f.ctx,'fire','light')).toThrow('blow_not_ready');
    at(100n+BigInt(light.windup));f.api.applyWeaponBlow(f.ctx,'fire','light');
    expect(f.state.strokes).toMatchObject([{move:'light',percent:light.damage,paid:false}]);
    expect(()=>f.api.applyWeaponBlow(f.ctx,'fire','light')).toThrow('blow_not_begun');
    expect(()=>f.api.applyWeaponBlow(f.ctx,'begin','light')).toThrow('combat_recovery');
  });
  it('leaves the time between two blows to the blows, and never lets the older rest of a tool refuse one',()=>{
    const f=fixture();f.inventory.set(33,{...f.inventory.get(33)!,itemKind:'stone_sword'});
    f.api.spendToolVigour(f.ctx,f.ctx.sender,'stone_sword',100n,false,100,false,true);
    expect(()=>f.api.validateToolVigourSpend(f.ctx,f.ctx.sender,'stone_sword',102n,false,100)).toThrow('swing_too_soon');
    expect(()=>f.api.validateToolVigourSpend(f.ctx,f.ctx.sender,'stone_sword',102n,false,100,false,true)).not.toThrow();
  });
  it('asks for the skill of the arts, and lets no blow fall from another weapon, a seat or after a feint',()=>{
    const f=fixture(),g=fixture({weapon_arts:1}),hand=(on:typeof f,itemKind:string)=>on.inventory.set(33,{...on.inventory.get(33)!,itemKind});
    hand(f,'sword');hand(g,'sword');
    expect(()=>f.api.applyWeaponBlow(f.ctx,'begin','special')).toThrow('weapon_arts_required');
    expect(()=>g.api.applyWeaponBlow(g.ctx,'begin','special')).not.toThrow();
    f.api.applyWeaponBlow(f.ctx,'begin','light');f.clock.authorityTick=110n;
    hand(f,'iron_great_sword');expect(()=>f.api.applyWeaponBlow(f.ctx,'fire','light')).toThrow('blow_not_begun');
    hand(f,'sword');f.ctx.db.player_seat.identity.update({identity:f.ctx.sender});
    expect(()=>f.api.applyWeaponBlow(f.ctx,'fire','light')).toThrow('stand_before_action');
    f.ctx.db.player_seat.identity.delete();f.api.applyWeaponBlow(f.ctx,'cancel','');
    expect(()=>f.api.applyWeaponBlow(f.ctx,'fire','light')).toThrow('blow_not_begun');expect(f.state.strokes).toEqual([]);
  });
  it('leaps with a great axe, but not while roots hold the feet, nor off the deck of a ship',()=>{
    const swing=(rooted:boolean,aboard=false)=>{
      const f=fixture({weapon_arts:1}),leap=sim.weaponBlows(sim.bootstrapContentRegistry(),'double_axe')!.special;f.state.rooted=rooted;if(aboard)Object.assign(f.ctx.db,{passage_rider:{identity:{find:()=>({passage:'ship:1'})}}});expect(leap.leap).toBeGreaterThan(0);
      f.inventory.set(33,{...f.inventory.get(33)!,itemKind:'double_axe'});f.api.applyWeaponBlow(f.ctx,'begin','special');f.clock.authorityTick=100n+BigInt(leap.windup);f.api.applyWeaponBlow(f.ctx,'fire','special');
      const from=(f.state.strokes[0] as {from:{x:number;y:number}}).from,at=f.position.identity.find()!;return Math.hypot(from.x-at.x,from.y-at.y);
    };
    expect(swing(false)).toBeGreaterThan(0);expect(swing(true)).toBe(0);expect(swing(false,true)).toBe(0);
  });
  it('leaves no arm for a shield while the weapon in the hand is struck with both',()=>{
    const f=fixture(),held=(itemKind:string)=>f.inventory.set(33,{...f.inventory.get(33)!,itemKind});
    held('iron_great_sword');expect(()=>request(f,'block')).toThrow('shield_required');
    held('sword');request(f,'block',2n);expect(f.ctx.db.player_combat_state.identity.find()!.kind).toBe('block');
    held('iron_great_sword');f.api.stepPlayerDefense(f.ctx,f.position.identity.find(),101n,collision);
    expect(f.ctx.db.player_combat_state.identity.find()!.kind).not.toBe('block');
  });
  it('only blocks the front and only dodges the first four committed ticks',()=>{
    const f=fixture();request(f,'block');const p=f.position.identity.find()!;
    const rear=f.api.resolveDefendedPlayerHit(f.ctx,f.ctx.sender,101n,{x:p.x-100,y:p.y},1000);
    expect(rear.vigourCenti).toBe(f.stats.identity.find()!.vigourCenti);
    request(f,'release',2n);request(f,'dodge',3n);
    for(let tick=101n;tick<105n;tick++)expect(f.api.resolveDefendedPlayerHit(f.ctx,f.ctx.sender,tick,p,1000).damageCenti).toBe(0);
    expect(f.api.resolveDefendedPlayerHit(f.ctx,f.ctx.sender,105n,p,1000).damageCenti).toBeGreaterThan(0);
  });
});

describe('bow ammunition sources (BUG-068)',()=>{
  const arrowsAt=(f:ReturnType<typeof fixture>,slot:number,quantity=10)=>{
    f.inventory.set(slot,{id:`gear-player:${slot}`,identity:f.ctx.sender,slot,itemKind:'arrow',quantity,durability:0,lit:true});
  };
  // [where the only arrows are, equipped bag, debug backpack slots, whether the bow may draw them]
  const cases:readonly (readonly [string,number,boolean,number,boolean])[]=[
    ['hotbar',1,false,0,true],
    ['base backpack cell 7',10+7,false,0,true],
    ['stranded cell 8 with no bag',10+8,false,0,false],
    ['stranded cell 19 with no bag',10+19,false,0,false],
    ['cell 19 with the 20-cell bag',10+19,true,0,true],
    ['debug cell 11 of 12',10+11,false,12,true],
    ['past the debug cells, cell 12 of 12',10+12,false,12,false],
    ['crafting grid',40,true,20,false],
    ['crafting grid, last cell',48,true,20,false],
  ];
  it.each(cases)('arrows only in %s: draw and readiness agree',(_label,slot,bag,debug,draws)=>{
    const f=fixture();f.inventory.delete(1);arrowsAt(f,slot);
    if(bag)f.inventory.set(34,{id:'gear-player:34',identity:f.ctx.sender,slot:34,itemKind:'backpack',quantity:1,durability:0,lit:true});
    f.survival.identity.update({...f.survival.identity.find()!,debugBackpackSlots:debug});
    expect(f.api.expeditionPreparationFor(f.ctx,f.ctx.sender).weapon).toBe(draws?1:0);
    if(!draws){expect(()=>f.api.applyBowBeginLifecycle(f.ctx)).toThrow('out_of_arrows');expect(f.inventory.get(slot)!.quantity).toBe(10);return;}
    f.api.applyBowBeginLifecycle(f.ctx);f.clock.authorityTick+=20n;
    f.api.applyBowFireLifecycle(f.ctx,64,0,500);
    expect(f.inventory.get(slot)!.quantity).toBe(9);
  });
  it('a release cannot fall back to stranded or crafting-grid arrows, and takes the reachable arrow first',()=>{
    const f=fixture();
    f.api.applyBowBeginLifecycle(f.ctx);f.clock.authorityTick+=20n;
    // The reachable arrows leave the hotbar while drawn; only unreachable ones remain.
    f.inventory.delete(1);arrowsAt(f,10+12);arrowsAt(f,40);
    expect(()=>f.api.applyBowFireLifecycle(f.ctx,64,0,500)).toThrow('out_of_arrows');
    expect(f.inventory.get(10+12)!.quantity).toBe(10);expect(f.inventory.get(40)!.quantity).toBe(10);
    // With a reachable stack in cell 3, the release takes from it and leaves the grid alone.
    arrowsAt(f,10+3,2);
    f.api.applyBowFireLifecycle(f.ctx,64,0,500);
    expect(f.inventory.get(10+3)!.quantity).toBe(1);expect(f.inventory.get(40)!.quantity).toBe(10);
  });
});

describe('combat skills through production authority',()=>{
  const collision={width:32,height:32,blocked:new Uint8Array(1024),elevations:Array(1024).fill(0),obstacles:[]};
  const shoot=(ranks:Record<string,number>,options:{heldTicks?:bigint;tick?:bigint;vigour?:number;arrows?:number}={})=>{
    const f=fixture(ranks);
    f.clock.authorityTick=options.tick??100n;
    f.inventory.set(1,{...f.inventory.get(1)!,quantity:options.arrows??30});
    f.api.applyBowBeginLifecycle(f.ctx);
    if(options.vigour!==undefined)f.stats.identity.update({...f.stats.identity.find()!,vigourCenti:options.vigour});
    const before=f.stats.identity.find()!.vigourCenti;
    f.clock.authorityTick+=options.heldTicks??20n;
    f.api.applyBowFireLifecycle(f.ctx,1000,0,1000);
    return {f,spent:before-f.stats.identity.find()!.vigourCenti,used:(options.arrows??30)-(f.inventory.get(1)!.itemKind==='arrow'?f.inventory.get(1)!.quantity:0),
      projectiles:f.state.projectiles,charges:f.state.charges as {chargeMs:number;damageCenti:number;critical:boolean;piercing:boolean}[]};
  };
  it('Steady Draw reaches a full draw 10% sooner per rank and leaves the draw a player already began alone',()=>{
    expect([0,1,3].map(rank=>shoot(rank===0?{}:{archery_basics:1,steady_draw:rank},{heldTicks:14n}).charges[0]!.chargeMs)).toEqual([700,777,1000]);
    const f=fixture({archery_basics:1,steady_draw:3});f.api.applyBowBeginLifecycle(f.ctx);
    expect(f.bow.identity.find()).toMatchObject({drawTimeMs:700});
    f.bow.identity.update({...f.bow.identity.find()!,drawTimeMs:1000});f.clock.authorityTick+=14n;
    f.api.applyBowFireLifecycle(f.ctx,1000,0,1000);
    expect(f.state.charges[0]).toMatchObject({chargeMs:700});
  });
  it('Multishot looses three arrows on a full draw for three arrows and half as much Vigour again',()=>{
    const ranks={archery_basics:1,critical_eye:1,multishot:1},one=shoot({archery_basics:1,critical_eye:1}),three=shoot(ranks);
    expect([one.projectiles.length,one.used]).toEqual([1,1]);
    expect([three.projectiles.length,three.used]).toEqual([3,3]);
    expect(three.spent).toBeCloseTo(one.spent*1.5,-1);
    expect(new Set(three.projectiles.map(row=>row.velocityY)).size).toBe(3);
    const side=three.charges[1]!,middle=three.charges[0]!;
    if(side.critical===middle.critical)expect(side.damageCenti/middle.damageCenti).toBeCloseTo(.5,1);
    expect(shoot(ranks,{heldTicks:10n}).projectiles).toHaveLength(1);
    expect(shoot(ranks,{arrows:2}).used).toBe(1);
    expect(shoot(ranks,{vigour:one.spent}).projectiles).toHaveLength(1);
  });
  it('Perfect Volley sometimes looses five arrows for one, and the extra four can never become ammunition',()=>{
    const ranks={archery_basics:1,critical_eye:1,multishot:1,perfect_volley:1};
    const shots=Array.from({length:200},(_,index)=>shoot(ranks,{tick:100n+BigInt(index)}));
    const perfect=shots.filter(shot=>shot.projectiles.length===5);
    expect(perfect.length).toBeGreaterThan(20);expect(perfect.length).toBeLessThan(60);
    for(const shot of perfect){
      expect(shot.used).toBe(1);
      expect(shot.projectiles.map(row=>row.ammunitionItemKind)).toEqual(['arrow','','','','']);
    }
    expect(shots.every(shot=>[3,5].includes(shot.projectiles.length))).toBe(true);
  });
  it('Piercing Shot is frozen on the arrow when it leaves the bow',()=>{
    expect(shoot({}).charges[0]!.piercing).toBe(false);
    expect(shoot({archery_basics:1,steady_draw:1,piercing_shot:1}).charges[0]!.piercing).toBe(true);
  });
  it('nobody shoots with both hands on a wall, and a leap keeps nobody waiting',()=>{
    const f=fixture(),start=f.clock.authorityTick,player=f.position.identity.find()!;
    f.position.identity.update({...player,actionKind:'jump',actionStartedTick:start});
    const way=(ticks:bigint)=>({identity:f.ctx.sender,fromX:player.x,fromY:player.y,untilTick:start+ticks,spaceId:0,chunkX:0,chunkY:0});
    f.ctx.db.player_jump_state.insert(way(60n));
    expect(()=>f.api.applyBowBeginLifecycle(f.ctx)).toThrow('action_in_progress');
    f.clock.authorityTick=start+61n;expect(()=>f.api.applyBowBeginLifecycle(f.ctx)).not.toThrow();
    const leap=fixture();leap.position.identity.update({...player,actionKind:'jump',actionStartedTick:start});
    leap.ctx.db.player_jump_state.insert(way(10n));expect(()=>leap.api.applyBowBeginLifecycle(leap.ctx)).not.toThrow();
  });
  const guard=(ranks:Record<string,number>)=>{
    const f=fixture(ranks);
    f.api.combatDefense(f.ctx,{action:'block',sequence:1n,aimX:1,aimY:0});
    const player=f.position.identity.find()!;
    const hit=(tick:bigint)=>{f.clock.authorityTick=tick;return f.api.resolveDefendedPlayerHit(f.ctx,f.ctx.sender,tick,{x:player.x+100,y:player.y},1000);};
    const hold=(tick:bigint)=>{f.clock.authorityTick=tick;const before=f.stats.identity.find()!.vigourCenti;
      f.api.stepPlayerDefense(f.ctx,player,tick,collision);return before-f.stats.identity.find()!.vigourCenti;};
    return {...f,hit,hold};
  };
  it('Shield Discipline drains less and blocks a hit outright in the first moments of a fresh guard',()=>{
    const trained={battle_conditioning:1,shield_discipline:1};
    expect([guard({}).hold(101n),guard(trained).hold(101n)]).toEqual([30,22]);
    expect(guard({}).hit(103n).damageCenti).toBeGreaterThan(0);
    const f=guard(trained),before=f.stats.identity.find()!.vigourCenti;
    expect(f.hit(108n)).toEqual({damageCenti:0,vigourCenti:before});
    expect(f.ctx.db.player_combat_state.identity.find()).toMatchObject({kind:'block',perfectGuardTick:108n});
    expect(f.hit(109n).damageCenti).toBeGreaterThan(0);
    // Dropping and raising the guard at once does not bring the moment back.
    f.api.combatDefense(f.ctx,{action:'release',sequence:2n,aimX:1,aimY:0});
    f.api.combatDefense(f.ctx,{action:'block',sequence:3n,aimX:1,aimY:0});
    expect(f.hit(111n).damageCenti).toBeGreaterThan(0);
  });
  it('Battle Hardened recovers from a broken guard sooner per rank',()=>{
    const open=(rank:number)=>{const f=guard(rank===0?{}:{battle_conditioning:1,battle_hardened:rank});
      f.stats.identity.update({...f.stats.identity.find()!,vigourCenti:100,regenTick:101n});f.hit(101n);
      return (f.ctx.db.player_combat_state.identity.find() as {readyTick:bigint}).readyTick-101n;};
    expect([0,1,3].map(open)).toEqual([12n,10n,6n]);
  });
});
