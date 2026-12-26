/* global window, document */
import { bootstrapContentRegistry } from '@orchard/sim';
import { GameWorkBoard, loadUiKitArt } from '@orchard/ui/game';
import { UiRoot } from '@orchard/ui/studio';
import { NpcInteractionUi } from '../packages/ui/src/npc-interaction-ui';
import {
  drawWorldResident,
  drawResidentPortrait,
  warmResidentSheets,
  npcLook,
  residentActivity,
} from '../packages/client/src/gameplay-residents';
import { dressedAppearance } from '../packages/client/src/gameplay-wardrobe';
import { lookSheets, wardrobeArt } from '@orchard/ui/wardrobe';
import { WorkDesk } from '../packages/client/src/inn-orders';
import {
  contractMarker,
  openContract,
  presentContract,
  transition,
} from '../packages/sim/src/living/shortage-contracts';
import { StudioShellController } from '../packages/studio/src/shell/controller';
import { buildLivingWorld } from '../packages/studio/src/tools/living-world/canvas';
import { kitElement, pressKit } from '../packages/studio/src/tools/kit-test-driver';
const registry = bootstrapContentRegistry();
const [art] = await Promise.all([loadUiKitArt(), warmResidentSheets()]);
const main = document.querySelector('main');
function canvas(width, height) {
  const el = document.createElement('canvas');
  el.width = width;
  el.height = height;
  main.append(el);
  const ctx = el.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  return ctx;
}
const gallery = canvas(1000, 235);
const inn = registry.npcs.get('npc:willow_innkeeper');
const appearance = {
  hairKind: 'hair_4_ginger',
  shirtKind: 'farmer_red',
  shoesKind: 'brown',
  pantsKind: 'farmer_blue',
};
const equipment = ['head', 'body', 'legs', 'feet', 'hands'].map((slot, i) => ({
  index: [1, 9, 7, 8, 6][i],
  itemKind: 'hearth_rare_' + slot,
  quantity: 1,
}));
const snapshot = {
  identityHex: 'me',
  appearances: new Map([
    ['me', appearance],
    ['peer', appearance],
  ]),
  playerCells: { container: () => equipment },
};
const frames = new Set(),
  portraits = new Set();
for (const [i, label] of ['working', 'walking', 'sleep', 'peer', 'me'].entries()) {
  const activity = residentActivity({
    wanderDirection: label,
    moving: label === 'walking',
  });
  const look = i < 3 ? npcLook(inn, activity) : { figure: dressedAppearance(snapshot, label, appearance).wardrobe };
  if (i >= 3) await Promise.all([...lookSheets(look.figure, wardrobeArt.wardrobe)].map(sheet => wardrobeArt.request(sheet, 1)));
  const x = i * 190;
  if (!drawWorldResident(gallery, look, x / 2 + 45, 52, 'down', i === 1, 2, 0, 0, 2)) throw Error(label);
  if (
    !drawResidentPortrait(gallery, look, {
      x: x + 50,
      y: 115,
      width: 80,
      height: 80,
    })
  )
    throw Error('portrait ' + label);
  portraits.add(gallery.getImageData(x + 50, 115, 80, 80).data.join(','));
  frames.add(gallery.getImageData(x, 0, 180, 115).data.join(','));
  gallery.fillStyle = 'white';
  gallery.font = '16px system-ui';
  gallery.fillText(label, x + 58, 222);
}
if (frames.size !== 5 || portraits.size < 3) throw Error('Duplicate resident renders');
const ctx = canvas(800, 500);
const replies = [],
  orders = [];
const ui = new NpcInteractionUi(art, {}, { chooseDialogueOption: (id) => replies.push(id) }, (c, id, r) =>
  drawResidentPortrait(c, npcLook(inn, 'working'), r),
);
ui.update({
  interactionSessionKey: 'local',
  width: 800,
  height: 500,
  npcId: 2n,
  dialogueId: 'willow_innkeeper',
  nodeId: 'window',
  balanceBronze: 0n,
  inventory: [],
  contentRegistry: registry,
});
ui.focus();
ui.draw(ctx);
function key(event) {
  ui.root.key({ key: event.key, repeat: event.repeat });
  ui.draw(ctx);
}
window.addEventListener('keydown', key);
const issuer = 'npc:willow_cook';
// The generic job uses the simulation state machine with a synthetic delivery receipt.
const actor = { kind: 'player', id: 'local' };
const terms = {
  shortageId: 'wood1',
  town: 'willowharbour',
  issuer,
  business: 'inn',
  item: 'wood',
  quantity: 2,
  deadlineTick: 200,
  budgetBronze: 20,
  kind: 'gathering',
  destination: 'kitchen',
  unlock: null,
};
let job = openContract(terms, 1);
function project() {
  const offer = presentContract(job, actor, job.updatedTick, true);
  network.innBoard = {
    position: { spaceId: 0, x: 0, y: 0 },
    board: {
      revision: job.revision,
      notice: contractMarker + JSON.stringify({ offers: offer ? [offer] : [], reputation: 2 }),
    },
  };
  showWork();
}
const network = {
  innBoard: null,
  shipment: null,
  view: () => ({
    content: { registry },
    activeDialogue: { npcId: BigInt(registry.npcs.get(issuer).runtimeId) },
  }),
  async innOrder(action, revision) {
    orders.push([action, revision]);
    if (orders.length === 1) throw Error('Move closer');
    if (action.startsWith('work/')) {
      const [, verb, shortageId] = action.split('/');
      const tick = job.updatedTick + 1;
      job = transition(job, { action: verb, shortageId, revision }, tick, actor, true, {
        ...terms,
        worker: actor,
        tick,
        receiptId: 'local',
      });
      project();
    }
  },
};
const desk = new WorkDesk(network);
let work = null;
const workBoard = new GameWorkBoard(art, {
  contentRegistry: () => registry,
  onAction: (id) => void desk.act(id),
  onClose: () => workBoard.update(null, { width: 0, height: 0, touch: false }),
});
/** Shows what the world says now, as the game does in each frame. */
function showWork() {
  work ??= canvas(700, 480);
  work.clearRect(0, 0, 700, 480);
  workBoard.update(network.innBoard === null ? null : desk.model(issuer), { width: 700, height: 480, touch: false });
  workBoard.draw(work);
}
desk.onChange = showWork;
/** Presses the button with these words. */
function pressWork(label) {
  showWork();
  const button = workBoard.root.entries().find(({ element }) => element.kind === 'button' && element.label === label && !element.disabled)?.element;
  if (!button) throw Error('No button ' + label);
  const { x, y, width, height } = button.clip;
  const point = { x: x + width / 2, y: y + height / 2 };
  for (const type of ['down', 'up']) workBoard.root.pointer({ type, point, pointerId: 1, button: 0 });
}
function board(revision, action) {
  window.removeEventListener('keydown', key);
  ctx.canvas.hidden = true;
  const offer = {
    shortageId: 'fish1',
    town: 'willowharbour',
    revision,
    issuer,
    business: 'inn',
    item: 'raw_fish',
    quantity: 3,
    deadlineTick: 200,
    budgetBronze: 30,
    kind: 'delivery',
    destination: 'kitchen',
    pickupSite: 'landing',
    status: action === 'accept' ? 'open' : 'yours',
    actions: [action],
    unlock: null,
  };
  network.innBoard =
    revision === null
      ? null
      : {
          position: { spaceId: 0, x: 0, y: 0 },
          board: {
            revision,
            notice: contractMarker + JSON.stringify({ offers: [offer], reputation: 2 }),
          },
        };
  showWork();
}
function studio() {
  main.replaceChildren();
  document.body.style.background = '#cbd4de';
  const controller = new StudioShellController(async () => {
    throw Error('offline');
  }, null);
  controller.navigate('/author/living-world');
  const bounds = { x: 0, y: 0, width: 740, height: 620 };
  const render = () =>
    buildLivingWorld({
      controller,
      route: controller.activeRoute(),
      bounds,
      workspaceBounds: bounds,
      controlsBounds: bounds,
      invalidate() {},
    });
  const press = (id) => pressKit(render(), 'lw-' + id);
  press('work-0');
  kitElement(render(), 'lw-field-payBronze').props.setValue('41');
  press('review');
  press('stage');
  const surface = render();
  for (const panel of Object.values(surface.kit)) {
    const root = new UiRoot({ art, scale: 1 });
    root.resize(400, 790);
    root.mount(panel);
    root.arrange();
    root.draw(canvas(400, 790));
  }
  return JSON.parse(kitElement(surface, 'lw-package').props.editor.snapshot().value);
}
window.fixture = {
  board,
  studio,
  project,
  press: pressWork,
  work: () => ({
    open: workBoard.open,
    words: workBoard.root.entries().map(({ element }) => element.label),
  }),
  phase: () => job.phase,
  state: () => ({
    replies,
    orders,
    visible:
      ui.root.entries().find((e) => e.element.id === 'dialogue.speech').element.props.visibleGlyphs ?? null,
  }),
};
