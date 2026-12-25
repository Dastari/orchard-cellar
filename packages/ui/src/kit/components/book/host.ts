import { pixelTextKey } from '../../../pixel-ui.js';
import type { UiRect } from '../../../geometry.js';
import { UiElement, type UiElementKey } from '../../runtime/element.js';
import { uiGameBook, type UiGameBookChapter, type UiGameBookNavigation, type UiGameBookPage } from '../character-book.js';
import { SkillStage, type SkillPart } from '../skills/stage.js';

/** The parts of the open page. On a phone held upright both leaves are the one page, and `right` stands on it too. */
export interface BookLeaves { readonly left: readonly SkillPart[]; readonly right: readonly SkillPart[] }
export interface UiBookHostOptions extends UiGameBookNavigation {
  /** The id of the book; its host is `<id>.host`. */
  readonly id: string; readonly kind: string; readonly active: UiGameBookChapter; readonly page: UiGameBookPage;
  readonly leaves: (page: UiGameBookPage) => BookLeaves;
  /** After every time the page is laid out. */ readonly laid?: () => void;
  /** The control that gets the focus when the page opens. */ readonly first: () => UiElement | undefined;
  /** The shoulder buttons of a gamepad turn the tabs of the page. */ readonly turn?: (by: -1 | 1) => void;
  /** Takes back a step inside the page, like a question or a search. False: there is none, so the book closes. */ readonly dismiss?: () => boolean;
  /** Keys the page wants before anybody else. Null: none of its business. */ readonly key?: (event: UiElementKey) => boolean | null;
  /** An arrow key went from one control to another. */ readonly stepped?: (key: string) => void;
}
export interface UiBookHostElement extends UiElement {
  /** Lays the page out again. */ show(): void;
  part(key: string): UiElement | undefined; stateOf(key: string): ReturnType<SkillStage['state']>;
  readonly stages: readonly [SkillStage, SkillStage];
  focusPage(): void; setBookPage(page: UiGameBookPage): void;
}
const ARROWS: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** What the pages of the player's book share: two leaves of parts in the one book, its place, and the way through them with a keyboard or a
 * gamepad. The page itself says what lies where. */
export function uiBookHost(options: UiBookHostOptions): UiBookHostElement {
  let { page } = options, letters = pixelTextKey();
  const leaf = () => new UiElement({ kind: 'book-page', style: { display: 'stack', shrink: 0, width: 'grow', height: 'grow' } });
  const stages = [new SkillStage(leaf()), new SkillStage(leaf())] as const, part = (key: string) => stages[0].find(key) ?? stages[1].find(key);
  const show = (): void => {
    const { left, right } = options.leaves(page);
    stages[0].show(page.single ? [...left, ...right] : left); stages[1].show(page.single ? [] : right);
    options.laid?.(); for (const { host } of stages) host.invalidateRoot?.(false);
  };
  const book = uiGameBook({ id: options.id, active: options.active, left: stages[0].host, right: stages[1].host, page, first: height => height, face: options.face, points: options.points, onNavigate: options.onNavigate, onClose: options.onClose });

  const walk = (node: UiElement): UiElement[] => node.visible ? [...(node.focusable && !node.disabled ? [node] : []), ...node.children.flatMap(walk)] : [];
  /** The control that has the focus: a part of the page knows it, the tabs of the book tell it. */
  let outside: UiElement | null = null;
  for (const node of walk(book)) if (!stages.some(({ host }) => node.isDescendantOf(host))) Object.assign(node.hooks, { onFocus: (focused: boolean) => { if (focused) outside = node; else if (outside === node) outside = null; } });
  const focusedNow = (): UiElement | undefined => outside ?? stages[0].focused() ?? stages[1].focused();
  const areaOf = (node: UiElement): UiElement | null => { for (let at = node.parent; at; at = at.parent) if (at.kind === 'scroll-area') return at; return null; };
  const inside = (r: UiRect, clip: UiRect) => r.x < clip.x + clip.width && r.x + r.width > clip.x && r.y < clip.y + clip.height && r.y + r.height > clip.y;
  /** To the nearest control in that direction, as at the camp. In a list the next row counts even while it is out of sight. */
  const step = (dx: number, dy: number): boolean => {
    const current = focusedNow(), from = current?.rect;
    if (!current || !from) { options.first()?.requestFocus(); return true; }
    const cx = from.x + from.width / 2, cy = from.y + from.height / 2, area = areaOf(current); let best: UiElement | null = null, least = Infinity;
    for (const node of walk(book)) {
      const own = areaOf(node); if (node === current || own && own !== area && !inside(node.rect, own.clip)) continue;
      const { rect: r } = node, px = r.x + r.width / 2, py = r.y + r.height / 2, along = dx !== 0 ? (px - cx) * dx : (py - cy) * dy; if (along <= 1) continue;
      const beside = dx !== 0 ? Math.max(0, Math.max(r.y - from.y - from.height, from.y - r.y - r.height) + 1) : Math.max(0, Math.max(r.x - from.x - from.width, from.x - r.x - r.width) + 1);
      const cost = along + beside * 3 + (dx !== 0 ? Math.abs(py - cy) : Math.abs(px - cx)) * .4 + (area && own !== area && dy !== 0 ? 1000 : 0);
      if (cost < least) { least = cost; best = node; }
    }
    if (best) { best.requestFocus(); if (best.id) options.stepped?.(best.id); } return true;
  };
  const frame = new UiElement({ id: `${options.id}.host`, kind: options.kind, children: [book],
    style: { display: 'flex', justify: 'center', align: 'center', width: 'grow', height: 'grow', zLayer: 'modal' }, props: { singlePointer: true, touchScroll: true },
    // Letters of another size have other widths, and some places follow from them.
    onArrange() { if (letters !== pixelTextKey()) { letters = pixelTextKey(); show(); } },
    onKeyCapture(event) {
      const own = options.key?.(event); if (own === true) return true;
      if (event.key === 'Escape') { if (!event.repeat && options.dismiss?.() !== true) options.onClose?.(); return true; }
      if (own === false) return false;
      if (options.onKey?.(event.key, event.repeat === true)) return true;
      if (event.ctrlKey || event.altKey || event.metaKey) return false;
      const arrow = ARROWS[event.key]; if (arrow) return step(...arrow);
      // To the first or the last row of the list that has the focus.
      if (event.key === 'Home' || event.key === 'End') {
        const current = focusedNow(), area = current ? areaOf(current) : null, rows = area ? walk(area).filter(node => node !== area) : [], to = event.key === 'Home' ? rows[0] : rows.at(-1);
        if (!to) return false; to.requestFocus(); if (to.id) options.stepped?.(to.id); return true;
      }
      if (options.turn && (event.key === 'PageUp' || event.key === 'PageDown')) { if (!event.repeat) options.turn(event.key === 'PageDown' ? 1 : -1); return true; }
      return false;
    } });
  return Object.assign(frame, {
    show, part, stages, stateOf: (key: string) => { const all = (stage: SkillStage): ReturnType<SkillStage['state']> => stage.state(key) ?? stage.inner().map(all).find(state => state !== undefined); return all(stages[0]) ?? all(stages[1]); },
    focusPage(): void { frame.setStyle({ visible: true }); options.first()?.requestFocus(); },
    setBookPage(next: UiGameBookPage): void {
      if (next.width === page.width && next.height === page.height && next.single === page.single) return;
      const turned = next.single !== page.single, focused = turned ? focusedNow()?.id : undefined;
      if (turned) for (const stage of stages) stage.show([]);
      page = next; book.setBookPage(page); show(); if (focused) part(focused)?.requestFocus();
    },
  });
}
