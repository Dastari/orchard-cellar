import { describe, expect, it } from 'vitest';
import {
  ROGUE_RUN_ROOM_COUNT,
  activeRogueUpgradeDefinitions,
  activeRogueEnemyPools,
  generateRogueRoomExits,
  generateRogueRoomLayout,
  generateRogueUpgradeOffers,
  generateRogueWave,
  rogueRarityMultiplier,
  rogueUpgradeDefinition,
  rogueUpgradeModifiers,
  rogueRoomIsBoss,
  rogueThemeForRoom,
} from './roguelike.js';
import { bootstrapContentRegistry, bootstrapContentRows } from './content/bootstrap-registry.js';
import { buildContentRegistry } from './content/registry.js';
import type { EnemyContentDefinition } from './content/outdoor-encounter-definition.js';
import type {UpgradeContentDefinition} from './content/world-definition.js';
import { BASE_CRITICAL_CHANCE_BASIS_POINTS } from './combat.js';
import { delveBoonWords } from './delve-boon-card.js';
import { delvePlanterMarks, delveRecordBoons, nextDelveRecord } from './delve-record.js';
import { resolveModifierTarget } from './modifiers.js';
import { terrainWalkingStepAllowed } from './terrain-elevation.js';

describe('room-based roguelike generation', () => {
  it('progresses through cave, volcanic, and dungeon acts with fixed bosses', () => {
    expect(Array.from({ length: ROGUE_RUN_ROOM_COUNT }, (_, room) => rogueThemeForRoom(room))).toEqual([
      'cave', 'cave', 'cave', 'cave',
      'volcanic', 'volcanic', 'volcanic', 'volcanic',
      'dungeon', 'dungeon', 'dungeon', 'dungeon',
    ]);
    expect(Array.from({ length: ROGUE_RUN_ROOM_COUNT }, (_, room) => rogueRoomIsBoss(room))).toEqual([
      false, false, false, true, false, false, false, true, false, false, false, true,
    ]);
  });

  it('creates deterministic layouts with safe player and enemy spawns', () => {
    const first = generateRogueRoomLayout(42, 5, 'combat');
    expect(generateRogueRoomLayout(42, 5, 'combat')).toEqual(first);
    expect(first.blocked[first.playerSpawn.tileY * first.width + first.playerSpawn.tileX]).toBe(0);
    expect(first.enemySpawns.length).toBeGreaterThanOrEqual(5);
    expect(first.enemySpawns.every((spawn) => !first.blocked[spawn.tileY * first.width + spawn.tileX])).toBe(true);
  });

  it('authors a shared two-lane stair onto a walkable raised interior dais', () => {
    const layout = generateRogueRoomLayout(42, 5, 'combat');
    expect(layout.terrainTransitions).toHaveLength(2);
    for (const tileX of [15, 16]) {
      expect(layout.elevations[16 * layout.width + tileX]).toBe(0);
      expect(layout.elevations[15 * layout.width + tileX]).toBe(1);
      expect(layout.blocked[15 * layout.width + tileX]).toBe(0);
      expect(terrainWalkingStepAllowed(
        layout.elevations,
        layout.width,
        layout.height,
        layout.terrainTransitions,
        tileX,
        16,
        tileX,
        15,
      )).toBe(true);
    }
  });

  it('builds every internal obstacle around a solid 3x3 raised-terrain core', () => {
    const seenLayouts = new Set<string>();
    for (let seed = 0; seed < 64; seed += 1) {
      const layout = generateRogueRoomLayout(seed, 1, 'combat');
      seenLayouts.add(layout.id);
      for (const obstacle of layout.obstacles) {
        for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
          expect(
            layout.blocked[(obstacle.tileY + dy) * layout.width + obstacle.tileX + dx],
            `${layout.id} has a thin obstacle at ${obstacle.tileX},${obstacle.tileY}`,
          ).toBe(1);
        }
      }
    }
    expect(seenLayouts).toEqual(new Set([
      'cave_combat_0', 'cave_combat_1', 'cave_combat_2', 'cave_combat_3',
    ]));
  });

  it('keeps every spawn and future exit reachable in every authored layout family', () => {
    for (let seed = 0; seed < 16; seed += 1) for (let room = 0; room < ROGUE_RUN_ROOM_COUNT; room += 1) {
      const kind = rogueRoomIsBoss(room) ? 'boss' : 'combat';
      const layout = generateRogueRoomLayout(seed, room, kind);
      const visited = new Set([`${layout.playerSpawn.tileX}:${layout.playerSpawn.tileY}`]);
      const pending = [layout.playerSpawn];
      while (pending.length > 0) {
        const point = pending.shift()!;
        for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
          const tileX = point.tileX + dx;
          const tileY = point.tileY + dy;
          const key = `${tileX}:${tileY}`;
          if (tileX < 0 || tileY < 0 || tileX >= layout.width || tileY >= layout.height
            || layout.blocked[tileY * layout.width + tileX] || visited.has(key)) continue;
          visited.add(key);
          pending.push({ tileX, tileY });
        }
      }
      for (const point of [...layout.enemySpawns, ...Object.values(layout.doorTiles)]) {
        expect(visited.has(`${point.tileX}:${point.tileY}`), `${layout.id} blocked ${point.tileX},${point.tileY}`).toBe(true);
      }
    }
  });

  it('offers three unique visible destinations and forces act guardians', () => {
    const ordinary = generateRogueRoomExits(99, 1);
    expect(ordinary).toHaveLength(3);
    expect(new Set(ordinary.map((exit) => exit.direction)).size).toBe(3);
    expect(generateRogueRoomExits(99, 2).every((exit) => exit.destinationKind === 'boss')).toBe(true);
    expect(generateRogueRoomExits(99, 11)).toEqual([]);
  });

  it('offers three unique deterministic upgrades with bounded wave sizes', () => {
    const registry=bootstrapContentRegistry();
    const offers = generateRogueUpgradeOffers(501, 6, 'elite',registry);
    expect(offers).toHaveLength(3);
    expect(new Set(offers.map((offer) => offer.upgradeId)).size).toBe(3);
    expect(generateRogueUpgradeOffers(501, 6, 'elite',registry)).toEqual(offers);
    expect(offers).toEqual([
      {slot:0,upgradeId:'heavy_blows',rarity:'uncommon',magnitudePermille:300,cost:0},
      {slot:1,upgradeId:'keen_edge',rarity:'common',magnitudePermille:160,cost:0},
      {slot:2,upgradeId:'iron_heart',rarity:'common',magnitudePermille:150,cost:0},
    ]);
    expect(generateRogueWave(501, 10, 'combat', 2).length).toBeLessThanOrEqual(8);
  });

  it('resolves the eight canonical boons through durable authored ids',()=>{
    const registry=bootstrapContentRegistry();
    expect(activeRogueUpgradeDefinitions(registry)!.map(definition=>Object.fromEntries(Object.entries(definition).filter(([key])=>key!=='card')))).toEqual([
      {id:'keen_edge',name:'Keen Edge',description:'Sword attacks deal more damage.',modifierKind:'sword_damage',baseMagnitudePermille:160},
      {id:'fletchers_eye',name:"Fletcher's Eye",description:'Arrows deal more damage.',modifierKind:'bow_damage',baseMagnitudePermille:160},
      {id:'quick_hands',name:'Quick Hands',description:'Attack recovery is shorter.',modifierKind:'attack_speed',baseMagnitudePermille:120},
      {id:'fleet_foot',name:'Fleet Foot',description:'Move faster within the Delve.',modifierKind:'move_speed',baseMagnitudePermille:100},
      {id:'lucky_strike',name:'Lucky Strike',description:'Critical hits happen more often.',modifierKind:'critical_chance',baseMagnitudePermille:50},
      {id:'iron_heart',name:'Iron Heart',description:'Raise maximum health and heal the increase.',modifierKind:'max_health',baseMagnitudePermille:150},
      {id:'field_dressing',name:'Field Dressing',description:'Give back a share of your full Health, once.',modifierKind:'healing',baseMagnitudePermille:220},
      {id:'heavy_blows',name:'Heavy Blows',description:'Hits knock enemies farther back.',modifierKind:'knockback',baseMagnitudePermille:240},
    ]);
    expect(rogueUpgradeDefinition(registry,'iron_heart')?.modifierKind).toBe('max_health');
  });

  it('makes the first Trader affordable and dearer the deeper it stands',()=>{
    const registry=bootstrapContentRegistry();
    // Two fights bring at most 12 embers before room 3, the first one that can hold a Trader.
    const purse=[0,1].reduce((sum,room)=>sum+generateRogueWave(9456,room,'combat',0,registry).length*2,0);
    expect(purse).toBe(12);
    const prices=(room:number)=>generateRogueUpgradeOffers(9456,room,'shop',registry).map(offer=>offer.cost);
    expect(prices(2)).toEqual([8,11,14]);expect(prices(6)).toEqual([24,27,30]);
    expect(generateRogueUpgradeOffers(9456,6,'treasure',registry).every(offer=>offer.cost===0)).toBe(true);
  });

  it('adds Lucky Strike as whole points of chance and leaves the boons alone that apply elsewhere',()=>{
    const registry=bootstrapContentRegistry();
    const modifiers=rogueUpgradeModifiers(registry,[{upgradeId:'lucky_strike',magnitudePermille:50},{upgradeId:'quick_hands',magnitudePermille:120},
      {upgradeId:'field_dressing',magnitudePermille:220},{upgradeId:'fleet_foot',magnitudePermille:100},{upgradeId:'heavy_blows',magnitudePermille:240},{upgradeId:'gone',magnitudePermille:1}]);
    expect(modifiers.map(modifier=>modifier.id)).toEqual(['rogue.lucky_strike','rogue.quick_hands']);
        expect(resolveModifierTarget('criticalChance',BASE_CRITICAL_CHANCE_BASIS_POINTS,modifiers)).toBe(1_500);
    expect(modifiers[1]).toMatchObject({target:'swingSpeed',layer:'pctAdd',value:-1_200});
  });

  it('says on a card what the rule gives, in whole numbers and never more',()=>{
    const registry=bootstrapContentRegistry(),rarities=['common','uncommon','rare','epic','legendary'] as const;
    for(const definition of activeRogueUpgradeDefinitions(registry)!)for(const rarity of rarities){
      const magnitudePermille=Math.round(definition.baseMagnitudePermille*rogueRarityMultiplier(rarity)/1_000);
      const words=delveBoonWords(registry,{upgradeId:definition.id,magnitudePermille},[]);
      const said=Number(/(\d+)/u.exec(words.sentence)![1]);
      expect(said*10).toBeLessThanOrEqual(magnitudePermille);expect(words.next).toBe(`+${said}%`);
      expect(words.sentence).not.toMatch(/[{}]|\.\d/u);expect(words.picture).toBe(definition.id);
    }
    const owned=[{upgradeId:'keen_edge',magnitudePermille:160,stacks:1},{upgradeId:'quick_hands',magnitudePermille:120,stacks:1}];
    expect(delveBoonWords(registry,{upgradeId:'quick_hands',magnitudePermille:186},owned)).toMatchObject({now:'+12%',next:'+30%',stacks:1,
      mate:'keen_edge',tie:'More blows, and deeper ones.'});
    expect(delveBoonWords(registry,{upgradeId:'field_dressing',magnitudePermille:275},[{upgradeId:'field_dressing',magnitudePermille:220,stacks:1}]))
      .toMatchObject({now:null,next:'+27%',sentence:'Gives back 27% of your full Health, once, right now.'});
  });

  it('keeps a card readable from older content and refuses words it cannot place',()=>{
    const rows=bootstrapContentRows(),row=rows.find(entry=>entry.id==='upgrade:db0')!;
    const json=(typeof row.json==='string'?JSON.parse(row.json):row.json) as Record<string,unknown>;
    const withCard=(delveCard:unknown)=>buildContentRegistry(rows.map(entry=>entry.id===row.id?{...entry,json:{...json,delveCard}}:entry));
    const plain=withCard(undefined);
    expect(plain.report.errors).toEqual([]);
    expect(delveBoonWords(plain.registry!,{upgradeId:'field_dressing',magnitudePermille:220},[])).toMatchObject({
      sentence:'Give back a share of your full Health, once.',picture:null,next:'+22%'});
    const card=json.delveCard as Record<string,unknown>;
    expect(withCard({...card,picture:'a_cat'}).report.errors.length).toBeGreaterThan(0);
    expect(withCard({...card,pairs:[{with:'nobody',line:'Together.'}]}).report.errors)
      .toContainEqual(expect.objectContaining({definitionId:'upgrade:db0',path:'delveCard.pairs[0].with'}));
  });

  it('remembers the last run and the best one',()=>{
    const first=nextDelveRecord(null,{runId:4n,outcome:'fell',roomNumber:7,roomQuiet:false,theme:'volcanic',wave:1,foes:23,embers:120,
      startedTick:1_000n,endedTick:14_200n,felledBy:'Caldera Guardian',boons:[{upgradeId:'keen_edge',magnitudePermille:160,stacks:1}],taught:false});
    expect(first).toMatchObject({room:8,roomsWon:7,bestRoom:8,previousBestRoom:0,ticks:13_200n,longestTicks:13_200n,felledBy:'Caldera Guardian'});
    expect(delveRecordBoons(first.boonsJson)).toEqual([{upgradeId:'keen_edge',magnitudePermille:160,stacks:1}]);
    const second=nextDelveRecord(first,{runId:5n,outcome:'left',roomNumber:2,roomQuiet:true,theme:'cave',wave:0,foes:9,embers:4,
      startedTick:20_000n,endedTick:21_000n,felledBy:'ignored',boons:[],taught:false});
    expect(second).toMatchObject({room:3,roomsWon:3,bestRoom:8,previousBestRoom:8,longestTicks:13_200n,felledBy:''});
    expect(delveRecordBoons('not json')).toEqual([]);expect(delveRecordBoons('[["a"],3]')).toEqual([]);
    expect([0,1,2,5,99].map(delvePlanterMarks)).toEqual([0,0,1,4,10]);
  });

  it('survives authoring-definition renames and fails closed for incomplete, retired, or duplicate catalogs',()=>{
    const registry=bootstrapContentRegistry(),source=[...registry.upgrades.values()].find((definition)=>(
      'delveBoon' in definition&&definition.delveBoon[0]==='keen_edge'))!;
    const renamed={...source,id:'upgrade:arbitrarily_renamed_boon'} satisfies UpgradeContentDefinition;
    const renamedMap=new Map(registry.upgrades);renamedMap.delete(source.id);renamedMap.set(renamed.id,renamed);
    expect(rogueUpgradeDefinition({upgrades:renamedMap},'keen_edge')?.name).toBe('Keen Edge');
    expect(generateRogueUpgradeOffers(501,6,'elite',{upgrades:renamedMap}))
      .toEqual(generateRogueUpgradeOffers(501,6,'elite',registry));

    const missing=new Map(registry.upgrades);missing.delete(source.id);
    const retired=new Map(registry.upgrades);retired.set(source.id,{...source,retired:true});
    const duplicate={...source,id:'upgrade:duplicate_boon'} satisfies UpgradeContentDefinition;
    const ambiguous=new Map(registry.upgrades);ambiguous.set(duplicate.id,duplicate);
    for(const upgrades of [missing,retired,ambiguous]){
      expect(activeRogueUpgradeDefinitions({upgrades})).toBeNull();
      expect(rogueUpgradeDefinition({upgrades},'keen_edge')).toBeNull();
      expect(()=>generateRogueUpgradeOffers(501,6,'elite',{upgrades})).toThrow('rogue_upgrade_catalog_unavailable');
    }
    expect(buildContentRegistry([...bootstrapContentRows(),{id:duplicate.id,kind:duplicate.kind,json:duplicate}]).report.errors)
      .toContainEqual(expect.objectContaining({code:'ambiguous_interaction',definitionId:duplicate.id,path:'delveBoon[0]'}));
  });

  it('preserves the complete authored enemy pools when the provider id is renamed', () => {
    const bootstrap = bootstrapContentRegistry();
    const provider = [...bootstrap.enemies.values()].find(({ delvePools }) => delvePools !== undefined)!;
    const expected = activeRogueEnemyPools(bootstrap);
    expect(expected?.get('cave')).toEqual([
      { kind: 'skeleton', displayName: 'Restless Skeleton', archetype: 'melee', health: 8, damage: 8, speedPermille: 900 },
      { kind: 'skeleton_bowman', displayName: 'Skeleton Bowman', archetype: 'ranged', health: 6, damage: 7, speedPermille: 760 },
      { kind: 'slime_small', displayName: 'Cave Slime', archetype: 'melee', health: 5, damage: 5, speedPermille: 740 },
    ]);
    const renamed = {
      ...provider,
      id: 'enemy:renamed_delve_catalog',
    } satisfies EnemyContentDefinition;
    const enemies = new Map(bootstrap.enemies);
    enemies.delete(provider.id);
    enemies.set(renamed.id, renamed);
    const registry = { enemies };
    expect(activeRogueEnemyPools(registry)).toEqual(expected);
    for (let room = 0; room < ROGUE_RUN_ROOM_COUNT; room += 1) {
      expect(generateRogueWave(501, room, 'combat', 2, registry))
        .toEqual(generateRogueWave(501, room, 'combat', 2, bootstrap));
    }
  });

  it('fails closed for missing, retired, and ambiguously owned Delve catalogs', () => {
    const bootstrap = bootstrapContentRegistry();
    const provider = [...bootstrap.enemies.values()].find(({ delvePools }) => delvePools !== undefined)!;
    const withoutProvider = new Map(bootstrap.enemies);
    withoutProvider.delete(provider.id);
    expect(() => generateRogueWave(501, 1, 'combat', 0, { enemies: withoutProvider }))
      .toThrow('rogue_enemy_pool_unavailable');

    const retired = new Map(bootstrap.enemies);
    retired.set(provider.id, { ...provider, retired: true });
    expect(() => generateRogueWave(501, 1, 'combat', 0, { enemies: retired }))
      .toThrow('rogue_enemy_pool_unavailable');

    const ambiguous = new Map(bootstrap.enemies);
    const duplicate = {
      ...provider,
      id: 'enemy:second_delve_catalog',
      runtimeKind: 'second_delve_catalog',
    } satisfies EnemyContentDefinition;
    ambiguous.set(duplicate.id, duplicate);
    expect(() => generateRogueWave(501, 1, 'combat', 0, { enemies: ambiguous }))
      .toThrow('rogue_enemy_pool_unavailable');
    expect(buildContentRegistry([...bootstrapContentRows(), {
      id: duplicate.id, kind: duplicate.kind, json: duplicate,
    }]).report.errors).toContainEqual(expect.objectContaining({
      code: 'ambiguous_interaction', definitionId: duplicate.id, path: 'delvePools',
    }));
  });
});
