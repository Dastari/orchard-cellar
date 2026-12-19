import './inn-orders.css';
import { boardAction, readWorkNotice, renderTownBoard } from './shortage-contracts.js';
import { TILE_SIZE_FIXED } from '@orchard/sim';
import type { OverworldConnection } from './net/overworld-connection.js';

// The three hints only affect discoverability. The reducer resolves the
// actual sites against live content and checks the server position.
export function installInnOrders(network: OverworldConnection, visible: () => boolean) {
  const panel = document.createElement('details');
  panel.hidden = true;
  panel.className = 'inn-orders';
  const title = document.createElement('summary');
  title.textContent = 'Nell’s supper';
  const notice = document.createElement('p');
  const controls = document.createElement('div');
  const feedback = document.createElement('div');
  feedback.setAttribute('role', 'status');
  const work = document.createElement('div');
  const legacy = document.createElement('details');
  const heading = document.createElement('summary');
  heading.textContent = 'Kitchen, farm and ferry controls';
  legacy.append(heading, notice, controls);
  panel.append(title, work, feedback, legacy);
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
  group('Otto’s farm · 128,457', {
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
    const key = JSON.stringify([board.notice, issuer, live.length, view.identityHex]);
    if (last !== key) {
      last = key;
      const sites: Record<string, string> = {
        landing: 'Ferry landing (204,400)',
        kitchen: 'Nell’s kitchen (165,390)',
        farm: 'Otto’s farm (128,457)',
        willowharbour: 'Willowharbour',
      };
      const name = (id: string) =>
        registry.npcs.get(id)?.displayName ??
        registry.items.get('item:' + id)?.displayName ??
        sites[id] ??
        id.replaceAll('_', ' ');
      title.textContent =
        (issuer ? name(issuer) + ' · ' : '') + 'Willowharbour work · ' + parsed.reputation + ' reputation';
      notice.textContent = parsed.notice;
      renderTownBoard(
        work,
        live,
        name,
        async (reply) => {
          await network.innOrder(boardAction(live, reply), reply.revision);
        },
        issuer,
      );
      if (live.length < parsed.offers.length)
        work.append('Expired job. Check orders to refresh or return cargo.');
    }
    panel.hidden = !(
      issuer ||
      parsed.offers.some((o) => o.status === 'yours' || o.status === 'returning') ||
      p.spaceId === 65520 ||
      (p.spaceId === 0 && (near(204, 400) || near(128, 457) || near(165, 390))) ||
      board.notice.includes('(yours)')
    );
    revision = board.revision;
  }, 300);
}
