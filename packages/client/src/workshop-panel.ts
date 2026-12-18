import { accepts, cost, parts, visual, type Stack } from '@orchard/sim/automation';
import { drawWorkshopIcon, type WorkshopArt } from './workshop-render.js';
import type { Workshop } from './workshop.js';
import './workshop.css';

function label(value: string) {
  return value.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());
}
function stock(items: Stack[]) {
  return items.map((s) => s.count + ' × ' + label(s.kind)).join(', ') || 'Empty';
}
function button(title: string, action: () => void) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = title;
  b.onclick = action;
  return b;
}

/** Mount in the caller's HUD. Refresh after hover/select and each authority snapshot. */
export function workshopPanel(controller: Workshop, art: WorkshopArt) {
  const element = document.createElement('section');
  element.className = 'workshop';
  element.setAttribute('aria-label', 'Workshop');
  const palette = document.createElement('div'),
    tools = document.createElement('div');
  palette.className = 'workshop-parts';
  const status = document.createElement('output'),
    detail = document.createElement('div'),
    actions = document.createElement('div');
  const inspect = button('Inspect', () => {
    controller.choose(null);
    refresh();
  });
  const rotate = button('Rotate', () => {
    controller.rotate();
    refresh();
  });
  tools.append(inspect, rotate);
  const choices = parts.map((kind) => {
    const b = button(label(kind), () => {
      controller.choose(kind);
      refresh();
    });
    const icon = document.createElement('canvas');
    icon.width = icon.height = 16;
    drawWorkshopIcon(icon.getContext('2d')!, art, kind);
    const price = document.createElement('small');
    price.textContent = stock(cost(kind));
    b.prepend(icon);
    b.append(price);
    palette.append(b);
    return { b, kind };
  });
  element.append(tools, status, detail, actions, palette);
  let lastActions = '',
    lastMachine = '',
    revision = -1;
  const activity: boolean[] = [];
  function refresh() {
    const { works, selected } = controller.read();
    const { part, ghost, machine: m } = controller;
    inspect.setAttribute('aria-pressed', String(!part));
    rotate.disabled = !part;
    rotate.textContent = part ? 'Rotate · ' + label(ghost?.plan.direction ?? controller.direction) : 'Rotate';
    for (const { b, kind } of choices) b.setAttribute('aria-pressed', String(kind === part));
    const identity = JSON.stringify([works.owner, m?.id]);
    if (identity !== lastMachine) {
      activity.length = 0;
      revision = -1;
      lastMachine = identity;
    }
    if (m && works.revision !== revision) {
      revision = works.revision;
      activity.push(m.status === 'running');
      if (activity.length > 32) activity.shift();
    }
    const warning =
      ghost?.reason ?? (m?.status === 'jammed' ? 'Jammed · clear output or check the next inlet.' : null);
    status.classList.toggle('warning', !!warning);
    status.textContent = ghost?.pieces
      ? [ghost.pieces.length + ' belts', stock(ghost.cost), warning].filter(Boolean).join(' · ')
      : (warning ??
        (part
          ? label(part) + ' · ' + stock(cost(part))
          : m
            ? label(m.kind) + ' · ' + label(m.status)
            : 'Select a machine on the ground.'));
    detail.textContent = m
      ? [
          label(m.direction) + ' · Power ' + m.power + ' · Steam ' + m.steam,
          'Progress ' +
            Math.round(visual(m).progressFraction * 100) +
            '% · Efficiency ' +
            Math.round((100 * activity.filter(Boolean).length) / activity.length) +
            '% running (' +
            activity.length +
            ' samples)',
          'Input · ' + stock(m.input),
          'Output · ' + stock(m.output),
        ].join('\n')
      : '';
    const key = JSON.stringify([identity, m?.enabled, m?.input, m?.output, selected]);
    if (key === lastActions) return;
    lastActions = key;
    actions.replaceChildren();
    if (!m) return;
    if (m.kind === 'hand_mill') {
      const crank = button('Crank', () => controller.act('crank'));
      crank.disabled = !m.enabled || !m.input.length;
      actions.append(crank);
    }
    const deposit = button(selected ? 'Deposit 1 ' + label(selected.kind) : 'Select inventory item', () =>
      controller.act('deposit'),
    );
    deposit.disabled = !selected || selected.count < 1 || !accepts(m, { kind: selected.kind, count: 1 });
    actions.append(deposit);
    for (const kind of new Set([...m.output, ...m.input].map((s) => s.kind)))
      actions.append(
        button('Withdraw 1 ' + label(kind), () => controller.act('withdraw', { kind, count: 1 })),
      );
    actions.append(
      button(m.enabled ? 'Stop' : 'Start', () => controller.act(m.enabled ? 'stop' : 'start')),
      button('Remove', () => controller.act('remove')),
    );
  }
  refresh();
  return { element, refresh };
}
