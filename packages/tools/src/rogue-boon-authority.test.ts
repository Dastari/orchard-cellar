import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';

const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');

describe('authored Delve boon source authority',()=>{
  it('keeps the boon catalog out of runtime source and threads active registries through every consumer',()=>{
    const sim=read('../../sim/src/roguelike.ts'),world=read('../../world/src/index.ts');
    const client=read('../../client/src/overworld-main.ts'),ui=read('../../ui/src/roguelike-ui.ts');
    const retained=read('../../ui/src/game-host/overlays.ts');
    const production=[sim,world,client,ui,retained].join('\n');
    expect(production).not.toContain('ROGUE_UPGRADES');
    expect(production).not.toMatch(/['"](?:keen_edge|fletchers_eye|quick_hands|fleet_foot|lucky_strike|iron_heart|field_dressing|heavy_blows)['"]/u);
    expect(world).toContain('generateRogueUpgradeOffers(run.seed, run.roomNumber, kind,contentRegistry(ctx))');
    expect(world).toContain('rogueUpgradeDefinition(contentRegistry(ctx),offer.upgradeId)');
    const choose=world.slice(world.indexOf('export const chooseRogueReward ='),world.indexOf('export const skipRogueReward ='));
    expect(choose.indexOf('rogueUpgradeDefinition(contentRegistry(ctx),offer.upgradeId)'))
      .toBeLessThan(choose.indexOf('ctx.db.rogue_run_upgrade.insert'));
    // One rule for what boons change, so the numbers on the screen are the ones that count.
    expect(world).toContain('rogueUpgradeModifiers(registry, ctx.db.rogue_run_upgrade.by_run.filter(run.id))');
    expect(client).toContain('rogueUpgradeModifiers(snapshot.content.registry, snapshot.rogueRunUpgrades)');
    const update=client.slice(client.indexOf('delveRewards.update('),client.indexOf('canvas.classList.toggle',client.indexOf('delveRewards.update(')));
    expect(update).toContain('offers: delveOffers(snapshot.rogueRewardOffers), registry: snapshot.content.registry');
    expect(retained).toContain('rogueUpgradeDefinition(model.registry, offer.upgradeId)');
    expect(client).not.toContain('drawRogueRewardOverlay(');
    expect(ui).toContain('rogueUpgradeDefinition(registry,offer.upgradeId)');
  });
});
