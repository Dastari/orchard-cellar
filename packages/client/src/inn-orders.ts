import './inn-orders.css';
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
  panel.append(title, notice, controls, feedback);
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
    controls.append(b);
  }
  function group(label: string, actions: Record<string, string>) {
    const heading = document.createElement('div');
    heading.textContent = label;
    controls.append(heading);
    for (const [action, name] of Object.entries(actions)) button(name, action);
  }
  button('Check orders & timers', 'check');
  group('Kitchen · inn at 165,390 · accept from Nell 14:00–18:00 · deliver within 10 minutes', {
    accept: 'Accept fish',
    receipt: 'Hand over 3 fish',
    serve: 'Serve supper',
    'lunch/accept': 'Accept lunch',
    'lunch/receipt': 'Hand over lunch',
    'lunch/serve': 'Serve lunch',
  });
  group('Ferry landing · 204,400', {
    dispatch: 'Collect 3 fish',
    return: 'Return cargo',
    stock: 'Donate 3 raw fish',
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
      panel.hidden = true;
      return;
    }
    const { position: p, board } = data;
    const near = (x: number, y: number) =>
      Math.hypot(p.x / TILE_SIZE_FIXED - x - 0.5, p.y / TILE_SIZE_FIXED - y - 0.5) < 6;
    panel.hidden = !(
      p.spaceId === 65520 ||
      (p.spaceId === 0 && (near(204, 400) || near(128, 457) || near(165, 390))) ||
      board.notice.includes('(yours)')
    );
    revision = board.revision;
    if (notice.textContent !== board.notice) notice.textContent = board.notice;
  }, 300);
}
