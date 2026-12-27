import { mapRegionAt, mapArrivals, mergeMapDocuments, parseMapDocumentV3, type ContentRegistry, type MapDocumentV3 } from '@orchard/sim';
import type { StudioLiveAdapter, StudioPreviousMap, StudioPreviousMaps } from '../../shell/studio-connection.js';
import { mapRefusalWords } from '../../world-chunks/refusal-words.js';
import type { LiveMapPublicationProgress } from '../../world-chunks/publication.js';
import { belongingsUnder, type Belongings } from './belongings.js';
import { overtaken, type Published } from './published.js';
import { changesInWords } from './drafts.js';
import type { MapPaintSession, PaintFaultPlace } from './session.js';

type Gate = { readonly document: MapDocumentV3; readonly state: 'asking' | 'failed' } | { readonly document: MapDocumentV3; readonly state: 'known'; readonly found: Belongings };
export interface GateWords { readonly open: boolean; readonly name: string; readonly value: string; readonly tone: 'good' | 'warn' | 'bad'; readonly words: string }
export type MapsBefore = { readonly state: 'asking' | 'failed' } | ({ readonly state: 'known' } & StudioPreviousMaps);
type Model = MapPaintSession['model'];
type Session = Pick<MapPaintSession, 'document' | 'changes' | 'sending' | 'notSent' | 'wentLive' | 'replace' | 'startOver' | 'wrong' | 'news'> & { readonly model: Pick<Model, 'publishedDocument' | 'baseRevision' | 'conflictRevision' | 'publishing' | 'publish' | 'dirty'> };
type Live = Pick<StudioLiveAdapter, 'view' | 'thingsOnTheIsland' | 'previousMaps' | 'previousMapDocument' | 'bringBackMap' | 'nameMap'>;

/** How far a map is on its way, in words and as a share of the whole. Laying out the ground takes most of the time and cannot say how far it is. */
export function wayToTheWorld(progress: LiveMapPublicationProgress | null | undefined, seconds: number): { readonly words: string; readonly share: number } {
  switch (progress?.phase) {
    case 'materialising': return { words: 'Laying out the whole island', share: .06 + .64 * (1 - Math.exp(-seconds / 28)) };
    case 'painting': return { words: 'Painting ground and cliffs', share: .71 };
    case 'verifying': return { words: 'Looking it over', share: .74 };
    case 'uploading': return { words: progress.total ? `Sending part ${progress.done ?? 0} of ${progress.total}` : 'Sending it', share: .78 + .14 * (progress.total ? (progress.done ?? 0) / progress.total : 0) };
    case 'committing': return { words: 'The world looks at it', share: .94 };
    default: return { words: 'Getting ready', share: .03 };
  }
}

/** What happens between "I am done" and "everybody sees it", and the way back. Knows nothing of buttons. */
export class MapGoLive {
  /** The answer of the world about what stands on the changed ground, for the map as it is now. */
  #gate: Gate | null = null;
  #wrong: { readonly document: MapDocumentV3; readonly places: readonly PaintFaultPlace[] } | null = null;
  /** The second yes to places that only look wrong. */
  sure = false;
  error: string | null = null;
  sending: { readonly base: number; readonly words: string; readonly since: number; readonly count: number } | null = null;
  before: MapsBefore = { state: 'asking' };
  /** An older map to look at beside mine. */
  beside: { readonly map: StudioPreviousMap; readonly document: MapDocumentV3 } | null = null;
  /** Something about an older map is under way. */
  working: string | null = null;
  /** The map that my changes began on: what mine is measured by when somebody else goes live first. */
  #base: MapDocumentV3 | null = null;

  // The publication worker identifies the exact island(s) which need a new painter.
  // A change to even one tile invalidates both the comparison and the answer.
  #looks: { document: MapDocumentV3; yes: string[]; ask?: string } | null = null;
  get island() {
    const { document } = this.session, id = this.#looks?.document === document ? this.#looks.ask : undefined;
    if (!id) return null;
    const [left, top, right, bottom] = id.split(',').map(Number);
    const at = { tileX: Math.floor((left! + right!) / 2), tileY: Math.floor((top! + bottom!) / 2) };
    const name = mapRegionAt(document.regions ?? [], at.tileX, at.tileY, 'island')?.name ?? `Island near ${at.tileX}, ${at.tileY}`;
    return { id, name, at, document };
  }
  approveIsland(shown: NonNullable<MapGoLive['island']>): void {
    if (this.#looks && this.session.document === shown.document && this.#looks.ask === shown.id) {
      this.#looks.yes.push(shown.id);
      delete this.#looks.ask;
      this.refresh();
    }
  }
  #accepted = false;
  constructor(readonly session: Session, readonly live: () => Live | null, readonly registry: () => ContentRegistry | null, readonly refresh: () => void, readonly now: () => number = () => performance.now(), readonly published: Published = {}, readonly onPublished?: () => void) {}

  // ---------- may it ----------
  /** Whoever may look at the map but not publish can still try everything. */
  get allowed(): boolean { const view = this.live()?.view(); return view?.connected === true && view.scopes?.includes('map') === true && (view.role === 'owner' || view.role === 'admin' || view.explicitScopes?.includes('map') === true); }
  /** Somebody else's map went live under my changes. */
  get overtaken(): boolean { return this.sending === null && this.session.model.conflictRevision() !== null; }
  get wrong(): readonly PaintFaultPlace[] | null { return this.#wrong?.document === this.session.document ? this.#wrong.places : null; }
  get harmed(): Belongings['harmed'] { return this.#gate?.state === 'known' && this.#gate.document === this.session.document ? this.#gate.found.harmed : []; }

  /** Asks the world what stands on the changed ground, and looks for places that are not right. Both for the map as it is now. */
  look(): void {
    const { session } = this, { document } = session, published = session.model.publishedDocument(), live = this.live(), registry = this.registry();
    if (this.sending || this.overtaken || !published || session.changes.length === 0) return;
    this.measure(); if (this.#gate?.document === document && this.#gate.state !== 'failed') return;
    const gate: Gate = { document, state: registry && live?.thingsOnTheIsland ? 'asking' : 'failed' }; this.#gate = gate; if (gate.state === 'failed') return;
    const say = (next: Gate) => { if (this.#gate !== gate) return; this.#gate = next; this.refresh(); };
    // The window opens first, the question follows.
    setTimeout(() => { void belongingsUnder(published, document, mapArrivals(registry!, 0), () => live!.thingsOnTheIsland!()).then(found => say({ document, state: 'known', found }), () => say({ document, state: 'failed' })); }, 60);
  }
  /** Looks for places of my changes that do not look right. */
  measure(): void { const { session } = this, { document } = session, published = session.model.publishedDocument(); if (!published || this.#wrong?.document === document) return; this.sure = false; this.#wrong = { document, places: session.changes.length === 0 ? [] : session.wrong(published) }; }
  words(): GateWords {
    const gate = this.#gate?.document === this.session.document ? this.#gate : null, count = gate?.state === 'known' ? gate.found.harmed.length : 0;
    if (gate === null || gate.state === 'asking') return { open: false, name: 'What players own', value: 'Looking', tone: 'warn', words: 'Go live opens when no player loses anything.' };
    if (gate.state !== 'known') return { open: false, name: 'What players own', value: 'No answer', tone: 'bad', words: 'The world did not answer. Nothing goes live until it does.' };
    if (gate.found.state === 'harm') return { open: false, name: count === 1 ? '1 thing is in the way' : `${count} things are in the way`, value: 'Closed', tone: 'bad', words: `Paint around ${count === 1 ? 'it' : 'them'}, or take the change back.` };
    if (gate.found.state === 'unseen') return { open: false, name: 'Nothing found, not all seen', value: 'Closed', tone: 'warn', words: `Not seen yet: ${gate.found.unseen.join(', ')}.` };
    return { open: true, name: 'No player loses anything', value: 'Good', tone: 'good', words: gate.found.looked === 0 ? 'Nobody has anything on this ground.' : gate.found.looked === 1 ? '1 thing on this ground was looked at.' : `${gate.found.looked} things on this ground were looked at.` };
  }
  /** Asks again after no answer, or when what stood there may have gone. */
  askAgain(): void { this.#gate = null; this.error = null; this.look(); this.refresh(); }
  get ready(): boolean { return this.allowed && this.sending === null && !this.overtaken && this.working === null && this.session.changes.length > 0 && this.words().open && this.wrong !== null && this.live()?.view().mapDocument != null; }

  // ---------- go live ----------
  /** False when it asks once more first, because some places do not look right. */
  async go(words: string): Promise<boolean> {
    if (!this.ready || this.island) return false; if (this.wrong!.length > 0 && !this.sure) { this.sure = true; this.refresh(); return false; }
    const { session } = this; this.#accepted = false; this.error = null; this.sure = false; session.sending();
    this.sending = { base: session.model.baseRevision(), words: words.trim() || changesInWords(session.changes), since: this.now(), count: session.changes.length }; this.refresh();
    const { document } = session;
    if (this.#looks?.document !== document) this.#looks = { document, yes: [] };
    try { await session.model.publish(this.#looks.yes); this.#accepted = true; this.follow(); return true; } catch (error: unknown) {
      this.sending = null; session.notSent(); this.#gate = null;
      const id = /^island_new_look_not_confirmed:(\d+,\d+,\d+,\d+,\d+)$/u.exec(plain(error))?.[1];
      if (id && session.document === document) this.#looks.ask = id;
      else this.error = mapRefusalWords(plain(error)); this.refresh(); return false;
    }
  }
  /** The live map has moved, or something of the connection changed. Tells once when mine has arrived. */
  follow(): boolean {
    const { session, sending } = this, { model } = session, published = model.publishedDocument();
    if (sending && !this.#accepted) return false;
    if (sending && !model.publishing() && model.baseRevision() === sending.base + 1 && model.conflictRevision() === null) {
      this.published.map = { revision: sending.base + 1, again: false };
      this.sending = null; const revision = model.baseRevision(); this.before = { state: 'asking' }; this.beside = null; session.wentLive(); this.#base = model.publishedDocument();
      session.news = { state: 'ready', title: 'Live now. Everybody sees it', words: `This is map ${revision}. The one before can be brought back.` };
      // The words belong to the list only: when they do not arrive, the map is live all the same.
      void this.live()?.nameMap?.(revision, sending.words).catch(() => undefined); this.onPublished?.(); this.refresh(); return true;
    }
    if (sending && !model.publishing() && (model.conflictRevision() !== null || model.baseRevision() > sending.base + 1)) { this.sending = null; session.notSent(); this.error = 'Somebody else went live first. Nothing of yours is lost.'; this.refresh(); }
    if (published && model.conflictRevision() === null && published.revision === model.baseRevision()) this.#base = published;
    return false;
  }
  get way(): ReturnType<typeof wayToTheWorld> { return wayToTheWorld(this.live()?.view().mapPublishProgress, this.sending ? (this.now() - this.sending.since) / 1000 : 0); }

  // ---------- somebody else was first ----------
  /** My changes on top of the map that is live now. Where both changed the same thing, mine stays. */
  async putOnTop(): Promise<void> {
    const { session } = this, { model } = session, theirs = model.publishedDocument(), mine = session.document, changes = session.changes, from = model.baseRevision(); if (!theirs || this.working) return;
    this.working = 'Putting yours on top'; this.error = null; this.refresh();
    try {
      const base = this.#base?.revision === from ? this.#base : await this.#read(from), { document, clashes } = mergeMapDocuments(base, mine, theirs);
      if (session.document !== mine) throw new Error('changed_meanwhile');
      session.replace(document, changes); this.#base = theirs;
      session.news = { state: 'ready', title: 'Your changes lie on the new map', words: clashes.length === 0 ? 'You had not touched the same places.' : `${clashes.length === 1 ? 'One place was' : `${clashes.length} places were`} changed by both of you. Yours stays there: look at it before you go live.` };
    } catch (error: unknown) { this.error = plain(error) === 'changed_meanwhile' ? 'You painted meanwhile. Try again.' : 'The map you began on is no longer kept, so yours cannot be put on top. You can still throw your changes away.'; } finally { this.working = null; this.refresh(); }
  }
  async #read(revision: number): Promise<MapDocumentV3> {
    const live = this.live(), listed = await live?.previousMaps?.(30), map = listed?.maps.find(entry => entry.revision === revision && entry.state !== 'gone'); if (!map || !live?.previousMapDocument) throw new Error('map_not_kept');
    return parseMapDocumentV3(await live.previousMapDocument(map.id));
  }
  throwAway(): void { this.error = null; this.beside = null; this.session.startOver(); this.#base = this.session.model.publishedDocument(); this.refresh(); }

  // ---------- the maps before ----------
  async list(): Promise<void> {
    const live = this.live(); this.before = { state: live?.previousMaps ? 'asking' : 'failed' }; this.refresh(); if (!live?.previousMaps) return;
    try { this.before = { state: 'known', ...await live.previousMaps(20) }; } catch { this.before = { state: 'failed' }; } this.refresh();
  }
  /** Lays an older map beside the one of now. */
  async lookAt(map: StudioPreviousMap): Promise<boolean> {
    if (this.beside?.map.id === map.id) return true; const read = this.live()?.previousMapDocument?.bind(this.live()); if (!read || this.working) return false;
    this.working = `Reading map ${map.revision}`; this.error = null; this.refresh();
    try { this.beside = { map, document: parseMapDocumentV3(await read(map.id)) }; return true; } catch { this.error = `Map ${map.revision} could not be read.`; return false; } finally { this.working = null; this.refresh(); }
  }
  /** Only the immediately preceding map can undo a publication. Its archive id is not its revision. */
  async undo(shown: NonNullable<Published['map']>): Promise<void> {
    if (this.working || this.sending) return;
    const { session, published } = this, live = this.live();
    const refuse = (words: string) => {
      session.news = { state: 'refused', title: 'Map unchanged', words };
      this.refresh();
    };
    if (!this.allowed || !live?.previousMaps) return refuse('You need the right to publish maps.');
    if (published.map !== shown || session.model.publishedDocument()?.revision !== shown.revision) return refuse(overtaken);
    if (session.changes.length || session.model.dirty()) return refuse('Your draft has changes. Publish or discard them first.');
    this.working = 'Checking the previous map';
    this.refresh();
    let before: StudioPreviousMaps;
    try { before = await live.previousMaps(1); }
    catch { return refuse('The world could not show the previous map. Try again.'); }
    finally { this.working = null; this.refresh(); }
    if (before.live !== shown.revision || published.map !== shown) return refuse(overtaken);
    const map = before.maps.find(entry => entry.revision === shown.revision - 1);
    if (!map || map.state === 'gone') return refuse('The previous map is no longer kept.');
    if (map.state !== 'ready') return refuse('Content or pictures changed. Open Maps before to review and rebuild this map.');
    const result = await this.bringBack(map, shown.revision, !shown.again);
    if (result === 'failed') refuse(this.error ?? 'The world could not bring this map back.');
  }

  /** Puts an older map back. The world does it by itself when nothing else has changed since; otherwise it becomes a change like any other, with the same checks. */
  async bringBack(map: StudioPreviousMap, expected = this.session.model.publishedDocument()?.revision, again = true): Promise<'live' | 'waiting' | 'failed'> {
    const { session } = this, { model } = session, live = this.live(), now = model.publishedDocument();
    if (this.working || this.sending) return 'failed';
    const fail = (words: string) => { this.error = words; this.refresh(); return 'failed' as const; };
    if (!this.allowed || !live || !now) return fail('Check your map access and connection.');
    if (expected !== now.revision || this.overtaken) return fail(overtaken);
    if (session.changes.length || model.dirty()) return fail('Your draft has changes. Publish or discard them first.');
    if (map.state === 'ready' && live.bringBackMap) {
      this.working = `Bringing back map ${map.revision}`; this.error = null; this.refresh();
      try {
        await live.bringBackMap(map.id, expected); this.published.map = { revision: expected + 1, again }; this.beside = null; this.before = { state: 'asking' };
        session.news = { state: 'ready', title: `Map ${map.revision} is back`, words: `It is live as map ${now.revision + 1}. The one it replaced is kept too.` };
        void live.nameMap?.(now.revision + 1, `Map ${map.revision} brought back`).catch(() => undefined); return 'live';
      } catch (error: unknown) { this.error = mapRefusalWords(plain(error)); return 'failed'; } finally { this.working = null; this.refresh(); }
    }
    if (!await this.lookAt(map) || this.beside === null) return 'failed'; const { document } = this.beside;
    if (model.publishedDocument()?.revision !== expected || this.overtaken) return fail(overtaken);
    if (!this.allowed || model.dirty() || session.changes.length) return fail('Check your map access and draft before trying again.');
    // An old map without rules for fighting says so, or it could not take back the rules of now.
    session.replace({ ...document, ...(document.combatRegions === undefined && now.combatRegions !== undefined ? { combatRegions: [] } : {}), revision: now.revision }, [{ name: `bring back map ${map.revision}`, tiles: 1, at: { tileX: Math.floor(document.width / 2), tileY: Math.floor(document.height / 2) } }]);
    this.beside = null; session.news = { state: 'ready', title: `Map ${map.revision} lies here again`, words: 'The pictures of the game have changed since, so it goes live like any other change.' }; this.refresh(); return 'waiting';
  }
}
const plain = (error: unknown): string => error instanceof Error ? error.message : String(error);
