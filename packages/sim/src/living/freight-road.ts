import { deckAt } from "../deck.js";
import { deckCharAt } from "../map-decks.js";
import type { CollisionMap } from "../state.js";
import { tileTargetBounds } from "../tile-targeting.js";
import { occupiedFreight, type Freight } from "./freight.js";

type Decks = Pick<CollisionMap, "decks">;

/** What a deck is to the freight cart: `undefined` where there is none, so that the ground has to answer; `true` where it is as good as a paved road,
 * that is its floor, as low as all of the road, and strong enough for carts. */
export function deckIsRoad(map: Decks, tileX: number, tileY: number): boolean | undefined {
  const deck = deckAt(map, tileX, tileY);
  return deck === undefined ? undefined : deckCharAt(deck, tileX, tileY) === "." && deck.height === 0 && deck.bears === undefined;
}

/** What the team puts in the way of others. On a deck it lets people by, as every cart does there: what stands in the way is known for the ground only,
 * and below the deck a boat has its way. */
export const freightBody = (vehicle: Freight, map: Decks) =>
  occupiedFreight(vehicle).flatMap(([tileX, tileY]) => deckAt(map, tileX, tileY) === undefined ? [tileTargetBounds({ tileX, tileY })] : []);
