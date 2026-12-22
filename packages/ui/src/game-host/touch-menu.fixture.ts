import type { UiRoot } from '../kit/runtime/root.js';
import type { UiElement } from '../kit/runtime/element.js';

/** Swipe the window margin until the target is visible, then tap its centre. */
export function touchMenu(root: UiRoot) {
  const finger = (type: 'down' | 'move' | 'up', x: number, y: number) =>
    root.pointer({ type, point: { x: x * root.zoom, y: y * root.zoom }, pointerId: 1, button: 0, pointerType: 'touch', isPrimary: true });
  return (target: string | UiElement) => {
    root.arrange();
    const node = typeof target === 'string' ? root.entries().find(e => e.element.id === target)!.element : target;
    for (let attempt = 0; attempt < 12; attempt++) {
      const { rect, clip } = node;
      const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
      if (clip.height >= rect.height && clip.width >= rect.width && root.input.hits({ x, y }).includes(node)) {
        finger('down', x, y); finger('up', x, y); root.arrange(); return;
      }
      let area = node.parent;
      while (area && !area.scroll.maxY) area = area.parent;
      if (!area) break;
      const left = area.rect.x + 6, top = area.rect.y + 44, bottom = area.rect.y + area.rect.height - 24;
      const [start, end] = y > (top + bottom) / 2 ? [bottom, top] : [top, bottom];
      finger('down', left, start); finger('move', left, end); finger('up', left, end);
      root.arrange();
    }
    throw new Error(`Unreachable ${node.id}: ${JSON.stringify([node.rect, node.clip])}`);
  };
}
