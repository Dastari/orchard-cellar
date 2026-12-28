import { UiElement } from '../runtime/element.js';
import { uiOffset, type UiStyle } from '../layout/box.js';
import { uiNameplate, uiPlateHeight, uiPlateWidth, type UiPlateLevel } from './feedback-game.js';

export interface UiNameplateLabel {
  readonly id?: string;
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly offline?: boolean;
  /** The local player's own plate stays nearest to its character when plates stack. */
  readonly own?: boolean;
  /** Of an enemy: its level or a skull before the name, and the colour of both. */
  readonly level?: UiPlateLevel;
  /** Small letters, for a name over a head. */
  readonly small?: boolean;
}
export interface UiNameplatesOptions { readonly labels?: readonly UiNameplateLabel[]; readonly layout?: UiStyle }

const GAP_X = 2;
const GAP_Y = 2;
/** Extra horizontal clearance before an already-lifted plate drops back, preventing chatter at plate edges. */
const RELEASE_X = 4;
/** Vertical priority bias for already-lifted plates, preventing swap-jitter while characters walk side by side. */
const ORDER_HYSTERESIS = 6;
const MAX_NAME_CHARS = 28;

function formatNameplateText(label: Pick<UiNameplateLabel, 'text' | 'offline'>): string {
  const name = label.text.length > MAX_NAME_CHARS ? `${label.text.slice(0, MAX_NAME_CHARS - 1)}.` : label.text;
  return label.offline ? `${name} [offline]` : name;
}

interface PlacedPlate {
  readonly left: number;
  readonly right: number;
  readonly y: number;
  readonly height: number;
}

/**
 * Separates overlapping nameplates by moving colliding plates upward just far enough to remain readable.
 * The player's own plate stays nearest to its character, and hysteresis on previously lifted plates keeps
 * walking crowds calm without sudden vertical swaps.
 */
export function layoutNameplates(
  items: readonly { readonly id: string; readonly x: number; readonly y: number; readonly width: number; readonly height?: number; readonly own: boolean }[],
  previousLifts?: ReadonlyMap<string, number>,
): Map<string, number> {
  const ordered = [...items].sort((a, b) => {
    if (a.own !== b.own) return a.own ? -1 : 1;
    const aSortY = a.y - Math.min(ORDER_HYSTERESIS, previousLifts?.get(a.id) ?? 0);
    const bSortY = b.y - Math.min(ORDER_HYSTERESIS, previousLifts?.get(b.id) ?? 0);
    if (aSortY !== bSortY) return bSortY - aSortY;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const placed: PlacedPlate[] = [];
  const result = new Map<string, number>();

  for (const item of ordered) {
    const halfW = item.width / 2;
    const left = item.x - halfW;
    const right = item.x + halfW;
    const padX = (previousLifts?.get(item.id) ?? 0) > 0 ? GAP_X + RELEASE_X : GAP_X;
    const height = item.height ?? uiPlateHeight();
    let y = item.y;

    if (!item.own) {
      let moved = true;
      let guard = 0;
      while (moved && guard <= placed.length) {
        moved = false;
        guard += 1;
        for (const other of placed) {
          if (left >= other.right + padX || other.left >= right + padX) continue;
          const top = y - height;
          const otherTop = other.y - other.height;
          if (top < other.y + GAP_Y && otherTop < y + GAP_Y) {
            const nextY = otherTop - GAP_Y;
            if (nextY < y) {
              y = nextY;
              moved = true;
            }
          }
        }
      }
    }

    placed.push({ left, right, y, height });
    result.set(item.id, y);
  }

  return result;
}

/** Projected world anchors are data. Each label is the classic white-on-black plate (offline players greyed
 * and marked "[offline]" on the same line); off-screen anchors do not stick to viewport edges. */
export function uiNameplates(options: UiNameplatesOptions = {}): UiElement {
  const nodes = new Map<string, { readonly text: string; readonly width: number; readonly node: UiElement }>();
  const previousLifts = new Map<string, number>();
  return new UiElement({ kind: 'nameplates', props: { labels: options.labels ?? [] },
    style: { display: 'stack', width: 'grow', height: 'grow', ...options.layout },
    measure(element, available) {
      const visible = new Set<string>();
      const layoutItems: { readonly id: string; readonly x: number; readonly y: number; readonly width: number; readonly height: number; readonly own: boolean; readonly node: UiElement }[] = [];
      (element.props['labels'] as readonly UiNameplateLabel[]).forEach((label, index) => {
        if (!Number.isFinite(label.x + label.y) || label.x < 0 || label.y < 0 || label.x > available.width || label.y > available.height) return;
        const id = label.id ?? String(index);
        if (visible.has(id)) return;
        visible.add(id);
        const text = `${label.text}${label.offline ? ' [offline]' : ''}`;
        const { level, small = false } = label, key = `${small}:${label.offline ?? false}:${level?.value ?? ''}:${level?.band ?? ''}:${text}`;
        let entry = nodes.get(id);
        if (entry?.text !== key) {
          entry?.node.dispose();
          const displayName = formatNameplateText(label);
          const node = uiNameplate({ id: `nameplate:${id}`, name: displayName, kind: label.offline ? 'offline' : 'player', small, ...(level === undefined ? {} : { level }) });
          const width = uiPlateWidth(displayName, level, small);
          node.setStyle({ position: 'absolute', glide: true, anchor: { target: 'top_left', self: 'bottom', constrain: false } });
          node.label = text;
          element.append(node); entry = { text: key, width, node }; nodes.set(id, entry);
        }
        layoutItems.push({ id, x: label.x, y: label.y, width: entry.width, height: uiPlateHeight(small), own: label.own === true, node: entry.node });
      });
      const placedY = layoutNameplates(layoutItems, previousLifts);
      for (const item of layoutItems) {
        const y = placedY.get(item.id) ?? item.y;
        previousLifts.set(item.id, Math.max(0, item.y - y));
        item.node.setStyle({ inset: { left: uiOffset(item.x), top: uiOffset(y) } });
      }
      for (const [id, entry] of nodes) {
        if (!visible.has(id)) { entry.node.dispose(); nodes.delete(id); previousLifts.delete(id); }
      }
      return { min: { width: 0, height: 0 }, preferred: available };
    },
  });
}
