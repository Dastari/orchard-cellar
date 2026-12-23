---
name: pixel-art
description: Draw or judge anything the Orchard & Cellar world shows — buildings, trees, fences, furniture, creatures, tiles, effects — and review art PRs. Use whenever creating or editing a visual asset (*.sprite.json, *.tile.json, *.hd2.png, *.hd4.png), a colour ramp or a seasonal remap. The Art Bible on the wiki holds the rules; this skill is the working procedure.
---

# Drawing for Orchard & Cellar

**The [Art Bible](https://wiki.orchard.dastari.net/Art/Art%20Bible) is the one source for how the game looks.** Read its
first page and look at the pictures before you draw. If this skill, an old page or a comment says something else, the
bible wins. The standard is the mage tower, the new cliffs and the new ground. Warm places are warm; dark magic and grim
places fit; no blood.

| Question | Page |
|---|---|
| How big, how lit, what lies in front | [Scale and Light](https://wiki.orchard.dastari.net/Art/Art%20Bible/Scale%20and%20Light) |
| Which colours | [Colour](https://wiki.orchard.dastari.net/Art/Art%20Bible/Colour), as data in `packages/assets/art-bible/ramps.json` |
| How to draw stone, wood, roofs, cloth, leaves | [Materials and Recipes](https://wiki.orchard.dastari.net/Art/Art%20Bible/Materials%20and%20Recipes) |
| Movement, seasons, wear | [Motion, Seasons and Wear](https://wiki.orchard.dastari.net/Art/Art%20Bible/Motion,%20Seasons%20and%20Wear) |
| Is this asset good enough, and who redraws it | [Audit](https://wiki.orchard.dastari.net/Art/Art%20Bible/Audit) |
| File formats, import, atlas | [Asset Pipeline](https://wiki.orchard.dastari.net/Art/Asset%20Pipeline) |

Interface art follows the [UI Style Guide](https://wiki.orchard.dastari.net/UI/Style%20Guide).

## What a drawing is

- World art is drawn by our own deterministic programs at 32 px per tile (`*.hd2.png`; pictures for bags also at 64 px,
  `*.hd4.png`). Nothing is copied, nothing random, no gradients, no soft edges.
- Every pixel is solid, clear, or the ground shadow `#00000064`. No pure black.
- The JSON beside it keeps the 16 px version, feet, anchor, collision, frame names and counts. **A redraw never changes
  those.**

## Procedure

1. **Look first.** Open the asset's neighbours, the reference scene and its line in the audit. Ask Agent Mail who works
   on that group.
2. **Large shapes.** Build the thing from parts with a lit side (upper left) and a dark side (lower right). Render it at
   game size beside a person. If the form is lost when you squint, do not go on.
3. **Material.** Pick three to five ramps. Stay inside a ramp; vivid colour on about one pixel in ten at most.
4. **Wear and use.** Uneven heads, split grain, moss where water runs, and one thing that tells who uses it.
5. **Look again,** at game size on real ground, by day and by night, ten in a row if it repeats. Name the single worst
   fault in one sentence, mend it, look again. Trust the picture, never your idea of it.
6. **Check.** `npm run assets:bible` and `npm run assets:validate` must pass.
7. **Show it to the owner before it goes into the game:** today above, new below, day and night. Then mark the job as done
   in the audit.

`npm run assets:render <name>` shows an asset enlarged beside its neighbours with all its frames.

## Reference & generated images

- Study material lives in `references/art-inspiration/` (CC0 packs, concept
  images). Read them for silhouette/technique ideas while drawing. Never copy
  pixels from them into deliverables; never ship them.
- If you have image generation available, use it only for concept reference, or
  feed a generation through `npm run assets:import` to get a palette-snapped
  *draft* grid — a draft still requires every pass below plus the review loop.
  Policy details: [wiki: Art/Asset Pipeline](https://wiki.orchard.dastari.net/Art/Asset%20Pipeline) (AI-source imports).

## Old 16 px drawings

Files that still use the 55 colours of `packages/assets/palette.json` keep their rules: only palette keys and the markers
`W X Y Z`, seasonal variants from `packages/assets/seasons.json`, and never a palette change to make a sprite pass. Frame
counts and speeds are fixed for each kind. Left is right mirrored, except for held tools and uneven hair.

## Common faults

- Wallpaper: the same tile, stone or post again and again.
- One even colour over a whole roof or crown.
- Light from the wrong side, or no dark side at all.
- Even bands of shade around a shape.
- Vivid colour everywhere, so nothing draws the eye.
- A thing without weight: no contact shadow, nothing that laps over its foot.

Fill in the check list from [Checking New Art](https://wiki.orchard.dastari.net/Art/Art%20Bible/Checking%20New%20Art) in
your PR, with a picture.
