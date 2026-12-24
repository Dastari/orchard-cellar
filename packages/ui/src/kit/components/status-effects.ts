import type { UiRect } from '../../geometry.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import type { UiTone } from '../tokens.js';
import { uiIcon, type UiIconSource } from './media.js';
import { uiButton } from './button.js';
import { paintUiUnitEffect, UI_EFFECT_TILE } from './unit-frame-parts.js';
import { uiTooltip } from './tooltip.js';
export interface UiStatusEffect {
  readonly id: string;
  readonly name: string;
  readonly icon?: UiIconSource;
  /** `danger` for one that does harm: a red rim with a barb below, where a good one is golden and stands up. */
  readonly tone?: UiTone;
  readonly remainingTicks: number;
  readonly durationTicks: number;
  readonly stacks?: number;
}
export interface UiStatusEffectsOptions {
  readonly id?: string;
  readonly effects: readonly UiStatusEffect[];
  readonly ticksPerSecond: number;
  readonly renderIcon?: (context: CanvasRenderingContext2D, bounds: UiRect, effect: UiStatusEffect) => void;
  readonly layout?: UiStyle;
}
export function uiStatusEffectLabel(effect: UiStatusEffect, ticksPerSecond: number): string {
  const seconds = Math.ceil(Math.max(0, effect.remainingTicks) / ticksPerSecond);
  return `${effect.name}${(effect.stacks ?? 1) > 1 ? ` x${effect.stacks}` : ''} ${seconds > 120 ? `${Math.ceil(seconds / 60)} min` : `${seconds}s`}`;
}
export function uiStatusEffectBlinkHidden(effect: UiStatusEffect, reducedMotion: boolean): boolean {
  return !reducedMotion && effect.durationTicks > 0 && effect.remainingTicks <= effect.durationTicks / 10
    && Math.floor(effect.remainingTicks / 5) % 2 === 0;
}
/** The tip of a good tile stands above it, and the rim of the time reaches below it. */
export const UI_STATUS_EFFECTS_HEIGHT = UI_EFFECT_TILE.height + 3;
/** A time like 48m is wider than its tile: every tile keeps this much free on both sides. */
export const UI_STATUS_EFFECTS_EDGE = 2;
const CELL = UI_EFFECT_TILE.width + 2 * UI_STATUS_EFFECTS_EDGE;
/** The width of a row of this many effects. */
export const uiStatusEffectsWidth = (count: number): number => count * CELL;
/** Retain identity and tooltip timers while authoritative durations change. */
export function uiStatusEffects(options: UiStatusEffectsOptions): UiElement {
  if (!Number.isFinite(options.ticksPerSecond) || options.ticksPerSecond <= 0) throw new Error('Effects require a positive tick rate');
  const retained = new Map<string, { effect: UiStatusEffect; readonly key: string; readonly cell: UiElement; readonly wrapper: UiElement }>();
  return new UiElement({ id: options.id, kind: 'status-effects', props: { effects: options.effects },
    style: { display: 'flex', direction: 'row', width: 'grow', height: 'fit', ...options.layout },
    measure(element) {
      const active = new Set<string>(); const ordered: UiElement[] = [];
      for (const effect of element.props['effects'] as readonly UiStatusEffect[]) {
        active.add(effect.id);
        const key = JSON.stringify([effect.icon, effect.tone]);
        let entry = retained.get(effect.id);
        if (entry?.key !== key) {
          entry?.wrapper.dispose();
          const icon = effect.icon ? uiIcon(effect.icon, { tone: effect.tone }) : undefined;
          const face = uiButton({ label: '', tone: effect.tone, layout: { width: uiFixed(CELL), height: uiFixed(UI_STATUS_EFFECTS_HEIGHT) } });
          const current = { effect };
          const cell = new UiElement({ ...face.hooks, onPointer: undefined, onKey: undefined, pointerMode: 'passthrough', id: `${element.id}:${effect.id}`, kind: 'status-effect', focusable: true,
            paint(node, context) {
              if (uiStatusEffectBlinkHidden(current.effect, context.reducedMotion)) return;
              const r = { x: node.rect.x + UI_STATUS_EFFECTS_EDGE, y: node.rect.y }, { effect } = current, { art, context: surface } = context; if (!art) return;
              paintUiUnitEffect(surface, art, r.x, r.y + 2, { good: effect.tone !== 'danger', seconds: Math.max(0, effect.remainingTicks) / options.ticksPerSecond, ...(effect.stacks === undefined ? {} : { stacks: effect.stacks }),
                icon: (_context, bounds) => { if (options.renderIcon) options.renderIcon(surface, bounds, effect); else icon?.hooks.paint?.(node, context); } });
              if (context.hovered || context.focused) { surface.fillStyle = '#fff6e0'; surface.fillRect(r.x + 1, r.y + 19, 16, 1); }
            },
          });
          const wrapper = uiTooltip(() => uiStatusEffectLabel(current.effect, options.ticksPerSecond), cell,
            { width: uiFixed(CELL), height: uiFixed(UI_STATUS_EFFECTS_HEIGHT), shrink: 0 });
          entry = { get effect() { return current.effect; }, set effect(value) { current.effect = value; }, key, cell, wrapper };
          retained.set(effect.id, entry); element.append(wrapper);
        }
        ordered.push(entry.wrapper); entry.effect = effect;
        const label = uiStatusEffectLabel(effect, options.ticksPerSecond);
        if (entry.cell.label !== label) { entry.cell.label = label; entry.wrapper.invalidate(); }
      }
      for (const [id, entry] of retained) if (!active.has(id)) { entry.wrapper.dispose(); retained.delete(id); }
      if (element.children.some((child,index) => child !== ordered[index])) element.replaceChildren(ordered);
      return { min: { width: 0, height: 0 }, preferred: { width: 0, height: 0 } };
    },
  });
}
