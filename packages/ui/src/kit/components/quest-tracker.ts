import { uiFixed, type UiStyle } from '../layout/box.js';
import type { UiElement } from '../runtime/element.js';
import { uiButton, type UiButtonDrag } from './button.js';
import { uiFlex, uiScrollArea } from './layout.js';
import { drawOutlinedPixelText, fitPixelText, wrapPixelText } from '../../pixel-ui.js';
import { paintUiSkin } from './art.js';
/** The tracker's inks: yellow text with a black outline, paler for objectives and darker once done. */
export const UI_QUEST_INK = Object.freeze({ outline: '#000000', header: '#ffe36e', title: '#ffe36e', objective: '#fff3a0', done: '#d9bd5c', lit: '#fffbe0' });
export interface UiQuestTrackerEntry {
  readonly id: string; readonly title: string; readonly complete: boolean; readonly objectives: readonly string[];
}
export const UI_QUEST_TRACKER_METRICS = Object.freeze({ width: 170, header: 16, line: 11, gap: 4, padding: 2, rowPadding: 1,
  /** At the right end of the rows, for the scrollbar of a long list. */ scroll: 8 });
/** The lines one goal needs: a long goal goes on in a second line, so its last word (often the name) stays readable. */
export function uiQuestTrackerGoalLines(objective: string, width: number = UI_QUEST_TRACKER_METRICS.width): readonly string[] {
  const available = width - UI_QUEST_TRACKER_METRICS.scroll - 14, lines = wrapPixelText(`- ${objective}`, Math.max(1, available));
  return lines.length <= 2 ? lines : [lines[0]!, fitPixelText(lines.slice(1).join(' '), available)];
}
export function uiQuestTrackerEntryHeight(entry: UiQuestTrackerEntry, width: number = UI_QUEST_TRACKER_METRICS.width): number {
  const goals = entry.objectives.reduce((lines, objective) => lines + uiQuestTrackerGoalLines(objective, width).length, 0);
  return (1 + Math.max(1, goals)) * UI_QUEST_TRACKER_METRICS.line + UI_QUEST_TRACKER_METRICS.rowPadding * 2;
}
export function uiQuestTrackerHeight(entries: readonly UiQuestTrackerEntry[], collapsed: boolean): number {
  const m = UI_QUEST_TRACKER_METRICS;
  return collapsed ? m.header : m.header + m.padding + entries.reduce((height, entry) => height + uiQuestTrackerEntryHeight(entry) + m.gap, 0);
}
export interface UiQuestTrackerOptions {
  readonly entries: readonly UiQuestTrackerEntry[]; readonly collapsed?: boolean;
  readonly onToggle?: () => void; readonly onOpenQuest?: (id: string) => void; readonly layout?: UiStyle;
  readonly drag?: UiButtonDrag;
}
export interface UiQuestTrackerElement extends UiElement {
  updateQuestTracker(entries: readonly UiQuestTrackerEntry[], collapsed: boolean): void;
}
/** The host persists position/collapse and owns quest authority. Rows are the
 * same clipped, focusable composition in the live HUD and migration gallery.
 * Everything is yellow pixel text with a black outline straight on the world, left-aligned like the
 * classic tracker: the collapse chevron left of QUESTS, quest titles, then "- objective" lines. */
export function uiQuestTracker(options: UiQuestTrackerOptions): UiQuestTrackerElement {
  let collapsedNow = options.collapsed ?? false;
  const header = uiButton({ id: 'quest-tracker.header', label: 'Quests', size: 'sm', tone: 'primary', onPress: options.onToggle, drag: options.drag,
    layout: { width: 'grow', height: uiFixed(UI_QUEST_TRACKER_METRICS.header), shrink: 0, padding: 0 },
    face: (element, { context, art, hovered, focused }) => {
      const r = element.rect;
      paintUiSkin(context, art.skin.feedback, collapsedNow ? 'quest_chevron.collapsed' : 'quest_chevron.expanded', { x: r.x - 1, y: r.y, width: 16, height: 16 });
      drawOutlinedPixelText(context, art.pixel, 'Quests', r.x + 15, r.y + 5, { color: hovered || focused ? UI_QUEST_INK.lit : UI_QUEST_INK.header, outlineColor: UI_QUEST_INK.outline });
    },
  });
  const list = uiScrollArea({ width: 'grow', height: 'grow', gap: 2, padding: { right: UI_QUEST_TRACKER_METRICS.scroll } }, []);
  const tracker = uiFlex({ width: uiFixed(UI_QUEST_TRACKER_METRICS.width),
    height: uiFixed(uiQuestTrackerHeight(options.entries, options.collapsed ?? false)),
    gap: 2, ...options.layout }, [header, list]);
  const rows = new Map<string, { button: UiElement; content: UiElement; key: string; current: { entry: UiQuestTrackerEntry } }>();
  const updateQuestTracker = (entries: readonly UiQuestTrackerEntry[], collapsed: boolean): void => {
    const ids = new Set(entries.map(entry => entry.id));
    for (const [id, row] of rows) if (!ids.has(id)) { row.button.dispose(); rows.delete(id); }
    for (const entry of entries) {
      let row = rows.get(entry.id);
      if (!row) {
        const content = uiFlex({ width: 'grow', height: 'grow' }, []);
        const id = entry.id, current = { entry };
        const button = uiButton({ id: `quest-tracker.quest.${id}`, label: '', ariaLabel: entry.title,
          onPress: () => { if (rows.has(id)) options.onOpenQuest?.(id); },
          layout: { width: 'grow', padding: 0, shrink: 0 }, children: [content],
          face: (element, { context, art, hovered, focused }) => {
            const r = element.rect, font = art.pixel.font, line = UI_QUEST_TRACKER_METRICS.line, lit = hovered || focused;
            const quest = current.entry, objectives = quest.objectives.length ? quest.objectives : ['No objectives'];
            const clipBottom = element.clip.y + element.clip.height;
            let y = r.y + UI_QUEST_TRACKER_METRICS.rowPadding + 2;
            const compactSingleLine = element.clip.height > 0 && element.clip.height < line * 2;
            if (compactSingleLine) {
              const summary = `${quest.title} · ${objectives[0]}`;
              drawOutlinedPixelText(context, art.pixel, fitPixelText(summary, r.width - 4, 1, font), r.x + 2, y, { color: lit ? UI_QUEST_INK.lit : UI_QUEST_INK.title, outlineColor: UI_QUEST_INK.outline });
              return;
            }
            drawOutlinedPixelText(context, art.pixel, fitPixelText(quest.title, r.width - 4, 1, font), r.x + 2, y, { color: lit ? UI_QUEST_INK.lit : UI_QUEST_INK.title, outlineColor: UI_QUEST_INK.outline });
            for (const [index, text] of objectives.flatMap(objective => uiQuestTrackerGoalLines(objective).map((goal, at) => [at, goal] as const))) {
              y += line;
              if (element.clip.height > 0 && y + 7 > clipBottom) break;
              drawOutlinedPixelText(context, art.pixel, fitPixelText(text, r.width - (index ? 14 : 8), 1, font), r.x + (index ? 12 : 6), y, { color: quest.complete ? UI_QUEST_INK.done : UI_QUEST_INK.objective, outlineColor: UI_QUEST_INK.outline });
            }
          } });
        row = { button, content, key: '', current }; rows.set(id, row);
      }
      const key = JSON.stringify([entry.title, entry.complete, entry.objectives]);
      row.current.entry = entry;
      if (row.key !== key) {
        row.key = key;
        row.button.label = entry.title;
        row.button.setProps({ tone: entry.complete ? 'success' : 'primary' })
          .setStyle({ height: uiFixed(uiQuestTrackerEntryHeight(entry)) });
        row.button.invalidate();
      }
    }
    const ordered = entries.map(entry => rows.get(entry.id)!.button);
    if (ordered.some((row, index) => list.children[index] !== row) || ordered.length !== list.children.length) {
      list.replaceChildren(ordered);
    }
    collapsedNow = collapsed; header.invalidate();
    list.setStyle({ visible: !collapsed });
    tracker.setStyle({ height: options.layout?.height ?? uiFixed(uiQuestTrackerHeight(entries, collapsed)),
      padding: options.layout?.padding ?? (collapsed ? 0 : { left: 2, right: 2, bottom: 2 }) });
  };
  updateQuestTracker(options.entries, options.collapsed ?? false);
  return Object.assign(tracker, { updateQuestTracker });
}
