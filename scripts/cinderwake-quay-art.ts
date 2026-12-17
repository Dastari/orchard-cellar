/** Regenerate the native quay kit with tsx scripts/cinderwake-quay-art.ts. */
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const sourcePalette = JSON.parse(
  readFileSync(
    new URL("../art/custom/cinderwake-quay.palette.json", import.meta.url),
    "utf8",
  ),
) as Record<string, string>;
const rows = (s: string) => s.trim().split(/\s+/);
function asset(name: string, ...frames: string[][]) {
  const ground = name.startsWith("tile_"),
    height = frames[0]!.length;
  return {
    name,
    category: ground ? "tiles" : "props",
    size: [frames[0]![0]!.length, height],
    anchor: [frames[0]![0]!.length / 2, height - 1],
    frames: { base: frames },
    frameKinds: { base: "variant" },
    importedFrom: "cinderwake-quay.palette.json",
    sourcePath: "art/custom/cinderwake-quay.palette.json",
    sourcePalette: Object.fromEntries(
      Object.entries(sourcePalette).filter(([k]) =>
        frames.flat().join("").includes(k),
      ),
    ),
    sourcePaletteMode: "exact",
    approved: true,
    tags: [
      "scenery.cinderwake",
      "native.manual-placement",
      /_(span|rail)$/.test(name)
        ? "scenery.bridge"
        : /_(crown|sedge)$/.test(name)
          ? "scenery.plant"
          : name.endsWith("_pile")
            ? "scenery.bridge.dock"
            : "scenery.dock",
    ],
    placement: {
      layer: ground ? "ground" : "object",
      footprint: [1, 1],
      blocksMovement: false,
      builderAvailable: false,
    },
  };
}
// Stagger the joints across repeats. Chip highlights stay local to each slab.
function bond(seed: number) {
  return Array.from({ length: 16 }, (_, y) =>
    Array.from({ length: 16 }, (_, x) => {
      const u = (x + (y >= 8 ? 8 : 0)) % 16,
        v = y % 8;
      if (v === 7 || u === 15) return "c";
      if (v === 6 || u === 14) return "h";
      if (v === 0) return u < 2 ? "h" : "j";
      if (u === 0) return "j";
      if ((u + v * 5 + seed * 7) % 31 === 0) return "h";
      if (u + v === 4 && seed !== 2) return "j";
      return seed === 1 && y < 8 ? "h" : "i";
    }).join(""),
  );
}
const coping = rows(`
abbbbbbbbbbbbbba
bgggggggggggggdb
bfeeeeeeeeefeedb
bfefeeeeeeeeeecb
bdddddddddddddcb
acccccccccccccba
abbbbbbbbbbbbbba
aaaaaaaaaaaaaaaa`);
const step = rows(`
jjjjjjjjjjjjjjjh
iiiiiiiiiiiiiiih
hhhhhhhhhhhhhhhc
cccccccccccccccb`);
const face = rows(`
deeeeedbdeeeeedb
cdddddcacdddddca
cddcddcacdcdddca
bcccccbabccdccba
bccbccbabcccccba
bbbbbbbabbbbbbba
abbbbabaaabbbbaa
aaaaaaaaaaaaaaaa`);
const rail = rows(`
bbbbbbbbbbbbbbbb
ffffffffffffffff
eeeeeeeeeeeeeeee
cccccccccccccccc
aaaaaaaaaaaaaaaa`);
const pile = rows(`
.....aaaaaa.....
....agggggfa....
...afeeeeedda...
...afeeeeddda...
...adeeeedcca...
...abddddccba...
...acbbbbbbca...
....adddccba....
....aedcdcba....
....aedcdcba....
....adccbcba....
....adccbcba....
...abbbbbbbba...
...affeeeedda...
...adddddccca...
...abcccccbba...
....aaaaaaaa....
`);
// Rear bough for an established blossom tree, rooted one tile behind its trunk.
// Layer leaf sprays in depth order so each lobe keeps its own shadow and rim.
function crown() {
  const pixels = Array.from({ length: 48 }, () => Array<string>(64).fill("."));
  for (let y = 16; y < 48; y++) {
    const x = 30 + Math.round(2 * Math.sin(y / 5));
    pixels[y]!.splice(x, 5, ..."aedca");
    if (y >= 26 && y <= 40) {
      const dx = 40 - y;
      pixels[y]!.splice(x - dx, 4, ..."adca");
      pixels[y]!.splice(x + dx, 4, ..."adca");
    }
  }
  const spray = rows(`
......aa...aa.....
...aaassaaassa....
..assrssssrssaaa..
..arsssssssssrssa.
.aasssssrsssssssa.
assrssssrssrsrrsa.
arsssrssrssssrrraa
.arsrrssrrsrrsrra.
.aqrrrrrqrrrrrqa..
..aqrrqrqrrqrqqa..
..aqqrqqprqqqpa...
...appqppqqppa....
....aappaapaa.....
......aa..........`);
  for (const [left, top] of [
    [15, 9],
    [29, 7],
    [23, 1],
    [22, 13],
    [6, 20],
    [37, 19],
    [2, 26],
    [12, 25],
    [44, 24],
    [34, 26],
  ] as const)
    spray.forEach((line, y) =>
      [...line].forEach((c, x) => {
        if (c !== ".") pixels[top + y]![left + x] = c;
      }),
    );
  return pixels.map((line) => line.join(""));
}
export const quayArt = [
  asset("prop_cf_quay_crown", crown()),
  asset("tile_cf_quay_bond", bond(0), bond(1), bond(2)),
  asset(
    "tile_cf_quay_coping",
    [...coping, ...face],
    ...["left", "right"].map((side) =>
      bond(0).map((line, y) => {
        const edge = coping.map((row) => row[y]).join("");
        return side === "left"
          ? edge + line.slice(8)
          : line.slice(0, 8) + [...edge].reverse().join("");
      }),
    ),
  ),
  asset("tile_cf_quay_stair", [...step, ...step, ...step, ...step]),
  asset(
    "tile_cf_quay_span",
    bond(0).map((line) => "bd" + line.slice(2)),
    bond(2),
    bond(0).map((line) => line.slice(0, 14) + "db"),
  ),
  asset(
    "tile_cf_quay_rail",
    [...rail, ...bond(0).slice(5)],
    [
      ...bond(2).slice(0, 8),
      ...rail,
      "dddddddddddddddd",
      "bbbbbbbbbbbbbbbb",
      "aaaaaaaaaaaaaaaa",
    ],
  ),
  asset(
    "prop_cf_quay_pile",
    [...Array<string>(15).fill("................"), ...pile],
    [
      ...pile.slice(0, 10),
      ...Array<string>(15).fill("....adccbcba...."),
      ...pile.slice(10),
    ],
  ),
  asset(
    "prop_cf_quay_freight",
    rows(`
.aaaaaaaaaaaaaa.
anoooooooooooona
annmmmmmmmmmmnma
anmmmmmmmmmmmmma
aooooooooooooona
alnnnnnnnnnnnnla
anollllllllnnnla
anommlmmlmnnmnla
anolmlmlmnnlmnla
anommlmlnnllmnla
anolmlmnnmmlmnla
anommlnnlmllmnla
anolmnnmlmmlmnla
annnnnnnnnnnnnla
alllllllllllllla
.aaaaaaaaaaaaaa.`),
  ),
  asset(
    "prop_cf_quay_sedge",
    rows(`
................
................
.........aa.....
....aa..asa.....
....ara.ara..aa.
.aa.arqaraq.asa.
.asa.aqaqa.ara..
..ara.aqa.arqa..
..aqraaqarqa....
...aqraprqa.aa..
.aa.aprppaara...
..arqapqpqqa....
...aqppppaa.....
.....abba.......
....aa..aa......
................`),
    rows(`
................
................
......aa........
..aa.aoa........
..anaana...aa...
...anama..aoa...
....anma.ana....
.aa..amaama.....
.ana.amama..aa..
..amanaamaana...
...almlmlmma....
....alllla......
.....alla.......
....aa.aaa......
................
................`),
  ),
];
if (import.meta.url === pathToFileURL(process.argv[1]!).href)
  for (const art of quayArt) {
    const ext = art.category === "tiles" ? "tile" : "sprite";
    writeFileSync(
      new URL(
        "../packages/assets/" +
          art.category +
          "/" +
          art.name +
          "." +
          ext +
          ".json",
        import.meta.url,
      ),
      JSON.stringify(art, null, 2) + "\n",
    );
  }
