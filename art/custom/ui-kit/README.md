# Window frames, machine windows and kit parts

Original project drawings, approved by the owner on 22 December 2026 (wiki
`Decisions/UI-D2`): ten window frames with their title plates, buttons, tabs, bars,
status strips, cards, small symbols, the machines at work and the belts and pipes
beside them.

- Each picture here is a strip of the base frames, at one art pixel per base pixel.
  `packages/assets/ui/<name>.sprite.json` holds the same pixels for the atlas.
- `packages/assets/detail/ui/<name>.hd2.png` is the same strip at two pixels per base
  pixel. This is the approved drawing; displays that enlarge the interface use it.
- The base pictures are the detail drawings at half size with near colours joined, so
  they stay readable on coarse displays.
- All files are 8-bit RGBA PNGs: the atlas builder reads nothing else.

Slices, sizes and the names the kit uses are in `packages/ui/src/kit/skin/kit-manifest.ts`.
