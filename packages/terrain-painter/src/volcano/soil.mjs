/**
 * Which ground a tile of the volcanic land has. The map only says ash or lava; the rest follows from the place: cooled lava along the rivers, cinders further on,
 * black sand behind the sea cliffs, ash everywhere else. x, y: map tile. fire, sea: tiles to the nearest lava and to the nearest sea, both only near ones, else any large number.
 */
import { noise2 } from '../ground/fields.mjs'; import { hash } from '../cliffs/core.mjs';
/** No sulphur: it belongs to hot pools, and the map has none in this land. As far as fire and sea are asked for. */
export const REACH = 4;
export function soil(x, y, fire, sea = 99) {
  const d = fire + (hash(x, y, 964) - .5) * .7, a = noise2(x * 32, y * 32, 190, 961), c = noise2(x * 32, y * 32, 120, 963);
  if (d < 1.6 + a * 2.6) return 'lavarock'; if (sea + (hash(x, y, 965) - .5) * .7 < .7 + c * 3.4) return 'blacksand'; if (a > .69 || d < 5 && a > .5) return 'cinder'; return 'ash';
}
