import { contentDefinitionRowsHash } from '@orchard/sim';
import type { SubscriptionHandle } from '@orchard/world-bindings';
import { resolveStudioScopes, type StudioScope } from '../shell/access.js';
import type { StudioConnectionView } from '../shell/studio-connection.js';
import { StudioQuestLetters } from '../tools/narrative/letters.js';
import type { GameMapFrame } from '../tools/paint/app.js';
import type { LiveGame } from './map-live.js';

type Catalogue = Required<Pick<StudioConnectionView, 'contentHead' | 'contentDefinitions' | 'contentRevisions'>>;
const tools: readonly StudioScope[] = ['map', 'actors', 'items_economy', 'narrative', 'objects'];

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
  try {
    return { ...authoring(game, drafts, changed), close, failed: () => failed };
  } catch (error) { close(); throw error; }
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
    catalogue = { ...catalogue!, contentHead: opened.head, contentDefinitions: opened.rows }; changed();
  }) : null;
  function refresh() {
    const head = db.contentHead.packId.find('live');
    if (!head || head.revision === catalogue?.contentHead?.revision) return false;
    const rows = [...db.runtimeContentDefinitions.iter()].map(row => ({ ...row, slug: row.id.slice(row.id.indexOf(':') + 1) }));
    if (rows.length !== head.definitionCount || contentDefinitionRowsHash(rows) !== head.contentHash) return false;
    sent = { hash: head.contentHash, rows };
    const opened = letters?.open(head, rows) ?? { head, rows };
    catalogue = {
      contentHead: opened.head, contentDefinitions: opened.rows,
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
