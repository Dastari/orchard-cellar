/**
 * The closed woods around the places of the main island, as a map change of its own: behind Bob's farm and down its western side, at the road east of it, between
 * Fin's lake and the northern beach, along the west of the lake and at its south-eastern corner. The drawings of the two places show them; beyond the rim of a
 * drawing they go on until they thin out by themselves. Everything else is as in the first woods (scripts/main-island/woods.ts).
 * Comes after `bob-farm` and `fin-dock`: their cliffs, paths and things are what these woods keep away from.
 *   npx tsx scripts/main-island/place-woods.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 */
import { pathToFileURL } from 'node:url';
import { main, type WoodScheme } from './woods.js';

export const PLACE_WOODS: WoodScheme = {
  label: 'the woods around the farm and the lake', rocks: {}, leftOut: [], glades: [], shore: 0,
  woods: [
    { name: 'behind the farm', kinds: ['mixed', 'pine'], fray: 3, outline: [[352, 357], [356, 352], [364, 350], [374, 351], [384, 350], [393, 351], [398, 354], [397, 361], [363, 361], [363, 370], [361, 374], [357, 371], [354, 365]] },
    { name: 'at the road beside the farm', kinds: ['pine', 'mixed'], fray: 2, outline: [[403, 361], [408, 360], [411, 364], [409, 371], [405, 374], [402, 372], [401, 366]] },
    { name: 'between lake and beach', kinds: ['mixed', 'pine'], fray: 1.5, outline: [[374, 296], [384, 294], [396, 294], [410, 295], [426, 294], [434, 295], [437, 299], [428, 299], [410, 298], [396, 298], [378, 299]] },
    { name: 'west of the lake', kinds: ['pine', 'mixed'], fray: 2, outline: [[386, 306], [393, 307], [392.5, 312], [394, 315], [392, 320], [393, 326], [393, 337], [388, 337], [386, 330], [383, 322], [384, 314]] },
    { name: 'at the corner of the lake', kinds: ['pine', 'mixed'], fray: 2, outline: [[425, 321], [431, 317], [436, 320], [435, 325], [430, 326], [427, 330], [424, 332]] },
  ],
  // The road of the farm and the way round the lake stay open, with room for whoever walks there.
  ways: [
    { room: 'path', line: [[402, 356], [401, 361], [399, 366], [397, 372], [396, 380]] },
    { room: 'thin', line: [[395, 301], [386, 299], [376, 296], [360, 293]] },
  ],
};
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2), PLACE_WOODS);
