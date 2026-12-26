import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, type ContentRegistry, type SpaceContentDefinition } from '@orchard/sim';
import { authoredSpacePortalPrompt, type RuntimeSpacePortalReference } from './portal-interaction.js';

// Read through the registry, as the game does: it puts the people's names into the texts.
const authoredSpaces: readonly SpaceContentDefinition[] = [...bootstrapContentRegistry().spaces.values()];
const base = {
  spaces: new Map(authoredSpaces.map((space) => [space.id, space])),
} as unknown as ContentRegistry;

function portalRow(kind: string): RuntimeSpacePortalReference {
  const portal = authoredSpaces.flatMap((space) => space.portals ?? [])
    .find((candidate) => candidate.portalKind === kind)!;
  const from = base.spaces.get(portal.fromSpace)!;
  const to = base.spaces.get(portal.toSpace)!;
  return {
    id: Number(portal.runtimeId),
    kind: portal.portalKind,
    fromSpace: from.spaceId,
    fromTileX: portal.fromTileX,
    fromTileY: portal.fromTileY,
    toSpace: to.spaceId,
    toTileX: portal.toTileX,
    toTileY: portal.toTileY,
  };
}

function withSpaces(spaces: ReadonlyMap<string, SpaceContentDefinition>): ContentRegistry {
  return { ...base, spaces };
}

describe('authored space portal prompts', () => {
  it('preserves the canonical authored tent threshold wording', () => {
    expect(authoredSpacePortalPrompt(base, portalRow('marlow_tent_enter')))
      .toEqual({ authored: true, prompt: "Enter Marlow's Tent" });
    expect(authoredSpacePortalPrompt(base, portalRow('marlow_tent_exit')))
      .toEqual({ authored: true, prompt: "Leave Marlow's Tent" });
  });

  it('follows arbitrary portal kinds and renamed space definition ids', () => {
    const island = base.spaces.get('space:island')!;
    const tent = base.spaces.get('space:marlow_tent')!;
    const renamedIslandId = 'space:renamed_shore' as const;
    const renamedTentId = 'space:renamed_shelter' as const;
    const renamedPortalKind = 'cross_the_canvas_threshold';
    const renamedIsland: SpaceContentDefinition = {
      ...island,
      id: renamedIslandId,
      portals: island.portals?.map((portal) => ({
        ...portal,
        portalKind: renamedPortalKind,
        fromSpace: portal.fromSpace === island.id ? renamedIslandId : renamedTentId,
        toSpace: portal.toSpace === island.id ? renamedIslandId : renamedTentId,
      })),
    };
    const renamedTent: SpaceContentDefinition = { ...tent, id: renamedTentId };
    const spaces = new Map(base.spaces);
    spaces.delete(island.id);
    spaces.delete(tent.id);
    spaces.set(renamedIsland.id, renamedIsland);
    spaces.set(renamedTent.id, renamedTent);
    const row = { ...portalRow('marlow_tent_enter'), kind: renamedPortalKind };

    expect(authoredSpacePortalPrompt(withSpaces(spaces), row))
      .toEqual({ authored: true, prompt: "Enter Marlow's Tent" });
  });

  it('fails closed for missing, retired, ambiguous, or stale endpoint content', () => {
    const row = portalRow('marlow_tent_enter');
    const tent = base.spaces.get('space:marlow_tent')!;

    const missing = new Map(base.spaces);
    missing.delete(tent.id);
    expect(authoredSpacePortalPrompt(withSpaces(missing), row))
      .toEqual({ authored: true, prompt: null });

    const retired = new Map(base.spaces);
    retired.set(tent.id, { ...tent, retired: true });
    expect(authoredSpacePortalPrompt(withSpaces(retired), row))
      .toEqual({ authored: true, prompt: null });

    const ambiguous = new Map(base.spaces);
    ambiguous.set('space:duplicate_tent', { ...tent, id: 'space:duplicate_tent' });
    expect(authoredSpacePortalPrompt(withSpaces(ambiguous), row))
      .toEqual({ authored: true, prompt: null });

    expect(authoredSpacePortalPrompt(base, { ...row, toTileX: row.toTileX + 1 }))
      .toEqual({ authored: true, prompt: null });
    expect(authoredSpacePortalPrompt(base, { ...row, kind: 'stale_kind' }))
      .toEqual({ authored: true, prompt: null });
    expect(authoredSpacePortalPrompt(base, { ...row, id: 123 }))
      .toEqual({ authored: false, prompt: null });
  });
});


it('labels every village building entrance and exit from its active authored name',()=>{
  const interiors=authoredSpaces.filter(space=>space.id.startsWith('space:willow_'));
  // Nineteen houses of the village, and the watch room.
  expect(interiors).toHaveLength(20);
  for(const interior of interiors){
    for(const portal of interior.portals??[]){
      const entering=portal.toSpace===interior.id;
      expect(authoredSpacePortalPrompt(base,portalRow(portal.portalKind))).toEqual({
        authored:true,prompt:`${entering?'Enter':'Leave'} ${interior.name}`,
      });
    }
  }
});

it('shows the cliff approach and underground return without accepting stale landings', () => {
  const enter = portalRow('hearth_lobby_enter');
  const leave = portalRow('hearth_lobby_exit');
  expect(authoredSpacePortalPrompt(base, enter)).toEqual({ authored: true, prompt: 'Enter Cliffside Delve Lobby' });
  expect(authoredSpacePortalPrompt(base, leave)).toEqual({ authored: true, prompt: 'Leave Cliffside Delve Lobby' });
  expect(authoredSpacePortalPrompt(base, { ...leave, toTileY: leave.toTileY - 1 }).prompt).toBeNull();
});

it('names the floor a stair leads to', () => {
  expect(authoredSpacePortalPrompt(base, portalRow('mage_tower_enter'))).toEqual({ authored: true, prompt: 'Enter Mage Tower, Ground Floor' });
  expect(authoredSpacePortalPrompt(base, portalRow('mage_tower_exit'))).toEqual({ authored: true, prompt: 'Leave Mage Tower, Ground Floor' });
  expect(authoredSpacePortalPrompt(base, portalRow('mage_tower_ground_up'))).toEqual({ authored: true, prompt: 'Go to Mage Tower, First Floor' });
  expect(authoredSpacePortalPrompt(base, portalRow('mage_tower_first_down'))).toEqual({ authored: true, prompt: 'Go to Mage Tower, Ground Floor' });
});

it("labels the Farmers' Union entrance and exit", () => {
  expect(authoredSpacePortalPrompt(base, portalRow('farmers_union_enter')))
    .toEqual({ authored: true, prompt: "Enter The Farmers' Union" });
  expect(authoredSpacePortalPrompt(base, portalRow('farmers_union_exit')))
    .toEqual({ authored: true, prompt: "Leave The Farmers' Union" });
});

it('labels both sides of the door of the sunken court', () => {
  expect(authoredSpacePortalPrompt(base, portalRow('sunken_court_enter'))).toEqual({ authored: true, prompt: 'Enter Sunken Court' });
  expect(authoredSpacePortalPrompt(base, portalRow('sunken_court_exit'))).toEqual({ authored: true, prompt: 'Leave Sunken Court' });
});

it('labels both sides of the door of the wood lodge', () => {
  expect(authoredSpacePortalPrompt(base, portalRow('wood_lodge_enter'))).toEqual({ authored: true, prompt: 'Enter Wood Lodge' });
  expect(authoredSpacePortalPrompt(base, portalRow('wood_lodge_exit'))).toEqual({ authored: true, prompt: 'Leave Wood Lodge' });
});

it('labels both sides of the door of the old drains', () => {
  expect(authoredSpacePortalPrompt(base, portalRow('old_drains_enter'))).toEqual({ authored: true, prompt: 'Enter Old Drains' });
  expect(authoredSpacePortalPrompt(base, portalRow('old_drains_exit'))).toEqual({ authored: true, prompt: 'Leave Old Drains' });
  expect(authoredSpacePortalPrompt(base, portalRow('old_drains_green_enter'))).toEqual({ authored: true, prompt: 'Enter Old Drains' });
  expect(authoredSpacePortalPrompt(base, portalRow('old_drains_green_exit'))).toEqual({ authored: true, prompt: 'Leave Old Drains' });
});

it('labels both sides of the door of the Ashguard hall', () => {
  expect(authoredSpacePortalPrompt(base, portalRow('ashguard_hall_enter'))).toEqual({ authored: true, prompt: 'Enter Ashguard Hall' });
  expect(authoredSpacePortalPrompt(base, portalRow('ashguard_hall_exit'))).toEqual({ authored: true, prompt: 'Leave Ashguard Hall' });
});

it('labels the country house front door and every doorway between its rooms', () => {
  expect(authoredSpacePortalPrompt(base, portalRow('country_house_enter'))).toEqual({ authored: true, prompt: 'Enter Country House, Entrance Hall' });
  expect(authoredSpacePortalPrompt(base, portalRow('country_house_exit'))).toEqual({ authored: true, prompt: 'Leave Country House, Entrance Hall' });
  expect(authoredSpacePortalPrompt(base, portalRow('country_house_entrance_west'))).toEqual({ authored: true, prompt: 'Go to Country House, Great Hall' });
  expect(authoredSpacePortalPrompt(base, portalRow('country_house_great_hall_east'))).toEqual({ authored: true, prompt: 'Go to Country House, Entrance Hall' });
  expect(authoredSpacePortalPrompt(base, portalRow('country_house_great_hall_north'))).toEqual({ authored: true, prompt: 'Go to Country House, Library' });
  expect(authoredSpacePortalPrompt(base, portalRow('country_house_library_south'))).toEqual({ authored: true, prompt: 'Go to Country House, Great Hall' });
  expect(authoredSpacePortalPrompt(base, portalRow('country_house_entrance_east'))).toEqual({ authored: true, prompt: 'Go to Country House, Dining Room' });
  expect(authoredSpacePortalPrompt(base, portalRow('country_house_dining_west'))).toEqual({ authored: true, prompt: 'Go to Country House, Entrance Hall' });
  expect(authoredSpacePortalPrompt(base, portalRow('country_house_dining_east'))).toEqual({ authored: true, prompt: 'Go to Country House, Music Room' });
  expect(authoredSpacePortalPrompt(base, portalRow('country_house_music_west'))).toEqual({ authored: true, prompt: 'Go to Country House, Dining Room' });
  expect(authoredSpacePortalPrompt(base, portalRow('country_house_music_north'))).toEqual({ authored: true, prompt: 'Go to Country House, Winter Garden' });
  expect(authoredSpacePortalPrompt(base, portalRow('country_house_winter_garden_south'))).toEqual({ authored: true, prompt: 'Go to Country House, Music Room' });
});
