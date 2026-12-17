import { expect, it } from "vitest";
import {
  createEmptyMapDocument,
  migrateMapDocumentV2,
  type MapDocumentV3,
} from "../packages/sim/src/index.js";
import { cartRun } from "../packages/sim/src/living/cart.js";
import { legs, surveyArchive } from "./willow-cart-proof.js";
import { willowCart, type Tile } from "./willow-cart.js";

function testRoads() {
  const base = migrateMapDocumentV2(
    createEmptyMapDocument({
      id: "yards",
      title: "Yards",
      width: 224,
      height: 480,
    }),
  );
  const cells: Record<string, MapDocumentV3["cells"][string]> = {};
  for (let y = 400; y <= 450; y++)
    for (let x = 105; x <= 210; x++)
      cells[x + "," + y] = { biome: "paving", surface: "dirt" };
  return willowCart({ ...base, cells });
}
const archive = process.env.WILLOWHARBOUR_BASE;
const routes = archive ? surveyArchive(archive).routes : testRoads();
const clear = () => undefined;
for (const [key, fromId, toId] of legs) {
  it(key + " holds the loaded bend, resumes and issues one receipt", () => {
    const route = routes[key],
      job = {
        townId: "willowharbour",
        jobId: key,
        lotId: "case-01",
        fromId,
        toId,
      };
    const run = cartRun(job, route);
    let state = run.initial;
    const step = (tile?: Tile) => {
      const result = run.advance(state, state.tick + 1, (p) =>
        p.join() === tile?.join() ? "occupied" : undefined,
      );
      state = result.state;
      return result.receipt;
    };
    const bend = route.poses.findIndex(
      (p) => p.cart[0] !== p.horse[0] && p.cart[1] !== p.horse[1],
    );
    expect(bend).toBeGreaterThan(0);
    const inside = route.poses[bend]!.swept.find(
      (t) => !route.poses[bend - 1]!.swept.some((p) => p.join() === t.join()),
    );
    expect(inside).toBeDefined();
    for (let i = 0; i < 32 + 8 * (bend - 1); i++)
      expect(step()).toBeUndefined();
    const before = run.sample(state);
    expect(before.custody).toBe("cart");
    step(inside);
    expect(state.obstruction).toBe("occupied");
    expect(run.sample(state)).toMatchObject({
      cart: before.cart,
      horse: before.horse,
      rolling: false,
    });
    state = JSON.parse(JSON.stringify(state));
    expect(run.advance(state, state.tick, clear).state).toEqual(state);
    expect(() =>
      run.advance(
        { ...state, job: { ...job, lotId: "other" } },
        state.tick + 1,
        clear,
      ),
    ).toThrow();
    for (
      let i = 0;
      i < route.poses.length * 8 && run.sample(state).phase === "travel";
      i++
    )
      expect(step()).toBeUndefined();
    expect(run.sample(state).phase).toBe("unload");
    for (const cell of [route.unload!.worker, route.unload!.load]) {
      expect(step(cell)).toBeUndefined();
      expect(state.obstruction).toBe("occupied");
      expect(run.sample(state).custody).toBe("cart");
    }
    for (let i = 0; i < 15; i++) expect(step()).toBeUndefined();
    expect(step()).toEqual({
      ...job,
      tick: state.tick,
      load: route.unload!.load,
    });
    expect(run.sample(state).custody).toBe(toId);
    expect(step()).toBeUndefined();
    expect(
      run.advance(JSON.parse(JSON.stringify(state)), state.tick + 1, clear)
        .receipt,
    ).toBeUndefined();
  });
}

it("collects the packing lot from the stable run's set-down tile", () => {
  const job = {
    townId: "willowharbour",
    jobId: "second",
    lotId: "case-01",
    fromId: "packing",
    toId: "freight",
  };
  const run = cartRun(job, routes.packingToFreight);
  const load = routes.stableToPacking.unload!.load;
  expect(run.sample(run.initial).pickup).toEqual(load.map((v) => v * 16 + 8));
  const held = run.advance(run.initial, 1, (tile) =>
    tile.join() === load.join() ? "occupied" : undefined,
  );
  expect(held.state.progress).toBe(0);
  expect(run.sample(held.state).custody).toBe("packing");
  expect(() =>
    cartRun(job, { ...routes.packingToFreight, status: "blocked" }),
  ).toThrow();
});
