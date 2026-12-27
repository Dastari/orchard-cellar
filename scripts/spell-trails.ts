import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { bootstrapContentRegistry, parseSpellTrailSecret, spellTrailSecretIssues, type SpellTrailSecretDefinition } from '@orchard/sim';
import { privateFolder } from './quest-letters.js';

/** Only the release process and the world see the places and margin notes. Check the complete set
 * before publishing the public rows. Never print the contents of a private file in a release log. */
export async function spellTrailsBeside(quests: string | undefined): Promise<readonly SpellTrailSecretDefinition[]> {
  const registry = bootstrapContentRegistry();
  const required = new Set([...registry.spellTrails.values()].filter(row => !row.retired).map(row => row.id));
  if (required.size === 0) return [];
  if (!quests) throw new Error('spell_trails_missing: set QUEST_LETTERS_DIR');
  const dir = await privateFolder(join(dirname(await privateFolder(quests)), 'spell-trails'));
  const trails: SpellTrailSecretDefinition[] = [];
  for (const name of (await readdir(dir)).filter(file => file.endsWith('.json')).sort()) {
    let secret: SpellTrailSecretDefinition;
    try { secret = parseSpellTrailSecret(JSON.parse(await readFile(join(dir, name), 'utf8'))); }
    catch { throw new Error('spell_trail_unreadable'); }
    const row = registry.spellTrails.get(secret.trailId);
    if (!row || !required.delete(row.id) || spellTrailSecretIssues(secret, row, registry).length) throw new Error('spell_trail_invalid');
    const drops = new Set(secret.spots.map(spot => spot.item));
    if (row.pages.some(page => (page.halves ?? [page.fadedItem ?? page.sealedItem ?? page.item]).some(item => !drops.has(item)))) {
      throw new Error('spell_trail_incomplete');
    }
    trails.push(secret);
  }
  if (required.size) throw new Error('spell_trails_missing');
  return trails;
}

interface StoredTrail {
  readonly trailId: string;
  readonly minSelfFound: number;
  readonly pageHintsJson: string;
  readonly spotsJson: string;
}

/** Compare only the trails just sent. Older Studio drafts can coexist with the release. */
export function assertSpellTrailsKept(trails: readonly SpellTrailSecretDefinition[], stored: Iterable<StoredTrail>): void {
  const byId = new Map(Array.from(stored, row => [row.trailId, row]));
  for (const trail of trails) {
    const row = byId.get(trail.trailId);
    if (!row || row.minSelfFound !== (trail.minSelfFound ?? 0)
      || row.pageHintsJson !== JSON.stringify(trail.pageHints) || row.spotsJson !== JSON.stringify(trail.spots)) {
      throw new Error('content_release_spell_trail_mismatch');
    }
  }
}
