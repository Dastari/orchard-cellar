import {describe,it,expect} from 'vitest';
import {AUTHORITY_HZ,bootstrapContentRegistry,FIXED_UNITS_PER_PIXEL as P} from '@orchard/sim';
import {facedHearthSeat,hearthSeatedFrame,isSeat,outdoorSeatOfPlayer,seatHasRoom,seatedFurnitureForPlayer} from './hearth-seating.js';
const registry=bootstrapContentRegistry();
const row={id:1n,kind:'furniture_townhouse_loveseat',definitionId:'object:furniture_townhouse_loveseat',tileX:7,tileY:7,spaceId:2,stateJson:'{}'};
const player={actionKind:'sitting',spaceId:2,x:128*P,y:134*P};
describe('authoritative seated presentation',()=>{
  it('matches the even-width seat anchor, never predicted nearby positions',()=>{
    expect(seatedFurnitureForPlayer(player,[row],registry)?.row.id).toBe(1n);
    expect(seatedFurnitureForPlayer({...player,x:player.x+1},[row],registry)).toBeNull();
    expect(seatedFurnitureForPlayer({...player,actionKind:'none'},[row],registry)).toBeNull();
    expect(seatedFurnitureForPlayer({...player,spaceId:3},[row],registry)).toBeNull();
  });
  it('does not render through missing, carried, malformed or redefined parents',()=>{
    expect(seatedFurnitureForPlayer(player,[],registry)).toBeNull();
    for(const changed of [{...row,carriedBy:'other'},{...row,stateJson:'{'},{...row,definitionId:'object:missing'}])
      expect(seatedFurnitureForPlayer(player,[changed],registry)).toBeNull();
  });
  it('targets both seat columns even when a floor rug precedes the seat',()=>{
    const rug={...row,id:2n,kind:'furniture_rustic_woven_rug',definitionId:'object:furniture_rustic_woven_rug'};
    for(const tileX of [7,8])expect(facedHearthSeat([rug,row],registry,2,{tileX,tileY:7})?.id).toBe(1n);
    expect(facedHearthSeat([rug,row],registry,3,{tileX:7,tileY:7})).toBeNull();
    expect(facedHearthSeat([rug,row],registry,2,{tileX:6,tileY:7})).toBeNull();
  });
  it('uses the reviewed two-frame two-fps cadence and respects reduced motion',()=>{
    expect(hearthSeatedFrame(100,100n)).toBe(0);
    expect(hearthSeatedFrame(100+AUTHORITY_HZ/2,100n)).toBe(1);
    expect(hearthSeatedFrame(100+AUTHORITY_HZ,100n)).toBe(0);
    expect(hearthSeatedFrame(90,100n)).toBe(0);
    expect(hearthSeatedFrame(100+AUTHORITY_HZ/2,100n,true)).toBe(0);
  });
});

describe('a bench in the garden',()=>{
  const bench={id:3n,kind:'garden_bench',definitionId:'object:garden_bench',tileX:7,tileY:7,spaceId:9,stateJson:'{}'};
  const sitter={actionKind:'sitting',spaceId:9,x:112*P,y:134*P};
  it('is a seat over its whole width, and an urn is none',()=>{
    for(const tileX of [6,7,8])expect(facedHearthSeat([bench],registry,9,{tileX,tileY:7})?.id).toBe(3n);
    expect(facedHearthSeat([bench],registry,9,{tileX:9,tileY:7})).toBeNull();
    expect(isSeat(registry,bench)).toBe(true);expect(isSeat(registry,row)).toBe(true);
    expect(isSeat(registry,{...bench,kind:'garden_urn',definitionId:'object:garden_urn'})).toBe(false);
  });
  it('draws the sitter on the half the server gave, never by a near position',()=>{
    expect(outdoorSeatOfPlayer(sitter,[bench],registry)).toMatchObject({place:0,x:112,footY:128});
    expect(outdoorSeatOfPlayer({...sitter,x:128*P},[bench],registry)).toMatchObject({place:1,x:128});
    for(const other of [{...sitter,x:sitter.x+1},{...sitter,actionKind:'none'},{...sitter,spaceId:8}])expect(outdoorSeatOfPlayer(other,[bench],registry)).toBeNull();
    expect(outdoorSeatOfPlayer(sitter,[],registry)).toBeNull();
  });
  it('has room until both halves are taken; a chair has one place, an urn none',()=>{
    const other={...sitter,x:128*P},passer={...sitter,actionKind:'none'};
    expect(seatHasRoom(registry,bench,[])).toBe(true);expect(seatHasRoom(registry,bench,[sitter,passer])).toBe(true);expect(seatHasRoom(registry,bench,[sitter,other])).toBe(false);
    expect(seatHasRoom(registry,row,[])).toBe(true);expect(seatHasRoom(registry,row,[player])).toBe(false);
    expect(seatHasRoom(registry,{...bench,kind:'garden_urn',definitionId:'object:garden_urn'},[])).toBe(false);
  });
});
