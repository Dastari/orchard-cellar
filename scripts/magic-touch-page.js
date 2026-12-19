/* global document, window, location, fetch */
import {
  bootstrapContentRegistry,
  CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION,
  MAIN_HAND_INVENTORY_SLOT,
  runtimeProgression,
} from "@orchard/sim";
import { DbConnection, tables } from "@orchard/world-bindings";
import { loadUiKitArt } from "@orchard/ui/game";
import { SkillTreeUi, skillWindowRect } from "../packages/ui/src/skill-tree-ui";
import { loadGameplayUiSkin } from "../packages/ui/src/skin";

const registry = bootstrapContentRegistry();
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
const canvas = document.querySelector("canvas");
let touches = 0,
  acknowledged = 0;
canvas.addEventListener("pointerdown", (event) => {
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
  { artwork: skin.skillIcons },
);
tree.root.bindCanvas(canvas);
tree.setBounds(
  skillWindowRect(canvas.clientWidth, canvas.clientHeight),
  canvas.clientWidth,
  canvas.clientHeight,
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
    ]),
);
update();
const element = (id) =>
  tree.root.entries().find((entry) => entry.element.id === id)?.element;
const tick = () => db.worldClock.id.find(0).authorityTick;
window.magic = {
  rect: (id) => element(id)?.rect,
  state() {
    const progress = [...db.ownPlayerSkillTracks.iter()].find(
      (row) => row.track === "magic",
    );
    return {
      touches,
      acknowledged,
      xp: Number(progress.experience),
      spent: progress.spentPoints,
      selected: element("skill:magic_wisp_mastery")?.props.selected,
      status: element("skill:magic_wisp_mastery")?.props.skillState,
      learn: element("skills.learn")?.label,
      disabled: element("skills.learn")?.disabled,
      rank:
        [...db.ownPlayerSkillNodes.iter()].find(
          (row) => row.nodeId === "magic_wisp_mastery",
        )?.rank ?? 0,
    };
  },
  async practice() {
    const cast = (spell) =>
      reducers.castSpell({ spell, x: 0, y: 0, target: 0n, observed: tick() });
    await reducers.selectHotbar({ slot: 0 });
    await cast("learn");
    const before = tick();
    await reducers.selectHotbar({ slot: MAIN_HAND_INVENTORY_SLOT });
    while (tick() <= before)
      await new Promise((resolve) => window.setTimeout(resolve, 50));
    await cast("wisp");
  },
  close: () => connection.disconnect(),
};
