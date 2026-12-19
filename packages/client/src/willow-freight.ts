import {
  freightFrame,
  occupiedFreight,
  type Freight,
} from "@orchard/sim/living/freight";
import { TILE_SIZE_FIXED, TOPSIDE_SPACE_ID, tileTargetBounds, type CollisionMap } from "@orchard/sim";
import { paintCart } from "@orchard/ui/willow-cart-render";
import bramble from "../../assets/characters/horse_cf_bramble.sprite.json";

export function nearWillowCart(spaceId: number, position?: { x: number; y: number }) {
  return spaceId === TOPSIDE_SPACE_ID && !!position &&
    Math.hypot(position.x / TILE_SIZE_FIXED - 109.5, position.y / TILE_SIZE_FIXED - 445.5) <= 2;
}

type Row = { motion: string; item: string; quantity: number };
const donationHints = {
  keyboard: "BRAMBLE  [SHIFT+J] DONATE 2 APPLES",
  touch: "BRAMBLE  APPROACH TO DONATE",
  "touch-ready": "BRAMBLE  TAP DONATE 2 APPLES",
};

export function freightView(row: Row | null, hint: keyof typeof donationHints = "keyboard") {
  if (!row) return null;
  const vehicle: Freight = JSON.parse(row.motion);
  const frame = freightFrame(vehicle);
  const idle = vehicle.stage === "idle";
  const status = vehicle.state.obstruction
    ? "WAITING FOR " + vehicle.state.obstruction
    : frame.empty
      ? "RETURNING"
      : vehicle.stage === "turn"
        ? "PACKING"
        : frame.phase + " TO " + vehicle.state.job.toId;
  const name = idle
    ? donationHints[hint]
    : (
        "BRAMBLE  " +
        status +
        (frame.empty ? "" : "  " + row.quantity + " " + row.item)
      ).toUpperCase();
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
