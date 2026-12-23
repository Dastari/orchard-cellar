import type { SupportedContentDefinition } from '@orchard/sim';
import type { DefinitionDiff } from '../items/contracts.js';

const PARTS: readonly (readonly [RegExp, string])[] = [[/[.]talks|^offer(?!When)/u, 'what people say'], [/[.]goals/u, 'goals'], [/reward|chooseOne/u, 'rewards'], [/[.]lines/u, 'ways on'], [/onStart|onEnter|onAbandon|effects|moments/u, 'what happens'], [/^title|summary|[.]title|[.]text/u, 'words'], [/^giver|prerequisites|offerWhen/u, 'who asks, and when']];
/** What a change does to a quest, in a line: "2 stages, was 1" or "Goals, rewards". */
export function questChangeWords(diff: DefinitionDiff): string {
  const { before: was, after: now } = diff; if (was?.kind === 'quest' && now?.kind === 'quest' && was.stages.length !== now.stages.length) return `${now.stages.length} ${now.stages.length === 1 ? 'stage' : 'stages'}, was ${was.stages.length}`;
  const words = new Set(diff.changedPaths.map(path => PARTS.find(([part]) => part.test(path.replace(/^\$[.]?/u, '')))?.[1] ?? 'other facts')), said = [...words].join(', '); return `${said[0]!.toUpperCase()}${said.slice(1)}`;
}

type Parts = Readonly<Record<string, unknown>>;
const parts = (value: unknown): value is Parts => typeof value === 'object' && value !== null && !Array.isArray(value), named = (value: unknown): value is readonly { readonly id: string }[] => Array.isArray(value) && value.every(entry => parts(entry) && typeof entry['id'] === 'string');
function join(base: unknown, mine: unknown, now: unknown): unknown {
  if (mine === base || base === now) return mine === base ? now : mine;
  if (parts(base) && parts(mine) && parts(now)) return Object.fromEntries([...new Set([...Object.keys(mine), ...Object.keys(now)])].map(key => [key, join(base[key], mine[key], now[key])] as const).filter(([, value]) => value !== undefined));
  if (named(base) && named(mine) && named(now)) { const old = new Map(base.map(entry => [entry.id, entry])), here = new Map(now.map(entry => [entry.id, entry])), kept = new Set(mine.map(({ id }) => id));
    return [...mine.flatMap(entry => here.has(entry.id) ? [join(old.get(entry.id), entry, here.get(entry.id))] : old.has(entry.id) ? [] : [entry]), ...now.filter(({ id }) => !old.has(id) && !kept.has(id))]; }
  return mine;
}
/** A change that was made to an older reading of the draft, laid on what the draft says now: words that were typed in between stay.
 * Where both changed the same fact, this change wins. */
export const onto = <T extends SupportedContentDefinition>(base: T, mine: T, now: SupportedContentDefinition | undefined): T => now === undefined || now === base ? mine : join(base, mine, now) as T;
