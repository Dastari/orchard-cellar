import {describe,it,expect} from 'vitest';
import {outdoorSeats,planHearthSeating,planOutdoorSeating,seatCustodyKey,seatCustodyOf} from './hearth-seating.js';
import {bootstrapContentRegistry} from './content/bootstrap-registry.js';
import {placedObjectObstacles} from './object-bounds.js';
import {type HearthFurniturePlacement} from './hearth-furniture-placement.js';
import {HEARTH_FURNITURE_SHAPES} from './hearth-furniture-state.js';
import {TILE_SIZE_FIXED as U,FIXED_UNITS_PER_PIXEL as P} from './state.js';
const collision={width:16,height:16,blocked:new Uint8Array(256),elevations:new Int16Array(256)};
const chair:HearthFurniturePlacement={id:'1',shape:HEARTH_FURNITURE_SHAPES.furniture_rustic_chair!,tileX:7,tileY:7};
const input={seat:chair,furniture:[chair],collision,actor:{x:7.5*U,y:9*U},occupants:[],seatOccupied:false};
describe('furniture seating admission geometry',()=>{
  it.each(Object.values(HEARTH_FURNITURE_SHAPES).filter(shape=>shape.seatPoseOffsetPixels!==undefined).map(shape=>shape.id))('%s admits an unobstructed approach and safe stand destination',kind=>{
    const seat={...chair,shape:HEARTH_FURNITURE_SHAPES[kind]!};
    const plan=planHearthSeating({...input,seat,furniture:[seat]});
    expect(plan.failure).toBeNull();
    if(plan.failure===null){expect(plan.facing).toBe('down');expect(plan.stand.y).toBeGreaterThan(plan.seated.y);}
  });
  it('rejects another occupant and non-seat furniture before snapping',()=>{
    expect(planHearthSeating({...input,seatOccupied:true}).failure).toBe('seat_occupied');
    expect(planHearthSeating({...input,seat:{...chair,shape:HEARTH_FURNITURE_SHAPES.furniture_rustic_dining_table!}}).failure).toBe('not_a_seat');
    expect(planHearthSeating({...input,occupants:[{x:7.5*U,y:8*U+6*P}]}).failure).toBe('seat_blocked');
  });
  it('cannot snap through walls or other furniture',()=>{
    const blocked=collision.blocked.slice();blocked[8*16+7] = 1;
    expect(planHearthSeating({...input,collision:{...collision,blocked}}).failure).toBe('seat_blocked');
    const table={...chair,id:'2',shape:HEARTH_FURNITURE_SHAPES.furniture_rustic_dining_table!,tileY:8};
    expect(planHearthSeating({...input,furniture:[chair,table]}).failure).toBe('seat_blocked');
    expect(planHearthSeating({...input,actor:{x:0,y:0}}).failure).toBe('seat_out_of_reach');
  });
  it('refuses a seat without a clear full-body standing destination',()=>{
    const blocked=new Uint8Array(256).fill(1);blocked[7*16+7] = 0;
    expect(planHearthSeating({...input,actor:{x:7.5*U,y:8*U+6*P},collision:{...collision,blocked}}).failure).toBe('stand_blocked');
  });
  it('finds a different stand destination if the southern spot becomes occupied',()=>{
    const first=planHearthSeating(input);expect(first.failure).toBeNull();
    if(first.failure!==null)return;
    const plan=planHearthSeating({...input,actor:first.seated,occupants:[first.stand]});
    expect(plan.failure).toBeNull();if(plan.failure===null)expect(plan.stand).not.toEqual(first.stand);
  });
});

describe('sitting on a bench in the garden',()=>{
  const registry=bootstrapContentRegistry(),definition=registry.objects.get('object:garden_bench')!,seats=outdoorSeats(definition,7,7);
  const bench=placedObjectObstacles(registry,[{kind:'garden_bench',definitionId:'object:garden_bench',tileX:7,tileY:7,open:false}]).flat();
  const ask={seats,bench,collision,taken:new Set<number>(),actor:{x:7*U,y:9*U},occupants:[] as {x:number;y:number}[]};
  it('has two places side by side, on the bench and before its back',()=>{
    expect(seats.map(({place,x,y,footY})=>({place,x,y,footY}))).toEqual([{place:0,x:112,y:138,footY:128},{place:1,x:128,y:138,footY:128}]);
    expect(outdoorSeats(registry.objects.get('object:garden_urn'),7,7)).toEqual([]);
    expect(outdoorSeats({...definition,retired:true},7,7)).toEqual([]);
  });
  it('gives the nearer free place, then the other, then none',()=>{
    expect(planOutdoorSeating(ask)).toMatchObject({failure:null,place:0,facing:'down',seated:seats[0]!.seated});
    expect(planOutdoorSeating({...ask,actor:{x:8.5*U,y:9*U}})).toMatchObject({failure:null,place:1});
    expect(planOutdoorSeating({...ask,taken:new Set([0]),occupants:[seats[0]!.seated]})).toMatchObject({failure:null,place:1,seated:seats[1]!.seated});
    expect(planOutdoorSeating({...ask,taken:new Set([0,1])}).failure).toBe('seat_occupied');
    expect(planOutdoorSeating({...ask,seats:[]}).failure).toBe('not_a_seat');
    expect(planOutdoorSeating({...ask,actor:{x:0,y:0}}).failure).toBe('seat_out_of_reach');
  });
  it('one gets up on free ground beside the bench',()=>{
    const plan=planOutdoorSeating({...ask,actor:seats[0]!.seated,taken:new Set([1]),occupants:[seats[1]!.seated]});
    expect(plan.failure).toBeNull();
    if(plan.failure===null)expect(plan.stand.y).toBeGreaterThan(seats[0]!.seated.y);
  });
  it('keeps the place in the number of the seat, and the first place is the thing itself',()=>{
    expect(seatCustodyKey(41n,0)).toBe(41n);
    for(const place of [0,1,2,3])expect(seatCustodyOf(seatCustodyKey(987654321n,place))).toEqual({placeableId:987654321n,place});
    expect(seatCustodyKey((1n<<62n)-1n,3)).toBeLessThan(1n<<64n);
  });
});
