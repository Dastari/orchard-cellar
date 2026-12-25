import type { AtlasFrame } from '@orchard/ui';

/** Head and shoulders of a grown-up are a square of this many pixels (`drawFigurePortrait`). A child gets the same square, so their pixels are as large. */
export const FACE_PIXELS = 20;
/** The free edge round a portrait, both sides together. The square of a face fills its place. */
export const portraitEdge = (npcKind: string): number => npcKind.startsWith('child_') ? 0 : 2;

/** What a portrait shows of somebody with a sheet of their own: `cell` is one picture of the sheet, `visible` what is drawn in it. */
export function portraitFrame(npcKind: string, cell: AtlasFrame, visible: AtlasFrame, framing: 'full' | 'head'): AtlasFrame {
  // They stand on the lower edge of the square: a small child is small there as well.
  if (npcKind.startsWith('child_')) return { ...cell, x: cell.x + (cell.width - FACE_PIXELS) / 2, y: cell.y + cell.height - 8 - FACE_PIXELS, width: FACE_PIXELS, height: FACE_PIXELS };
  return framing === 'head' ? { ...visible, height: Math.ceil(visible.height * 0.64) } : visible;
}
