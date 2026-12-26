import {describe,it,expect} from 'vitest';
import {bootstrapContentRegistry,HEARTH_INTERIORS,hearthInteriorCollision,positionCollides,TILE_SIZE_FIXED,merchantOffers,itemEconomyDefinition,planMerchantPurchase,runtimeItemPurchaseRequirement} from '@orchard/sim';
import {roomPlanHomes} from '@orchard/sim/living/room-homes';
import {authoredNpcRowPlan,authoredNpcProfilePlan} from './behaviour/npc.js';

const registry=bootstrapContentRegistry();
const villagers=[...registry.npcs.values()].filter(npc=>npc.id.startsWith('npc:willow_'));
/** Lists of tiles, and houses drawn from a floor plan. */
const HOUSES=[...HEARTH_INTERIORS,...roomPlanHomes(registry).filter(house=>house.kind!=='room')];
describe('Willowharbour authored services',()=>{
  it('provides eleven service identities and four residents without replacing starter NPCs',()=>{
    expect(villagers).toHaveLength(15);
    expect(villagers.filter(npc=>npc.id.includes('resident_'))).toHaveLength(4);
    expect(new Set(villagers.map(npc=>npc.runtimeId)).size).toBe(15);
    expect(new Set(villagers.map(npc=>npc.runtimeKind)).size).toBe(15);
    const ids=[...registry.npcs.values()].map(npc=>npc.runtimeId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(registry.npcs.get('npc:marlow')?.runtimeId).toBe('2');
    expect(registry.npcs.get('npc:fisherman_fin')?.runtimeId).toBe('7');
  });
  it.each(HOUSES.filter(interior=>villagers.some(npc=>npc.home.spaceId===interior.spaceId)))('$kind has active content geometry and an accessible living service NPC',interior=>{
    const space=registry.spaces.get(`space:willow_${interior.kind.replaceAll('-','_')}`);
    expect(space).toMatchObject({spaceId:interior.spaceId,generator:HEARTH_INTERIORS.includes(interior)?'village_interior':'room_plan',weather:false,environment:'indoor'});
    const collision=hearthInteriorCollision(interior.spaceId);
    const occupants=villagers.filter(npc=>npc.home.spaceId===interior.spaceId);
    expect(occupants.length).toBeGreaterThan(0);
    for(const npc of occupants){
      const row=authoredNpcRowPlan(npc,20n);
      expect(row.health).toBeGreaterThan(0);expect(positionCollides(row,collision)).toBe(false);
      expect(npc.ai.kind).toBe('stationary');
      const profile=authoredNpcProfilePlan(npc);expect(profile?.dialogueId).toBe(npc.dialogue?.slice(9));
    }
    expect(occupants.some(npc=>npc.home.tileX===interior.service.tileX&&npc.home.tileY===interior.service.tileY)).toBe(true);
    // Keepers stand behind their counter, so a customer on the approach tile must still be inside the server's three-tile talking reach.
    const customer={x:(interior.approach.tileX+.5)*TILE_SIZE_FIXED,y:(interior.approach.tileY+.5)*TILE_SIZE_FIXED};
    const keeper=authoredNpcRowPlan(occupants.find(npc=>npc.home.tileX===interior.service.tileX&&npc.home.tileY===interior.service.tileY)!,20n);
    expect(Math.hypot(keeper.x-customer.x,keeper.y-customer.y)).toBeLessThanOrEqual(3*TILE_SIZE_FIXED);
    expect(positionCollides(customer,collision)).toBe(false);
  });
  it('makes each advertised catalogue buyable and connects it to the actual shop frame',()=>{
    for(const npc of villagers){
      const dialogue=registry.dialogues.get(npc.dialogue!);expect(dialogue).toBeDefined();
      if(!npc.shop){expect(dialogue!.nodes.some(node=>node.mode==='shop')).toBe(false);continue;}
      expect(dialogue?.shop).toBe(npc.shop);
      expect(dialogue?.nodes.find(node=>node.id==='shop')).toMatchObject({mode:'shop',frameId:'frame:shop'});
      const offers=merchantOffers(npc.shop.slice(5));expect(offers.length).toBeGreaterThan(0);
      for(const item of offers){
        const economy=itemEconomyDefinition(item);expect(economy?.buyPriceBronze).not.toBeNull();
        expect(economy!.buyPriceBronze!).toBeGreaterThan(economy!.sellPriceBronze);
      }
    }
    const smithOffers=merchantOffers('willow_smith');
    // Smithing supplies (recipe recosting, Craft-D2): the interim peaceful source for coal and tin ore.
    const smithSupplies=['coal','tin_ore'];
    // The two tools for locks and the book about them (Systems/Town Law).
    const smithPicks=['hook_pick','locks_plans','tension_iron'];
    const smithBook='trade_book_first_things_in_metal';
    expect(smithOffers).toContain(smithBook);
    const smithGear=smithOffers.filter(item=>item!==smithBook&&!item.endsWith('_plan')&&!smithSupplies.includes(item)&&!smithPicks.includes(item));
    expect(smithOffers).toHaveLength(46);
    expect(smithOffers.filter(item=>smithPicks.includes(item)).sort()).toEqual(smithPicks);
    const empty={hotbar:{id:'hotbar',capacity:3,slots:[null,null,null]},backpack:{id:'backpack',capacity:0,slots:[]}};
    const bought=planMerchantPurchase(empty,smithPicks.map(itemKind=>({itemKind,quantity:1})),smithOffers);
    expect(bought).toMatchObject({ok:true,totalBronze:BigInt(smithPicks.reduce((sum,item)=>sum+itemEconomyDefinition(item)!.buyPriceBronze!,0))});
    for(const item of smithPicks)expect(runtimeItemPurchaseRequirement(registry,item)).toBeNull();
    expect(smithOffers.filter(item=>smithSupplies.includes(item)).sort()).toEqual(smithSupplies);
    expect(smithGear).toHaveLength(8);
    expect(smithGear.every(item=>item.startsWith('hearth_common_'))).toBe(true);
    for(const rarity of ['common','uncommon','rare','epic'])
      expect(smithOffers.filter(item=>item.startsWith(`hearth_${rarity}_`)&&item.endsWith('_plan'))).toHaveLength(8);
    expect(merchantOffers('willow_cook')).toContain('salt'); // For dough (Farm-D5); an ingredient, not one of her meals.
    const cookbook='trade_book_the_long_table';
    expect(merchantOffers('willow_cook')).toContain(cookbook);
    expect(itemEconomyDefinition(cookbook)?.sellPriceBronze).toBe(0);
    for(const item of merchantOffers('willow_cook').filter(item=>item!=='salt'&&item!==cookbook)){
      const economy=itemEconomyDefinition(item)!;expect(economy.buyPriceBronze).toBe(economy.sellPriceBronze*2);
    }
  });
});
