import {
  freightFrame,
  occupiedFreight,
  type Freight,
} from "@orchard/sim/living/freight";
import { combatSegmentObstructed, TILE_SIZE_FIXED, TOPSIDE_SPACE_ID, tileTargetBounds, type CollisionMap } from "@orchard/sim";
import { paintCart } from "@orchard/ui/willow-cart-render";
import type { WorldInteraction } from "./world-interactions.js";
import bramble from "../../assets/characters/horse_cf_bramble.sprite.json";

const PAD = { x: 109.5 * TILE_SIZE_FIXED, y: 445.5 * TILE_SIZE_FIXED };
/** The question the world asks before it takes the apples: at most two tiles off, and nothing in between. */
export function nearWillowCart(spaceId: number, position?: { x: number; y: number }, collision?: CollisionMap) {
  return spaceId === TOPSIDE_SPACE_ID && !!position && Math.hypot(position.x - PAD.x, position.y - PAD.y) <= 2 * TILE_SIZE_FIXED
    && !(collision && combatSegmentObstructed(position, PAD, collision));
}

/** Giving apples to the cart is an action like any other: the key, or the button of the thumb. It never takes the key from a person or a door. */
export function willowCartInteractions(free: boolean, donate: () => void): WorldInteraction<never>[] {
  return free ? [{ kind: "willow-cart", stableId: "willow-cart", ...PAD, last: true, prompt: "[E] Donate 2 apples", activate: donate }] : [];
}

type Row = { motion: string; item: string; quantity: number };
const donationHints = {
  keyboard: "Bramble  Donate 2 apples",
  touch: "Bramble  Approach to donate",
  "touch-ready": "Bramble  Donate 2 apples",
};

export function freightView(row: Row | null, hint: keyof typeof donationHints = "keyboard") {
  if (!row) return null;
  const vehicle: Freight = JSON.parse(row.motion);
  const frame = freightFrame(vehicle);
  const idle = vehicle.stage === "idle";
  const status = vehicle.state.obstruction
    ? "Waiting for " + vehicle.state.obstruction
    : frame.empty
      ? "Returning"
      : vehicle.stage === "turn"
        ? "Packing"
        : frame.phase + " to " + vehicle.state.job.toId;
  const name = idle
    ? donationHints[hint]
    : "Bramble  " +
      status +
      (frame.empty ? "" : "  " + row.quantity + " " + row.item);
  return { vehicle, frame, idle, name };
}
let previous:
  { map: CollisionMap; key: string; result: CollisionMap } | undefined;
export function freightCollision(row: Row | null, map: CollisionMap) {
  const view = freightView(row);
  if (!view) return map;
  const body = occupiedFreight(view.vehicle).map(([tileX, tileY]) =>
    tileTargetBounds({ tileX, tileY }),
  );
  const key = JSON.stringify(body);
  if (previous?.map === map && previous.key === key) return previous.result;
  const result = { ...map, obstacles: [...(map.obstacles ?? []), ...body] };
  previous = { map, key, result };
  return result;
}
export function drawFreight(
  context: CanvasRenderingContext2D,
  view: NonNullable<ReturnType<typeof freightView>>,
  cameraX: number,
  cameraY: number,
  scale: number,
) {
  context.save();
  context.translate(-Math.round(cameraX * scale), -Math.round(cameraY * scale));
  context.scale(scale, scale);
  paintCart(context, view.frame, bramble);
  context.restore();
}
