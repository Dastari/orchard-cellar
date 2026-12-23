# Terrain painter

Paints the picture of one map square of 16 x 16 tiles (512 px): bytes in, bytes out, the same bits in every
browser and in Node. It runs where the map is made (Studio, the publisher), never in a player's game.

- `src/cliffs/*.mjs` come unchanged from the art workshop. Fix a painter there, then copy the files again.
- `src/index.ts` is the only door. A new painter gets its own folder, `.d.mts` types, golden squares and an export here.
- `src/cliffs/data/golden.json` holds eight squares and the hash of their pictures. A change of a pixel needs a
  higher `VERSION` in `square.mjs` (it is part of a picture's name) and new hashes:
  `node packages/terrain-painter/src/cliffs/golden.mjs --write` in the workshop, where its test map lies.

## Ground

`src/ground/*.mjs` is the ground painter: sand, shades of grass, bare grounds, banks and seams. It reads five tiles
round the square, and `src/ground.ts` puts all of them into the picture's name. Open water stays clear.

Give it `level` as well and each height is painted by itself: a tile of another height counts as the nearest ground of
this one, looked for up to five tiles further out. It stays one picture in map tiles; whoever draws it lifts the tiles.

After a change in the workshop raise `VERSION` in `square.mjs`, run
`node families/ground/golden.mjs --write` there and copy the files and `data/golden.json` again.
