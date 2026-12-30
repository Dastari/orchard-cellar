import { contentDefinitionRowsHash } from '@orchard/sim';
import type { SubscriptionHandle } from '@orchard/world-bindings';
import { CONTENT_SCOPES } from '../../../sim/src/studio-scopes.js';
import { resolveStudioScopes, type StudioScope } from '../shell/access.js';
import type { StudioConnectionView } from '../shell/studio-connection.js';
import { StudioQuestLetters } from '../tools/narrative/letters.js';
import type { GameMapFrame } from '../tools/paint/app.js';
import type { LiveGame } from './map-live.js';

type Catalogue = Required<Pick<StudioConnectionView, 'contentHead' | 'contentDefinitions' | 'contentRevisions'>>;
/** Every right that some page of the game needs. Rights over players and members have no page here. */
const tools: readonly StudioScope[] = [...new Set<StudioScope>(['map', ...CONTENT_SCOPES])];

/** The game already has membership, the head and every runtime definition. Only the
 * caller's scope overrides and revision history are missing. Borrow them for this visit. */
export async function openAuthoring(game: LiveGame, drafts: GameMapFrame['drafts'], changed: () => void = () => undefined) {
  const { connection } = game;
  let failed = false;
  const handle = await new Promise<SubscriptionHandle>((resolve, reject) => {
    const subscription = connection.subscriptionBuilder()
      .onApplied(() => resolve(subscription))
      .onError(() => { failed = true; reject(new Error('authoring_subscription_failed')); })
      // Typed queries carry an SDK-local symbol that cannot cross the two builds.
      .subscribe(['SELECT * FROM own_studio_scope_grants', 'SELECT * FROM own_content_revisions']);
  });
  let closed = false;
  const close = () => {
    if (!closed && handle.isActive()) handle.unsubscribe();
    closed = true;
  };
  // Whoever changed something is mostly not in the world now, so their names are asked for by themselves.
  const asked = new Set<string>(), names: SubscriptionHandle[] = [];
  const nameOf = (actor: string): string | null => {
    if (actor === connection.identity?.toHexString()) return 'you';
    for (const row of connection.db.playerPublic.iter()) if (row.identity.toHexString() === actor) return row.displayName?.trim() || null;
    if (!closed && asked.size < 24 && /^[0-9a-f]{64}$/u.test(actor) && !asked.has(actor)) {
      asked.add(actor); names.push(connection.subscriptionBuilder().onApplied(changed).onError(() => undefined).subscribe([`SELECT * FROM player_public WHERE identity = 0x${actor}`]));
    }
    return null;
  };
  const closeAll = () => { for (const name of names) if (name.isActive()) name.unsubscribe(); close(); };
  try {
    return { ...authoring(game, drafts, changed), nameOf, close: closeAll, failed: () => failed };
  } catch (error) { close(); throw error; }
}

function freezeRows<T>(rows: readonly T[]): readonly T[] {
  const frozen = Object.isFrozen(rows) ? rows : Object.freeze([...rows]);
  for (const row of frozen) if (!Object.isFrozen(row)) Object.freeze(row);
  return frozen;
}

function authoring(game: LiveGame, drafts: GameMapFrame['drafts'], changed: () => void) {
  const { db } = game.connection;
  function rights() {
    const member = [...db.ownMembership.iter()][0];
    if (!member || member.role !== game.role || !game.current()) return [];
    return resolveStudioScopes(member, null, null, [...db.ownStudioScopeGrants.iter()]).filter(scope => tools.includes(scope));
  }
  const scopes = rights();
  if (!scopes.includes('map')) throw new Error('map_access_required');
  const valid = () => rights().join() === scopes.join();
  let catalogue: Catalogue | undefined, sent: { readonly hash: string; readonly rows: Catalogue['contentDefinitions'] } | undefined;
  // The words of quests come later, and only for somebody who may write them. They stay in memory.
  const letters = scopes.includes('narrative') ? new StudioQuestLetters(seals => game.connection.procedures.readQuestLetters({ seals }), () => {
    const opened = catalogue && sent && letters!.open({ ...catalogue.contentHead!, contentHash: sent.hash }, sent.rows);
    if (!opened?.head) return;
    catalogue = { ...catalogue!, contentHead: opened.head, contentDefinitions: freezeRows(opened.rows) }; changed();
  }) : null;
  function refresh() {
    const head = db.contentHead.packId.find('live');
    if (!head || head.revision === catalogue?.contentHead?.revision) return false;
    const rows = freezeRows([...db.runtimeContentDefinitions.iter()].map(row => ({ ...row, slug: row.id.slice(row.id.indexOf(':') + 1) })));
    if (rows.length !== head.definitionCount || contentDefinitionRowsHash(rows) !== head.contentHash) return false;
    sent = { hash: head.contentHash, rows };
    const opened = letters?.open(head, rows) ?? { head, rows };
    catalogue = {
      contentHead: opened.head, contentDefinitions: freezeRows(opened.rows),
      contentRevisions: [...db.ownContentRevisions.iter()].filter(row => row.packId === 'live')
        .sort((a, b) => a.revision > b.revision ? -1 : a.revision < b.revision ? 1 : 0),
    };
    return true;
  }
  if (!refresh() || sent?.hash !== game.hash) throw new Error('content_changed');
  return {
    scopes, valid, refresh, view: () => catalogue!, /** The mark of the content as the world sent it, with its quests still sealed. */ sent: () => sent!.hash,
    contentDrafts: { load: drafts.getItem, save: drafts.setItem, remove: drafts.removeItem },
  };
}
