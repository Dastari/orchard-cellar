import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parseMapDocumentV3 } from "../packages/sim/src/index.js";
import { harbourPath, harbourSupper } from "./harbour-supper.js";

it("avoids a one-way shortcut so the porter can return a cancelled lot", () => {
  const from = { tileX: 160, tileY: 400 },
    to = { tileX: 161, tileY: 400 };
  const route = harbourPath(
    (x, y, dx) => !(x === 161 && y === 400 && dx === -1),
    from,
    to,
  );
  expect(route).toEqual([
    from,
    { tileX: 160, tileY: 399 },
    { tileX: 161, tileY: 399 },
    to,
  ]);
});

it("cannot take a shortcut outside Willowharbour or start inside an obstacle", () => {
  const from = { tileX: 160, tileY: 400 };
  expect(harbourPath(() => true, from, { tileX: 416, tileY: 416 })).toBeNull();
  expect(harbourPath(() => false, from, from)).toBeNull();
  expect(
    harbourPath((_x, _y, dx, dy) => dx === 0 && dy === 0, from, {
      tileX: 161,
      tileY: 400,
    }),
  ).toBeNull();
});

const candidate = process.env.HARBOUR_SUPPER_MAP;
it.skipIf(!candidate)(
  "connects both outdoor homes and the fish desk to Nell's indoor station",
  () => {
    const report = harbourSupper(
      parseMapDocumentV3(readFileSync(candidate!, "utf8")),
    );
    expect(report.travel).not.toBeNull();
    expect(report.paths.receiving?.at(-1)).toMatchObject({
      tileX: 189,
      tileY: 393,
    });
    expect(report.paths.door?.at(-1)).toMatchObject({ tileX: 165, tileY: 390 });
    expect(report.paths.kitchen.at(-1)).toMatchObject({ tileX: 17, tileY: 13 });
    expect(report.scenarios.map((s) => s.selected)).toEqual([
      "Wren",
      "Otto",
      null,
      "Wren",
    ]);
    expect(report.scenarios.map((s) => s.served)).toEqual([6, 6, 3, 3]);
    expect(report.regular.served).toBeLessThan(6);
    expect(report.vacantLanding).toMatchObject({
      interruption: "landing vacant",
      receipt: null,
      landing: 3,
    });
    expect(
      report.vacantLanding.timeline.some((t) => t.event === "pickup"),
    ).toBe(false);
    expect(report.vacantKitchen).toMatchObject({
      interruption: "kitchen vacant",
      receipt: null,
      landing: 3,
    });
    expect(report.vacantKitchen.timeline.at(-1)?.event).toBe("return");
  },
  60000,
);
