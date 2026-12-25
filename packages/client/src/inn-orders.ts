import './inn-orders.css';
import { DEFAULT_FREIGHT_PORTS } from '@orchard/sim/living/freight';
import { createInnServiceWidget, type InnServiceWidget } from './inn-service.js';
import {
  decodeInnServiceNotice,
  innServiceMarker,
  type InnServiceProjection,
} from '../../sim/src/living/inn-service.js';
import { boardAction, minutesLeft, readWorkNotice, renderTownBoard } from './shortage-contracts.js';
import { fillNames, TILE_SIZE_FIXED } from '@orchard/sim';
import type { OverworldConnection } from './net/overworld-connection.js';

function portLabel(id: string, label: string): string {
  const { tileX, tileY } = DEFAULT_FREIGHT_PORTS[id]!;
  return label + ' (' + tileX + ',' + tileY + ')';
}
const pier = portLabel('willowharbour:freight_quay', 'Willowharbour pier');
const orchard = portLabel('orchard:quay', 'Bell Lake north coast');
const cinderwake = portLabel('cinderwake:quay', 'Cinderwake');

// The three hints only affect discoverability. The reducer resolves the
// actual sites against live content and checks the server position.
/** Where the work panel begins, in CSS pixels: under the round map with its name, its clock and the number of players. */
export function underTheMap(map: { readonly y: number; readonly height: number }, uiScale: number): string {
  return Math.ceil((map.y + map.height + 6) * uiScale) + 'px';
}
/** What else hangs under the map begins below the closed panel. In units of the interface. */
export function belowTheWork<Place extends { readonly height: number }>(map: Place, shown: boolean, uiScale: number): Place {
  return shown ? { ...map, height: map.height + Math.ceil(CLOSED_PANEL / uiScale) + 6 } : map;
}
/** The height of the closed panel in CSS pixels: one line of its text, its padding and its border. */
const CLOSED_PANEL = 40;
export function installInnOrders(network: OverworldConnection, visible: () => boolean) {
  const panel = document.createElement('details');
  panel.hidden = true;
  panel.className = 'inn-orders';
  const title = document.createElement('summary');
  title.textContent = 'Supper & work';
  const notice = document.createElement('p');
  const controls = document.createElement('div');
  const feedback = document.createElement('div');
  feedback.setAttribute('role', 'status');
  const work = document.createElement('div');
  const legacy = document.createElement('details');
  const heading = document.createElement('summary');
  heading.textContent = 'Kitchen, farm and ferry controls';
  legacy.append(heading, notice, controls);
  const freight = document.createElement('section');
  panel.append(title, freight, feedback, work, legacy);
  let supper: InnServiceWidget | undefined;
  let projection: InnServiceProjection | null = null;
  let last = '';
  let conversation: string | undefined;
  let previousOpen = false;
  document.body.append(panel);
  let busy = false;
  let revision = -1;
  function button(label: string, action: string) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = async () => {
      if (busy) return;
      busy = true;
      feedback.textContent = 'Checking…';
      try {
        await network.innOrder(action, revision);
        feedback.textContent = 'Board updated.';
      } catch (e) {
        feedback.textContent = e instanceof Error ? e.message : 'Order unavailable';
      } finally {
        busy = false;
      }
    };
    return b;
  }
  function group(label: string, actions: Record<string, string>) {
    const heading = document.createElement('div');
    heading.textContent = label;
    controls.append(heading);
    for (const [action, name] of Object.entries(actions)) controls.append(button(name, action));
    return heading;
  }
  panel.insertBefore(button('Check orders & timers', 'check'), work);
  group('Kitchen · inn at 165,390 · accept when staffed 14:00–18:00 · deliver within 10 minutes', {
    accept: 'Accept fish',
    receipt: 'Hand over 3 fish',
    serve: 'Serve supper',
    'stock/tea': 'Donate 1 orchard tea',
    'lunch/accept': 'Accept lunch',
    'lunch/receipt': 'Hand over lunch',
    'lunch/serve': 'Serve lunch',
  });
  group('Ferry landing · 204,400', {
    dispatch: 'Collect 3 fish',
    return: 'Return cargo',
    stock: 'Donate 3 raw fish',
    'sell/apple': 'Sell 1 apple for 1 bronze',
    'sell/pear': 'Sell 1 pear for 1 bronze',
  });
  const farmHeading = group('Farm · 128,457', {
    plant: 'Plant 2 carrot seeds + 1 potato seed',
    harvest: 'Harvest & seal',
    open: 'Open barrel',
    cook: 'Make lunch',
    restock: 'Restock inn',
    'lunch/dispatch': 'Collect lunch',
    'lunch/return': 'Return lunch',
  });
  group('Give up work · return collected cargo at source', {
    refuse: 'Refuse fish',
    'lunch/refuse': 'Refuse lunch',
  });
  window.setInterval(() => {
    const data = visible() ? network.innBoard : null;
    if (!data) {
      projection = null;
      supper?.setVisible(false);
      freight.replaceChildren();
      last = '';
      work.replaceChildren();
      feedback.textContent = '';
      panel.hidden = true;
      return;
    }
    const { position: p, board } = data;
    const near = (x: number, y: number) =>
      Math.hypot(p.x / TILE_SIZE_FIXED - x - 0.5, p.y / TILE_SIZE_FIXED - y - 0.5) < 6;
    const view = network.view();
    const registry = view.content.registry;
    const dialogue = view.activeDialogue;
    panel.setAttribute('data-dialogue', String(!!dialogue));
    const npc =
      dialogue && [...registry.npcs.values()].find((n) => String(n.runtimeId) === String(dialogue.npcId));
    const parsed = readWorkNotice(board.notice, board.revision);
    const issuer = npc && parsed.offers.some((o) => o.issuer === npc.id) ? npc.id : undefined;
    if (issuer !== conversation) {
      if (!conversation) previousOpen = panel.open;
      panel.open = issuer ? true : previousOpen;
      panel.scrollTop = 0;
      conversation = issuer;
    }
    const tick = Number(view.clock?.authorityTick ?? 0n);
    const live = parsed.offers.filter((o) => o.status === 'returning' || tick < o.deadlineTick);
    const stable = p.spaceId === 0 && near(109, 445);
    const shipment = network.shipment;
    const shipping =
      stable || (p.spaceId === 0 && shipment && !['collected', 'recovered'].includes(shipment.status));
    const key = JSON.stringify([
      board.notice,
      board.revision,
      p.spaceId,
      issuer,
      live.map((o) => minutesLeft(o, tick)),
      view.identityHex,
      stable,
      shipment,
    ]);
    if (last !== key) {
      last = key;
      const named = (text: string) => fillNames(text, registry.definitions);
      farmHeading.textContent = named('{first:npc:willow_resident_farmer}’s farm · 128,457');
      freight.replaceChildren();
      if (shipping) {
        const label = document.createElement('p');
        freight.append(label);
        const freightButton = (text: string, action: string) => {
          const b = document.createElement('button');
          b.textContent = text;
          b.onclick = async () => {
            if (busy) return;
            busy = true;
            feedback.textContent = 'Checking cargo…';
            try {
              await network.shipFreight(action, shipment?.lotId ?? '');
              feedback.textContent = 'Shipment updated.';
            } catch (e) {
              feedback.textContent = e instanceof Error ? e.message : 'Freight unavailable.';
            } finally {
              busy = false;
            }
          };
          freight.append(b);
        };
        if (!shipment || ['collected', 'recovered'].includes(shipment.status)) {
          label.textContent = 'Ship two apples by cart and boat. Choose the receiving port.';
          freightButton('Bell Lake', 'orchard');
          freightButton('Cinderwake', 'cinderwake');
        } else {
          const destination = shipment.destination === 'orchard' ? orchard : cinderwake;
          switch (shipment.status) {
            case 'cart_in_transit':
              label.textContent = 'Bramble is hauling your apples to the quay.';
              freightButton('Return to stable', 'cancel');
              break;
            case 'returning_by_cart':
              label.textContent = 'Bramble is returning your cargo to the stable.';
              break;
            case 'staged_at_quay':
              label.textContent = 'Bring your boat to ' + pier + '.';
              freightButton('Load two apples', 'load');
              freightButton('Cancel shipment', 'cancel');
              break;
            case 'aboard_ship':
              label.textContent = 'Two apples aboard. Sail to ' + destination + '.';
              freightButton('Unload at depot', 'unload');
              break;
            case 'cancelled':
            case 'delivered':
              label.textContent =
                'Collect at ' +
                (shipment.status === 'delivered'
                  ? destination
                  : shipment.atQuay
                    ? pier
                    : 'the stable (109,445)') +
                '.';
              freightButton('Collect apples', 'collect');
          }
        }
      }
      const sites: Record<string, string> = {
        landing: 'Ferry landing (204,400)',
        kitchen: named('{first:npc:willow_cook}’s kitchen (165,390)'),
        farm: named('{first:npc:willow_resident_farmer}’s farm (128,457)'),
        willowharbour: 'Willowharbour',
      };
      const name = (id: string) =>
        registry.npcs.get(id)?.displayName ??
        registry.items.get('item:' + id)?.displayName ??
        sites[id] ??
        id.replaceAll('_', ' ');
      title.textContent =
        (issuer ? name(issuer) + ' · ' : '') + 'Willowharbour work · ' + parsed.reputation + ' reputation';
      if (shipping && !issuer) title.textContent = 'Freight & work';
      notice.textContent = parsed.notice.split(innServiceMarker, 1)[0] ?? '';
      const service = decodeInnServiceNotice(board.notice, board.revision);
      projection = service?.spaceId === p.spaceId ? service : null;
      if (projection && !supper) {
        supper = createInnServiceWidget({
          container: panel,
          send: (action, revision) => network.innOrder(action, revision),
        });
        panel.insertBefore(supper.element, work);
      }
      supper?.render(projection, npc?.id);
      supper?.setVisible(!!projection);
      if (projection) title.textContent = 'Willow Lantern · Supper & work';
      renderTownBoard(
        work,
        live,
        name,
        async (reply) => {
          await network.innOrder(boardAction(live, reply), reply.revision);
        },
        tick,
        issuer,
      );
      if (live.length < parsed.offers.length)
        work.append('Expired job. Check orders to refresh or return cargo.');
    }
    panel.hidden = !(
      issuer ||
      shipping ||
      parsed.offers.some((o) => o.status === 'yours' || o.status === 'returning') ||
      projection ||
      p.spaceId === 65520 ||
      (p.spaceId === 0 && (near(204, 400) || near(128, 457) || near(165, 390))) ||
      board.notice.includes('(yours)')
    );
    revision = board.revision;
  }, 300);
  return Object.assign(() => projection, { shown: () => !panel.hidden });
}
