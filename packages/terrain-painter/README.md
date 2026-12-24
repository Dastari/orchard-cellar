# Terrain painter

Paints the picture of one map square of 16 x 16 tiles (512 px): bytes in, bytes out, the same bits in every
browser and in Node. It runs where the map is made (Studio, the publisher). A player's game only loads the finished
pictures, with one exception: the land of a farm is different for every place and every stair, so the game paints that
itself, in a worker that starts with the first farm (`packages/client/src/farm-paint.ts`).

- `src/cliffs/*.mjs` come unchanged from the art workshop. Fix a painter there, then copy the files again.
- `src/index.ts` is the only door. A new painter gets its own folder, `.d.mts` types, golden squares and an export here.
- `src/cliffs/data/golden.json` holds nine squares and the hash of their pictures. A change of a pixel needs a
  higher `VERSION` in `square.mjs` (it is part of a picture's name) and new hashes:
  `node packages/terrain-painter/src/cliffs/golden.mjs --write` in the workshop, where its test map lies.

Where lands meet, `kind` answers with shares instead of a name: `meetLands(...).mix` with the rock of each land added,
`[{ land: 'green', share: 0.7, rock: 'layers' }, { land: 'snow', share: 0.3 }]`. Rim, foot and plants follow the ground
through the same `tileLand`, so give the names of `LAND_TABLE`; the open wall changes block by block. No pair is
mentioned anywhere. `rock-meets-*.test.ts` try every pair of rocks and some threes: a third of them on every pull request, the rest every night.

## Built stairs

`src/built.ts` (import `@orchard/terrain-painter/built`) paints stairs that people build: wood or cut stone, from the
south, the east or the west, over any number of steps. It works on the finished tiles of the wall painter and changes
nothing in `src/cliffs`. Its drawings are in `src/built/stairs.mjs`; raise `BUILT_VERSION` with every change of a pixel.

## Ground

`src/ground/*.mjs` is the ground painter: sand, shades of grass, bare grounds, banks and seams. It reads five tiles
round the square, and `src/ground.ts` puts all of them into the picture's name. Open water stays clear.

Give it `level` as well and each height is painted by itself: a tile of another height counts as the nearest ground of
this one, looked for up to five tiles further out. It stays one picture in map tiles; whoever draws it lifts the tiles.

After a change in the workshop raise `VERSION` in `square.mjs`, run
`node families/ground/golden.mjs --write` there and copy the files and `data/golden.json` again.

## Forest

`src/wood.ts` paints dense forest (wiki: Roadmap/Biomes and Terrain Sets). It is an entry of its own, `@orchard/terrain-painter/wood`: whoever paints only
ground and cliffs does not load it. Give it the forest tiles of a map (`forest` parts: a kind of
`WOOD_KINDS`, or `under` for a way below the crowns) and heights; it plants whole trees by rule and hands over one finished picture of the square,
sorted by feet. The tiles are the ground the trunks stand on: they block, and crowns reach over the open ground around, up to a dozen tiles north.

- `edges` lists the map tiles that differ from the rule "a forest tile is closed whole, any other tile is open", in the form of the map's `solid`
  part. `0000` on a forest tile means that nothing of it is closed. Another kind of tree has other trunks, so a forest that changes its kind needs its
  edges again.
- The inside of a forest is cut from one closed roof for each kind (`paintWoodRoof`), so its squares hold next to nothing of their own.
- The trees come as finished sheets, `src/wood/data/<kind>.png` and `.json`. `readWoodSet` reads them without a canvas, so every browser gets the same bytes.
  The programs that draw them stay in the workshop: `node families/ground/woodpack.mjs <directory>`.
- `src/wood/wood*.mjs` come from the workshop's `families/cliffs`; only their imports of the cliff files differ. After a change raise `VERSION` in
  `woodsquare.mjs`, run `node families/cliffs/woodgolden.mjs --write` there, copy the files and take its `data/wood-golden.json` as `src/wood/golden.json`.

## Lands

`src/land.ts` paints maps with every land: 47 grounds, any beside any other, thirteen waters with their banks, and paths
for nine lands. No picture is made for a pair: each ground has one edge, and what lies under it shows through. Names are
in `LAND_GROUNDS`, `LAND_WATERS` and `LAND_PATHS`. Every ground carries, dark cracked ice too; water is closed to feet unless
boards lie on it (`landCarries`). Boardwalks (`swamp.boards` and so on) are the only path that also lies on water.
A paved place up to three tiles wide is lively, a wider one calms down towards its middle, so paths are read ten tiles
round the square and everything else five.

`LAND_TABLE` (`src/ground/table.mjs`) is the one table of lands: grounds, paths, waters, rocks, woods, plants and small
things of each. `meetLands` turns a map that only says which land a tile is into ground, water and path for
`paintLandSquare`. Between two lands lies a belt of 0 to 8 tiles in which each thins out into the other; `mix` gives the
shares for trees and plants. Anyone who must agree with the ground asks `settledLand`: it is `tileLand`, except that no land
lies alone on a single tile. Lava makes its own bank in every land, and where it
meets other water it ends in black pillows, foam and steam. No pair is mentioned anywhere, so a new land is one more row. `meet-pairs.test.ts` tries every pair, `meet-triples.test.ts` every third group of three.
A land marked `draft` waits for the owner's yes and does not belong on a map that players see.

A tile with a `level` below 0 lies in a hollow: `paintLandSquare` lays shade over it (`src/ground/sunk.mjs`), more with
every step down, most under the near rim and beside the left wall. Open water darkens as well.
Levels may be below 0 in both painters: the walls of a hollow come from `paintWallSquare`, the shade on its floor from
`paintLandSquare`. Give the walls the finished, shaded picture as `ground`, or the rim of an inner pit stays light. Land is
always fully solid (alpha 255); every px that lets something through is water. `wallSquareKey` changes with the shade by
itself, but not with paths and small things of the ground: put the ground squares' own names into the name of the walls.

Open green land, beach and desert show the same things in the same places with both painters.
One map is painted by `paintGroundSquare` or by `paintLandSquare`, never by both: their shores differ.

After a change in the workshop raise `VERSION` in `layer-square.mjs`, run `node families/ground/layer-golden.mjs --write`
there and copy the files and `data/layer-golden.json` again.

## The sea

`src/sea/*.mjs` paints open water, over the ground of its square: land stays clear. `seaOfMap` turns a whole map into
numbers for each tile (way to the nearest land, how sandy the shore, climate), and `paintSeaSquare` reads those of its own
square. Its second picture, `shore`, says for each pixel near land how far away it is; the game makes the moving wash from
it. Far from land the picture repeats, so a few of them serve the whole open sea.

A name has two halves: the shape of the water, and everything that only changes its colours. After a change of the map a
picture whose shape still fits may stay until somebody paints it again (`sameSeaShape`).

After a change in the workshop raise `VERSION` in `square.mjs`, run `node families/ocean/golden.mjs --write` there and copy
`square.mjs`, `fields.mjs`, `golden.mjs` and `golden.json`.
