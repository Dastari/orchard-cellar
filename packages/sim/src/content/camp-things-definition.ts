/** What stands about where people live or camp outdoors: a fire, crates, a boat on the sand. The world puts it there and nobody can take it away. */
export interface CampThing {
  readonly object: `object:${string}`;
  /** The first tile of its footprint, as for anything somebody places. */
  readonly tileX: number;
  readonly tileY: number;
}
const MAP_TILES = 8_192, OBJECT = /^object:[a-z0-9]+(?:_[a-z0-9]+)*$/u;

export function parseCampThings(value: unknown): readonly CampThing[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 24) throw new Error('$.things: expected 1 to 24 entries');
  return value.map((entry: unknown, index) => {
    const path = `$.things[${index}]`; if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) throw new Error(`${path}: expected object`);
    const { object, tileX, tileY, ...rest } = entry as Record<string, unknown>;
    if (Object.keys(rest).length > 0) throw new Error(`${path}.${Object.keys(rest)[0]}: unknown field`);
    if (typeof object !== 'string' || !OBJECT.test(object)) throw new Error(`${path}.object: expected an object`);
    for (const [name, tile] of [['tileX', tileX], ['tileY', tileY]] as const) if (!Number.isSafeInteger(tile) || (tile as number) < 0 || (tile as number) >= MAP_TILES) throw new Error(`${path}.${name}: expected a tile`);
    return { object: object as `object:${string}`, tileX: tileX as number, tileY: tileY as number };
  });
}
