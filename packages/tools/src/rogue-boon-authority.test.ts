import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';

const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');

describe('authored Delve boon source authority',()=>{
  it('keeps the boon catalog out of runtime source and threads active registries through every consumer',()=>{
    const sim=read('../../sim/src/roguelike.ts'),world=read('../../world/src/index.ts');
    const client=read('../../client/src/overworld-main.ts');
    const kit=['stage','model','choice','card','run'].map(name=>read(`../../ui/src/kit/delve/${name}.ts`)).join('\n');
    const production=[sim,world,client,kit].join('\n');
    expect(production).not.toContain('ROGUE_UPGRADES');
    expect(production).not.toMatch(/['"](?:keen_edge|fletchers_eye|quick_hands|fleet_foot|lucky_strike|iron_heart|field_dressing|heavy_blows)['"]/u);
    expect(world).toContain('generateRogueUpgradeOffers(offerSeed, run.roomNumber, kind, contentRegistry(ctx))');
    expect(world).toContain('rogueUpgradeDefinition(contentRegistry(ctx),offer.upgradeId)');
    const choose=world.slice(world.indexOf('export const chooseRogueReward ='),world.indexOf('export const skipRogueReward ='));
    expect(choose.indexOf('rogueUpgradeDefinition(contentRegistry(ctx),offer.upgradeId)'))
      .toBeLessThan(choose.indexOf('ctx.db.rogue_run_upgrade.insert'));
    // One rule for what boons change, so the numbers on the screen are the ones that count.
    expect(world).toContain('rogueUpgradeModifiers(registry, ctx.db.rogue_run_upgrade.by_run.filter(run.id))');
    expect(client).toContain('rogueUpgradeModifiers(snapshot.content.registry, snapshot.rogueRunUpgrades)');
    // The Delve's screens get the live rows and the active registry, and never a catalog of their own.
    const model=client.slice(client.indexOf('function delveModel('),client.indexOf('function enterRogueDoor('));
    expect(model).toContain('snapshot.rogueRewardOffers');
    expect(model).toContain('{ registry } = snapshot.content');
    expect(client).toContain('delve.update(delveModel(snapshot');
    expect(kit).toContain('rogueUpgradeDefinition(registry, offer.upgradeId)');
  });
});
