// The page tab that closes a book: it stands on the book's top edge and lifts when hovered or focused.
import { drawArt } from '../../art-density.js';
import { containsPoint } from '../../geometry.js';
import { uiFixed } from '../layout/box.js';
import { UiElement } from '../runtime/element.js';
import type { UiLoadedSkinFamily } from '../skin/load.js';
import { paintUiSkin, uiSkinFrame } from './art.js';

/** Draws an upright page tab `height` px tall whose foot sits at `bottom`: the rounded head keeps
 * its authored rows and the plain body band repeats downward, so tabs can stand taller than the sprite. */
export function paintUiBookTab(context: CanvasRenderingContext2D, family: UiLoadedSkinFamily, key: string, x: number, bottom: number, height: number): void {
  const entry = family[key], source = entry && uiSkinFrame(entry); if (!entry || !source) return;
  const head = key.endsWith('_raised') ? 5 : 8, band = source.height - 1;
  const top = bottom - height;
  drawArt(context, entry.asset.image, source.x, source.y + (key.endsWith('_raised') ? 0 : 3), source.width, head, x, top, source.width, head);
  drawArt(context, entry.asset.image, source.x, source.y + band, source.width, 1, x, top + head, source.width, Math.max(0, height - head));
}

/** Upright page tab with a red cross on the book's top edge; it lifts when hovered or focused. */
export function uiBookTabClose(options: { readonly label: string; readonly onPress: () => void; readonly id?: string }): UiElement {
  let pressed = false;
  return new UiElement({ id: options.id, kind: 'button', label: options.label, focusable: true, pointerMode: 'capture',
    style: { width: uiFixed(20), height: uiFixed(28), shrink: 0 },
    onPointer(event, element) {
      if (event.type === 'down' && event.button === 0) { pressed = true; event.capture(); element.invalidateRoot?.(false); return true; }
      if (event.type === 'up' && pressed) { pressed = false; event.release(); element.invalidateRoot?.(false); if (containsPoint(element.clip, event.point)) options.onPress(); return true; }
      if (event.type === 'cancel') { pressed = false; event.release(); return true; }
      return pressed;
    },
    onKey(event) { if (event.key === 'Enter' || event.key === ' ') { options.onPress(); return true; } return false; },
    paint(element, { context, art, hovered, focused }) {
      if (!art) return;
      // The foot tucks 4px behind the cover; hovering or focusing lifts the tab three pixels.
      const r = element.rect, raised = (hovered || focused) && !pressed, height = raised ? r.height : r.height - 3;
      const x = r.x + Math.floor((r.width - 20) / 2);
      paintUiBookTab(context, art.skin.book, raised ? 'tab.cream_raised' : 'tab.cream', x, r.y + r.height, height);
      paintUiSkin(context, art.skin.icon, 'glyph.cross.red', { x: x + 2, y: r.y + r.height - height + 3, width: 16, height: 16 });
    },
  });
}
