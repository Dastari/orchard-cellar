import { gameplayPainterAuditSource } from '../../../lifecycle-authoring/src/gameplay-painter-audit.test-support.js';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const worldSource = readFileSync(new URL('../index.ts', import.meta.url), 'utf8');
const clientSource = gameplayPainterAuditSource();
const connectionSource = readFileSync(
  new URL('../../../client/src/net/overworld-connection.ts', import.meta.url),
  'utf8',
);

function between(source: string, startAnchor: string, endAnchor: string): string {
  const start = source.indexOf(startAnchor);
  const end = source.indexOf(endAnchor, start + startAnchor.length);
  expect(start, startAnchor).toBeGreaterThanOrEqual(0);
  expect(end, endAnchor).toBeGreaterThan(start);
  return source.slice(start, end);
}

describe('authored seed lifecycle authority', () => {
  it('keeps planting behind a complete authority preflight and atomic effect batch', () => {
    const writer = between(worldSource, 'function worldBehaviourEffectWriter(', '\nfunction applyWorldBehaviourEffects(');
    const preflightEnd = writer.indexOf('return createBehaviourEffectWriter({');
    const plantValidate = between(writer, "if (kind === 'plantSeed')", "if (kind === 'farmTool')");
    expect(writer.indexOf("if (kind === 'plantSeed')")).toBeLessThan(preflightEnd);
    expect(plantValidate).toContain("throw new SenderError('hands_occupied')");
    expect(plantValidate).toContain('checkSpaceLandAction(contentRegistry(ctx), {');
    expect(plantValidate).toContain("action: 'plant',");
    expect(plantValidate).toContain('if (!plantDecision.allowed) throw new SenderError(plantDecision.code)');
    expect(plantValidate).toContain("mutableFarmTileAuthorized(ctx, position, tileX, tileY, 'plant')");
    expect(plantValidate).toContain("throw new SenderError('mounted_action_forbidden')");
    expect(plantValidate).toContain('3 * TILE_SIZE_FIXED');
    expect(plantValidate).toContain("throw new SenderError('not_tilled')");
    expect(plantValidate).toContain("throw new SenderError('crop_occupies_tile')");
    expect(plantValidate).toContain('runtimeCropDefinitionForSeed(contentRegistry(ctx), selected.itemKind)');
    expect(plantValidate).not.toContain('ctx.db.world_crop.insert');
    expect(plantValidate).not.toContain('ctx.db.world_resource.insert');
    expect(writer).toContain('plannedSelectedConsumption !== 1');
    expect(writer).toContain('cropStoredKindForSeed(planned.seedItemKind, definition)');
    expect(writer).toContain("definition.harvestItemKind");
    expect(writer).toContain("'crops_planted', 1n");
    expect(writer).toContain("runtimeActivityExperience(contentRegistry(ctx), 'plant_seed')");
  });

  it('retires the mixed plant/harvest reducer while preserving harvest as its own action', () => {
    expect(worldSource).not.toContain('export const useCropTile =');
    const harvest = between(worldSource, 'export const harvestCropTile =', '\nexport const tendTree =');
    expect(harvest).toContain("throw new SenderError('crop_not_found')");
    expect(harvest).not.toContain('runtimeCropDefinitionForSeed');
    expect(connectionSource).not.toContain('useCropTile(');
    expect(connectionSource).toContain('harvestCropTile(');
  });

  it('dispatches seed keyboard and pointer planting through generic useSelected place', () => {
    expect(clientSource).not.toContain('network.useCropTile(');
    expect(clientSource.match(/network\.useSelected\('place', \{ tileX: .*tileY:/gu)?.length ?? 0)
      .toBeGreaterThanOrEqual(2);
    expect(clientSource).toContain('network.harvestCropTile(target.crop.tileX, target.crop.tileY)');
    expect(clientSource).toContain(': network.harvestCropTile(farmTarget.tileX, farmTarget.tileY)');
    expect(clientSource).toContain("(appearance?.sprite?.asset ?? definition.assetKey).slice('crop_cf_'.length)");
  });
});
