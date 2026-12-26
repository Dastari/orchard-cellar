import { bootstrapContentRows, buildContentRegistry } from '@orchard/sim';
import { actorPose, outfitLook, WardrobeArt, type ActorMotion } from '@orchard/ui/wardrobe';
import { repositoryWardrobe } from '@orchard/ui/wardrobe/testing';
import { expect, it } from 'vitest';
import { personLife } from './gameplay-people-life.js';

const wardrobe = await new WardrobeArt(await repositoryWardrobe()).load();
const { registry } = buildContentRegistry(bootstrapContentRows());
const people = [...registry.npcs.values(), ...registry.enemies.values()].filter(person => person.outfit !== undefined);

it('everybody with a look of their own wears pieces that are drawn', () => {
  expect(people.length).toBeGreaterThanOrEqual(27);
  for (const { id, outfit } of people) {
    for (const worn of Object.values(outfit!.wears ?? {})) expect(wardrobe.pieces[worn!.piece], `${id}: ${worn!.piece}`).toBeDefined();
    if (outfit!.holds) expect(wardrobe.held[outfit!.holds.piece], `${id}: ${outfit!.holds.piece}`).toBeDefined();
  }
});
it('everybody can stand, walk, sit and lie to every side', () => {
  const motions: Omit<ActorMotion, 'facing'>[] = [{ moving: false, frame: 0 }, { moving: true, frame: 1 }, { moving: true, frame: 4 }, { moving: false, frame: 0, task: 'sit' }, { moving: false, frame: 0, task: 'lie' }];
  for (const { id, outfit } of people) for (const facing of ['up', 'down', 'left', 'right'] as const) for (const motion of motions)
    expect(actorPose(outfitLook(outfit!), { facing, ...motion }, wardrobe), `${id} ${facing} ${motion.task ?? motion.moving}`).not.toBeNull();
});
it('everybody who has work does it with drawn moves, and with a tool that is drawn', () => {
  const working = [...registry.npcs.values()].filter(npc => npc.work !== undefined); expect(working.length).toBeGreaterThanOrEqual(12);
  for (const npc of working) {
    if (npc.work!.tool) expect(wardrobe.held[npc.work!.tool.piece], `${npc.id}: ${npc.work!.tool.piece}`).toBeDefined();
    for (const facing of ['up', 'down', 'left', 'right'] as const) for (const clock of [0, 400, 900, 1700]) {
      // The world says `work` of people with rounds, and `working` of whoever lives in a house.
      const life = personLife(npc, { activity: npc.rounds === undefined ? 'working' : 'work', facing, moving: false, clock }, wardrobe)!;
      expect(actorPose(life.look, life.frame.motion, wardrobe), `${npc.id} ${facing} ${clock}`).not.toBeNull();
    }
  }
});
