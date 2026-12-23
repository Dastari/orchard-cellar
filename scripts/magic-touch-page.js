/* global document, window, location, fetch */
import {
  bootstrapContentRegistry,
  CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION,
  MAIN_HAND_INVENTORY_SLOT,
  runtimeProgression,
  spellBook,
  FIXED_UNITS_PER_PIXEL as U,
  TILE_SIZE_FIXED,
} from "@orchard/sim";
import { DbConnection, tables } from "@orchard/world-bindings";
import { loadUiKitArt } from "@orchard/ui/game";
import { WorldTouchInput } from "../packages/client/src/world-touch-input";
import { setPixelTextDensity } from "../packages/ui/src/pixel-ui";
import { SkillTreeUi, skillWindowRect } from "../packages/ui/src/skill-tree-ui";
import { loadGameplayUiSkin } from "../packages/ui/src/skin";

import {
  chargingSpell,
  SpellCaster,
  spellBarEntries,
} from "../packages/client/src/spell-bar";
import { SpellStage } from "../packages/client/src/spell-stage";
import { entityTargetAtWorldPoint } from "../packages/client/src/entity-targeting";

const registry = bootstrapContentRegistry();
const book = spellBook(registry);
const stage = new SpellStage();
const [art, skin] = await Promise.all([
  loadUiKitArt(),
  loadGameplayUiSkin(registry),
]);
const { token, identity } = await (await fetch("/identity")).json();
const connection = await new Promise((resolve, reject) => {
  DbConnection.builder()
    .withUri(location.origin)
    .withDatabaseName("orchard-magic-" + location.port)
    .withToken(token)
    .onConnect((client, user) =>
      user.toHexString() === identity
        ? resolve(client)
        : reject(Error("Unexpected identity")),
    )
    .onConnectError(() => reject(Error("Connection failed")))
    .build();
});
const { db, reducers } = connection;
await reducers.acknowledgeInventoryProtocol({
  version: CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION,
});
await reducers.heartbeat({ active: true });
const canvas = document.querySelector("#skills");
const field = document.querySelector("#field");
let touches = 0,
  acknowledged = 0;
document.addEventListener("pointerdown", (event) => {
  if (event.isTrusted && event.pointerType === "touch") touches++;
});
const tree = new SkillTreeUi(
  art,
  {
    purchase: async (nodeId) => {
      await reducers.purchaseSkillNode({ nodeId });
      acknowledged++;
    },
    reset: () => {
      throw Error("Unexpected reset");
    },
  },
  { artwork: skin.skillIcons, onClose: showField },
);
tree.root.bindCanvas(canvas);
// The game sets this for every frame, before it lays out its windows.
setPixelTextDensity(1, window.devicePixelRatio);
tree.setBounds(
  skillWindowRect(canvas.clientWidth, canvas.clientHeight, true),
  canvas.clientWidth,
  canvas.clientHeight,
  true,
);
const update = () =>
  tree.update({
    nodes: registry.compiled.skillNodes,
    progression: runtimeProgression(registry),
    tracks: [...db.ownPlayerSkillTracks.iter()],
    ranks: [...db.ownPlayerSkillNodes.iter()],
    balanceBronze: 0n,
  });
for (const table of [db.ownPlayerSkillTracks, db.ownPlayerSkillNodes]) {
  table.onInsert(update);
  table.onUpdate(update);
}
await new Promise((resolve, reject) =>
  connection
    .subscriptionBuilder()
    .onApplied(() => resolve())
    .onError(() => reject(Error("Subscription failed")))
    .subscribe([
      tables.ownPlayerSkillTracks,
      tables.ownPlayerSkillNodes,
      tables.worldClock,
      tables.magicCast,
      tables.ownPlayerContainerCells,
      tables.ownSpells,
      tables.ownStats,
      tables.playerPosition,
      tables.worldNpc,
      tables.worldCrop,
      tables.worldSoil,
    ]),
);
update();
const element = (id) =>
  tree.root.entries().find((entry) => entry.element.id === id)?.element;
// A skill is a plate on the road of a wide window and a line of the list on a phone.
const skill = (id) =>
  element(`skill:${id}`) ??
  element(`skills.now.${id}`) ??
  element(`skills.row.${id}`);
const target = (id) =>
  id.startsWith("skill:") ? skill(id.slice(6)) : element(id);
const tick = () => db.worldClock.id.find(0).authorityTick;
// The fixture owns the transition between book and flat test field, plus
// inventory selection. Only the production spell caster issues cast commands.
const actor = () => db.playerPosition.identity.find(connection.identity);
const casts = () =>
  [...db.magicCast.iter()].filter((c) => c.owner.toHexString() === identity);
const crops = [...db.worldCrop.iter()]
  .filter((c) => c.owner.toHexString() === identity)
  .sort((a, b) => a.tileX - b.tileX);
const enemy = () =>
  [...db.worldNpc.iter()].find(
    (n) => n.kind === "slime_small_red" && n.homeX === 676.5 * TILE_SIZE_FIXED,
  );
const commands = [];
let item = "",
  pointer;
async function select(slot) {
  await reducers.selectHotbar({ slot });
  item = [...db.ownPlayerContainerCells.iter()].find((row) =>
    slot === 0
      ? row.container === "hotbar" && row.index === 0
      : row.container === "equipment" && row.index === 3,
  )?.itemKind;
}
async function send(spell) {
  const npc = enemy();
  let target = 0n,
    x = pointer?.x ?? 0,
    y = pointer?.y ?? 0;
  if (spell === "fire") {
    const hit =
      npc &&
      entityTargetAtWorldPoint(x / U, y / U, [
        {
          target: { kind: "npc", id: npc.id },
          x: npc.x / U,
          y: npc.y / U,
          halfWidth: 8,
          height: 16,
        },
      ]);
    if (!hit) throw Error("Firebolt missed its touch target");
    target = hit.id;
    x = npc.x;
    y = npc.y;
  }
  await reducers.castSpellAt({ spell, x, y, target, observed: tick(), subject: "" });
  if (spell === "learn") {
    const before = tick();
    await select(MAIN_HAND_INVENTORY_SLOT);
    while (tick() <= before)
      await new Promise((resolve) => window.setTimeout(resolve, 50));
  }
  commands.push(spell);
}
const entries = () =>
  spellBarEntries(db.ownSpells.iter(), {
    tick: tick(),
    manaCenti: [...db.ownStats.iter()][0]?.manaCenti ?? 0,
    carried: [...db.ownPlayerContainerCells.iter()],
    offHand: null,
  }, book);
const caster = new SpellCaster({
  cast: send,
  cancel: () => send("cancel"),
  tell: (message) => {
    throw Error(message);
  },
  entries,
  charging: () => chargingSpell(db.magicCast.iter(), identity),
});
// Stand-ins for the hotbar slots, which the kit draws on the game canvas.
const slots = document.createElement("div");
slots.style.cssText = "position:absolute;bottom:0;display:flex";
document.body.append(slots);
function updateSlots() {
  const names = item === "aether_primer" ? ["learn"] : entries().map((e) => e.spell);
  if (names.join() !== [...slots.children].map((b) => b.dataset.spell).join())
    slots.replaceChildren(
      ...names.map((name) => {
        const button = document.createElement("button");
        button.style.cssText = "width:60px;height:48px";
        button.textContent = button.dataset.spell = name;
        button.onclick = () =>
          name === "learn" ? send(name) : caster.press(name);
        return button;
      }),
    );
  for (const button of slots.children)
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.spell === caster.armed),
    );
}

// Flat geometry with an actor-centred camera. Target markers are projected
// from subscribed rows, and taps use the inverse transform, not scripted aim.
const scale = 3;
const camera = () => ({
  x: actor().x / U - field.width / scale / 2,
  y: actor().y / U - field.height / scale / 2,
});
function marker(spell) {
  const view = camera();
  const x =
    spell === "rain" ? (crops[0].tileX + 0.5) * TILE_SIZE_FIXED : enemy().x;
  const y =
    spell === "rain"
      ? (crops[0].tileY + 0.5) * TILE_SIZE_FIXED
      : enemy().y - 8 * U;
  return { x: (x / U - view.x) * scale, y: (y / U - view.y) * scale };
}
let toolActions = 0,
  zoomChanges = 0;
const touch = new WorldTouchInput({
  canAct: () => !field.hidden,
  getZoom: () => scale,
  zoomTo: () => {
    zoomChanges++;
  },
  aim(point) {
    const view = camera();
    pointer = {
      x: Math.round((view.x + point.x / scale) * U),
      y: Math.round((view.y + point.y / scale) * U),
    };
  },
  tap: () => {
    toolActions++;
  },
  hold: () => {
    toolActions++;
  },
  releaseHold: () => {},
});
for (const type of [
  "pointerdown",
  "pointermove",
  "pointerup",
  "pointercancel",
]) {
  field.addEventListener(type, (event) => {
    if (!event.isTrusted || event.pointerType !== "touch") return;
    const point = {
      pointerId: event.pointerId,
      x: event.offsetX,
      y: event.offsetY,
    };
    if (type === "pointerdown") {
      touch.pointerDown(point, caster.pendingTarget);
      field.setPointerCapture(event.pointerId);
    } else if (type === "pointermove") touch.pointerMove(point);
    else touch.pointerUp(point, type === "pointercancel");
    event.preventDefault();
  });
}
function render() {
  if (field.hidden) return;
  slots.hidden = false;
  updateSlots();
  const ctx = field.getContext("2d"),
    view = camera(),
    player = actor();
  ctx.clearRect(0, 0, field.width, field.height);
  const spell = player.x / TILE_SIZE_FIXED > 600 ? "fire" : "rain";
  if (spell === "rain" || enemy()) {
    const point = marker(spell);
    ctx.fillStyle = spell === "rain" ? "#6f9a53" : "#b44743";
    ctx.fillRect(point.x - 20, point.y - 20, 40, 40);
    ctx.fillStyle = "white";
    ctx.textAlign = "center";
    ctx.fillText(
      spell === "rain" ? "Crop" : "Ember Slime",
      point.x,
      point.y + 35,
    );
  }
  const anchors = new Map([[identity, { x: player.x / U, y: player.y / U }]]);
  stage.update({
    rows: casts(),
    book,
    space: player.spaceId,
    tick: Number(tick()),
    anchors,
    project: () => 0,
    own: identity,
    centreX: player.x / U,
    centreY: player.y / U,
    calm: false,
  });
  const items = [];
  stage.enqueue(items, ctx, view.x, view.y, scale, 0);
  for (const item of items) item.draw();
  stage.compose(ctx, view.x, view.y, scale, { r: 255, g: 255, b: 255 }, false);
  window.requestAnimationFrame(render);
}
async function showField() {
  await select(
    [...db.ownPlayerContainerCells.iter()].some(
      (r) => r.itemKind === "aether_primer",
    )
      ? 0
      : MAIN_HAND_INVENTORY_SLOT,
  );
  field.width = canvas.clientWidth;
  field.height = canvas.clientHeight;
  canvas.style.visibility = "hidden";
  field.hidden = false;
  render();
}
function showBook() {
  field.hidden = true;
  canvas.style.visibility = "visible";
  slots.hidden = true;
  slots.replaceChildren();
  caster.disarm();
  tree.focus();
  tree.setBounds(
    skillWindowRect(canvas.clientWidth, canvas.clientHeight, true),
    canvas.clientWidth,
    canvas.clientHeight,
    true,
  );
}
window.magic = {
  marker,
  showBook,

  has: (id) => target(id) !== undefined,
  // Focus brings the element into view inside its scrolled page.
  rect(id) {
    const found = target(id);
    if (!found) return undefined;
    tree.root.focus.set(found, "pointer");
    tree.root.arrange();
    const { x, y, width, height } = found.clip,
      { zoom } = tree.root;
    return {
      x: x * zoom,
      y: y * zoom,
      width: width * zoom,
      height: height * zoom,
    };
  },
  state() {
    const progress = [...db.ownPlayerSkillTracks.iter()].find(
      (row) => row.track === "magic",
    );
    const light = casts().find((c) => c.spell === "wisp" && c.release);
    return {
      commands,
      duration: light ? Number(light.expires - light.impact) : 0,
      ready: casts().every(
        (c) => tick() >= c.release + (c.spell === "wisp" ? 40n : 5n),
      ),
      watered: crops.filter((c) => db.worldSoil.id.find(c.id).watered).length,
      enemyHealth: enemy()?.health,
      touches,
      toolActions,
      zoomChanges,
      acknowledged,
      xp: Number(progress.experience),
      spent: progress.spentPoints,
      selected: skill("magic_wisp_mastery")?.props.selected,
      status: skill("magic_wisp_mastery")?.props.skillState,
      addable: element("skills.add")?.disabled === false,
      learnable: element("skills.learn")?.disabled === false,
      rank:
        [...db.ownPlayerSkillNodes.iter()].find(
          (row) => row.nodeId === "magic_wisp_mastery",
        )?.rank ?? 0,
    };
  },
  close: () => connection.disconnect(),
};
