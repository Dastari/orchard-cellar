// npx tsx scripts/willow-cart-proof.ts R14.json /tmp/cart [native Willowharbour capture.png]
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { createCanvas, GifEncoder, loadImage } from "@napi-rs/canvas";
import {
  HEARTH_ISLANDS,
  parseMapDocumentV3,
} from "../packages/sim/src/index.js";
import { cartRun } from "../packages/sim/src/living/cart.js";
import { paintCart } from "../packages/ui/src/willow-cart-render.js";
import { redesignWillowharbour } from "./redesign-willowharbour.js";
import { cartRoad, willowCart } from "./willow-cart.js";

function sprite(dir: string, name: string) {
  return JSON.parse(
    readFileSync(
      new URL(
        "../packages/assets/" + dir + "/" + name + ".sprite.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
}
export function surveyArchive(file: string) {
  const base = parseMapDocumentV3(readFileSync(file, "utf8"));
  const { document } = redesignWillowharbour(base, (name) => {
    const s = sprite(
      name.startsWith("building_") ? "buildings" : "props",
      name,
    );
    return {
      assetId: name.length + 1,
      anchor: s.anchor,
      width: s.size[0],
      height: s.size[1],
      group: "base",
      kind: "state",
      frames: 1,
      blocksMovement: false,
      collision: [],
      registryRevision: "proof",
    };
  });
  return { routes: willowCart(document), road: cartRoad(document) };
}
export const legs = [
  ["stableToPacking", "stable", "packing"],
  ["packingToFreight", "packing", "freight"],
] as const;
async function proof(file: string, out: string, capture?: string) {
  const { routes, road } = surveyArchive(file);
  const horse = sprite("characters", "horse_cf_bramble");
  const background = capture ? await loadImage(capture) : null;
  const island = HEARTH_ISLANDS.willowharbour;
  const w = 176,
    h = 128,
    canvas = createCanvas(w, h),
    ctx = canvas.getContext("2d");
  const sheet = createCanvas(w * 5, h * 2);
  for (const [row, [key, fromId, toId]] of legs.entries()) {
    const run = cartRun(
      { townId: "willowharbour", jobId: key, lotId: "case-01", fromId, toId },
      routes[key],
    );
    const gif = new GifEncoder(w, h);
    let state = run.initial,
      column = 0;
    for (;;) {
      const f = run.sample(state);
      const ox = Math.round(w / 2 - (f.cart[0] + f.horse[0]) / 2),
        oy = Math.round(h / 2 + 6 - (f.cart[1] + f.horse[1]) / 2);
      ctx.save();
      ctx.translate(ox, oy);
      if (background)
        ctx.drawImage(background, island.minX * 16, island.minY * 16);
      else
        for (let y = Math.floor(-oy / 16); y * 16 < h - oy; y++)
          for (let x = Math.floor(-ox / 16); x * 16 < w - ox; x++) {
            ctx.fillStyle = road([x, y]) ? "#65845e" : "#c09975";
            ctx.fillRect(x * 16, y * 16, 16, 16);
            ctx.fillStyle = "#40243328";
            ctx.fillRect(x * 16, y * 16, 16, 1);
            ctx.fillRect(x * 16, y * 16, 1, 16);
          }
      paintCart(ctx as unknown as CanvasRenderingContext2D, f, horse);
      ctx.restore();
      gif.addFrame(canvas.data(), w, h, {
        delay: f.phase === "delivered" ? 1000 : 60,
      });
      if (
        [
          state.tick === 8,
          state.tick === 26,
          f.wheel >= 64,
          f.cart[0] !== f.horse[0] && f.cart[1] !== f.horse[1],
          f.phase === "delivered",
        ][column]
      ) {
        sheet.getContext("2d").drawImage(canvas, column++ * w, row * h);
      }
      if (f.phase === "delivered") break;
      const step = run.advance(state, state.tick + 1, road);
      state = step.state;
      if (state.obstruction) throw Error(state.obstruction);
      if (step.receipt) console.log(step.receipt);
    }
    writeFileSync(out + "-" + key + ".gif", gif.finish());
  }
  writeFileSync(out + ".png", sheet.toBuffer("image/png"));
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [file, out, capture] = process.argv.slice(2);
  if (!file || !out) throw Error("Expected R14 map and output prefix");
  await proof(file, out, capture);
}
