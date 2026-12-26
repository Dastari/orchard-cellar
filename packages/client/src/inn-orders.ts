import { TILE_SIZE_FIXED } from '@orchard/sim';
import type { UiWorkBoardModel, UiWorkTab } from '@orchard/ui/game';
import { decodeInnServiceNotice, type InnServiceProjection } from '../../sim/src/living/inn-service.js';
import { failureToastText, type FailureWording } from './failure-wording.js';
import type { OverworldConnection } from './net/overworld-connection.js';
import { boardAction, readWorkNotice } from './shortage-contracts.js';
import { townStores, workCart, workJob, workPlaces, workSupper, type WorkOrder } from './work-board-model.js';

type Network = Pick<OverworldConnection, 'ownLocalStanding' | 'innBoard' | 'innOrder' | 'shipment' | 'shipFreight' | 'view'>;
/** Where the places of the work are in Willowharbour. They only decide when the board offers itself: the world looks up the real
 * places and checks who stands there. */
const PLACES = { landing: [204, 400], farm: [128, 457], kitchen: [165, 390], stable: [109, 445] } as const;
const INN = 65520;
/** What the world answers in words of its own trade, said in those of the board. */
const REFUSALS: FailureWording = [['visit the stable loading pad', 'Stand close to Bramble, on foot'], ['freight_unavailable', 'Bramble is on the road. Try again when the cart is back'],
  ['finish the current shipment', 'Your last apples are not collected yet'],
  ['quest_delivery_items_missing', 'You do not carry enough for this'],
  ['visit the collection point', 'Go to the place where your apples wait'], ['shipment changed', 'This has changed. Look again'], ['shipment unavailable', 'This has changed. Look again'], ['no open shipment', 'This has changed. Look again'], ['order changed', 'The board has changed. Look again']];

/** Reads the board of Willowharbour for the player who stands there, and carries what the player answers to the world. */
export class WorkDesk {
  private busy = false;
  private said: UiWorkBoardModel['said'] = null;
  private readonly aside = new Set<string>();
  /** Told when an answer has come. */ onChange: () => void = () => {};
  constructor(private readonly network: Network) {}

  /** The board is read once for each notice of the world, not in every frame. */
  private read = { notice: '', revision: -1, work: readWorkNotice('', -1), supper: null as InnServiceProjection | null };
  private get board() {
    const { notice, revision } = this.network.innBoard?.board ?? { notice: '', revision: -1 };
    if (notice !== this.read.notice || revision !== this.read.revision) this.read = { notice, revision, work: readWorkNotice(notice, revision), supper: decodeInnServiceNotice(notice, revision) };
    return this.read;
  }

  private near(place: keyof typeof PLACES): boolean {
    const position = this.network.innBoard?.position, [x, y] = PLACES[place];
    return position?.spaceId === 0 && Math.hypot(position.x / TILE_SIZE_FIXED - x - .5, position.y / TILE_SIZE_FIXED - y - .5) < 6;
  }
  private get shipping(): boolean {
    const { shipment } = this.network;
    return this.near('stable') || this.network.innBoard?.position.spaceId === 0 && shipment !== null && !['collected', 'recovered'].includes(shipment.status);
  }
  /** The supper at the tables of the inn, while the player is in there. */
  get supper(): InnServiceProjection | null {
    const { supper } = this.board;
    return supper && supper.spaceId === this.network.innBoard?.position.spaceId ? supper : null;
  }
  /** Whether there is something to do here, or a job that is not done yet. */
  get offered(): boolean {
    const data = this.network.innBoard; if (!data) return false;
    const { offers } = this.board.work;
    return this.shipping || offers.some(({ status }) => status === 'yours' || status === 'returning') || data.position.spaceId === INN
      || this.near('landing') || this.near('farm') || this.near('kitchen') || data.board.notice.includes('(yours)') || this.supper !== null;
  }
  /** Whether this person has jobs to give away. */
  asks(npcId: string | undefined): boolean {
    const data = this.network.innBoard; if (!data || npcId === undefined) return false;
    return this.live().some(({ issuer }) => issuer === npcId);
  }
  /** The page on top when the board is opened here. */
  get firstTab(): UiWorkTab { return this.supper ? 'supper' : this.shipping && !this.live().some(({ status }) => status === 'yours') ? 'cart' : 'jobs'; }
  private get tick(): number { return Number(this.network.view().clock?.authorityTick ?? 0n); }
  private live() {
    const { tick } = this;
    return this.board.work.offers.filter(({ status, deadlineTick }) => status === 'returning' || tick < deadlineTick);
  }

  /** What hangs on the board now. `speaker` is the person who was asked: their jobs come first. */
  model(speaker?: string): UiWorkBoardModel | null {
    const data = this.network.innBoard; if (!data) return null;
    const { registry } = this.network.view().content, { position } = data, { notice, offers } = this.board.work, { supper, tick } = this, live = this.live();
    const { stores, news } = townStores(notice, registry);
    return { title: supper ? supper.innName : 'Willowharbour', standing: this.network.ownLocalStanding().find(row => row.holder === 'willowharbour')?.word ?? 'Stranger',
      jobs: [...live].sort((a, b) => Number(b.issuer === speaker) - Number(a.issuer === speaker)).map(offer => workJob(offer, registry, tick, offer.status === 'open' && this.aside.has(offer.shortageId), position)),
      supper: supper && workSupper(supper, speaker), cart: position.spaceId === 0 ? workCart(this.network.shipment, this.near('stable')) : null,
      places: workPlaces(registry, place => this.near(place) || place === 'kitchen' && position.spaceId === INN), stores, news: [...news, ...(live.length < offers.length ? ['The time of a job has run out. Look again for new work.'] : [])], busy: this.busy, said: this.said };
  }

  /** A press on the board. The world decides; its answer stands at the foot of the board. */
  async act(id: string): Promise<void> {
    const data = this.network.innBoard; if (this.busy || !data) return;
    const { revision } = data.board, { offers } = this.board.work, order: WorkOrder = id === 'check' ? { kind: 'town', action: 'check' } : JSON.parse(id) as WorkOrder;
    if (order.kind === 'aside') { if (!this.aside.delete(order.job)) this.aside.add(order.job); this.onChange(); return; }
    this.busy = true; this.said = null; this.onChange();
    try {
      if (order.kind === 'cart') await this.network.shipFreight(order.action, this.network.shipment?.lotId ?? '');
      else await this.network.innOrder(order.kind === 'town' ? order.action : boardAction(offers, { shortageId: order.job, revision, action: order.action }), revision);
      this.said = { good: true, text: id === 'check' ? 'The board is up to date.' : order.kind === 'job' && order.action === 'complete' ? 'Thank you. You are paid.' : 'Done.' };
    } catch (error) { this.said = { good: false, text: failureToastText(error, REFUSALS) }; }
    finally { this.busy = false; this.onChange(); }
  }
  /** The next time the board opens, old answers are gone. */
  forget(): void { this.said = null; }
}
