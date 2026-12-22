import { cost, type MachineCatalogue, type Stack } from '@orchard/sim/automation';
import { drawWorkshopIcon, type WorkshopArt } from './workshop-render.js';
import type { Workshop } from './workshop.js';
import './workshop.css';

function label(value: string) {
  return value.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());
}
function name(kind: string, machines: MachineCatalogue) {
  return machines.machines.get(kind)?.definition.displayName ?? label(kind);
}
function stock(items: Stack[]) {
  return items.map((s) => s.count + ' × ' + label(s.kind)).join(', ') || 'Empty';
}
export function workshopCost(items: Stack[], available?: (kind: string) => number) {
  const price = 'Cost · ' + stock(items);
  if (!available) return price;
  const missing = items
    .map(({ kind, count }) => ({ kind, count: count - available(kind) }))
    .filter((item) => item.count > 0);
  return missing.length ? price + ' · Missing ' + stock(missing) : price;
}

/** For somebody who can add to a workshop but take nothing out. */
export const VISITOR_NOTE = 'What you put in stays in this workshop.';

function button(title: string, action: () => void) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = title;
  b.onclick = action;
  return b;
}

/** The parts to build. What a machine does is in its own window. Refresh after hover and each authority snapshot. */
export function workshopPanel(controller: Workshop, art: WorkshopArt, close: () => void) {
  const element = document.createElement('section');
  element.className = 'workshop';
  element.setAttribute('aria-label', 'Workshop');
  const palette = document.createElement('div'),
    tools = document.createElement('div');
  tools.className = 'workshop-tools';
  palette.setAttribute('role', 'group');
  palette.setAttribute('aria-label', 'Build parts and costs');
  palette.className = 'workshop-parts';
  const status = document.createElement('output');
  const inspect = button('Inspect', () => {
    element.scrollTop = 0;
    controller.choose(null);
    refresh();
  });
  const rotate = button('Rotate', () => {
    element.scrollTop = 0;
    controller.rotate();
    refresh();
  });
  tools.append(inspect, rotate, button('Close ×', close));
  const { machines } = controller.read().site;
  const choices = machines.offered.map(({ kind, definition }) => {
    const b = button(definition.displayName, () => {
      controller.choose(kind);
      refresh();
      if (!b.matches(':focus-visible')) element.scrollTop = 0;
    });
    const icon = document.createElement('canvas');
    icon.width = icon.height = 16;
    drawWorkshopIcon(icon.getContext('2d')!, art, machines, kind);
    const price = document.createElement('small');
    price.textContent = workshopCost(cost(kind, machines));
    b.prepend(icon);
    b.append(price);
    palette.append(b);
    return { b, kind };
  });
  const heading = document.createElement('h3');
  heading.textContent = 'Build parts';
  element.append(tools, status, heading, palette);
  function refresh() {
    const { available, site: { machines } } = controller.read();
    const { part, ghost } = controller;
    inspect.setAttribute('aria-pressed', String(!part));
    rotate.disabled = !part;
    const facing = label(ghost?.plan.direction ?? controller.direction);
    for (const { b, kind } of choices) b.setAttribute('aria-pressed', String(kind === part));
    const warning = ghost?.reason ?? null;
    status.classList.toggle('warning', !!warning);
    const message = ghost?.pieces
      ? [ghost.pieces.length + ' belts', stock(ghost.cost), warning].filter(Boolean).join(' · ')
      : (warning ??
        (part
          ? name(part, machines) + ' · ' + facing + ' · ' + workshopCost(cost(part, machines), available)
          : 'Choose a part to build, or select a machine to open it.'));
    if (status.textContent !== message) status.textContent = message;
  }
  refresh();
  return { element, refresh };
}
