import {describe,expect,it} from 'vitest';
import {CombatRegionPolicy,HEARTH_COMBAT_REGIONS,HEARTH_ENCOUNTERS,HEARTH_ENEMY_PROFILES,
  TOPSIDE_SPACE_ID} from '@orchard/sim';
import {buildHearthArchipelagoContribution} from './hearth-archipelago-authoring.js';

/** This is the island as it was first designed. The Founders' gate, a later change of the map, lifts the Warden's ground from 3 to the yard's 4;
 * `scripts/cinderwake/place.ts` and its test compare his row with that ground. */
const DESIGNED_ELEVATION:Readonly<Record<string,number>>={'cinder-caldera-warden':3};

describe('reviewed Cinderwake encounter sites on the authored map',()=>{
  it('keeps all five operating squares on walkable hostile terrain at their intended plane',()=>{
    const contribution=buildHearthArchipelagoContribution(),policy=new CombatRegionPolicy(HEARTH_COMBAT_REGIONS);
    // Camps that bring their own ground stand on the main island (camp-ground.test.ts).
    const camps=HEARTH_ENCOUNTERS.filter(({ground})=>ground===undefined);expect(camps).toHaveLength(5);
    for(const camp of camps) {
      for(let y=camp.tileY-camp.radiusTiles;y<=camp.tileY+camp.radiusTiles;y++)for(let x=camp.tileX-camp.radiusTiles;x<=camp.tileX+camp.radiusTiles;x++) {
        const cell=contribution.cells[`${x},${y}`];
        expect(cell,`${camp.id}:${x},${y}`).toBeDefined();
        expect(cell!.biome).not.toBe('lava');expect(cell!.surface).not.toBe('water');
        expect(cell!.collision).not.toBe('force_block');expect(cell!.elevation??0).toBe(DESIGNED_ELEVATION[camp.id]??camp.elevation);
        expect(policy.allowsHostileDamage({spaceId:TOPSIDE_SPACE_ID,tileX:x,tileY:y})).toBe(true);
      }
      for(const member of camp.members) {
        expect(Math.abs(member.tileX-camp.tileX)).toBeLessThanOrEqual(camp.radiusTiles);
        expect(Math.abs(member.tileY-camp.tileY)).toBeLessThanOrEqual(camp.radiusTiles);
        expect(HEARTH_ENEMY_PROFILES[member.kind]!.health).toBeGreaterThan(0);
      }
    }
  });
});
