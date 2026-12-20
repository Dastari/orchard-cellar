import { accepts, cost, parts, visual, type Machine, type Stack } from '@orchard/sim/automation';
import { drawWorkshopIcon, type WorkshopArt } from './workshop-render.js';
import type { Workshop } from './workshop.js';
import './workshop.css';

export interface WorkshopEnterpriseHooks {
  readonly isAvailable?: () => boolean;
  readonly readMachineStaff?: (machine: Pick<Machine, 'id' | 'kind'>) => {
    readonly supported: boolean;
    readonly staffed: boolean;
    readonly detailLine: string | null;
    readonly buttonLabel: string;
  };
  readonly openEnterprise?: (options?: { readonly tab?: 'staff' | 'hire'; readonly machineId?: number }) => void;
}

function label(value: string) {
  return value.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());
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

function button(title: string, action: () => void) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = title;
  b.onclick = action;
  return b;
}

/** Mount in the caller's HUD. Refresh after hover/select and each authority snapshot. */
export function workshopPanel(controller: Workshop, art: WorkshopArt, enterprise?: WorkshopEnterpriseHooks) {
  const element = document.createElement('section');
  element.className = 'workshop';
  element.setAttribute('aria-label', 'Workshop');
  const palette = document.createElement('div'),
    tools = document.createElement('div');
  tools.className = 'workshop-tools';
  palette.setAttribute('role', 'group');
  palette.setAttribute('aria-label', 'Build parts and costs');
  palette.className = 'workshop-parts';
  const status = document.createElement('output'),
    detail = document.createElement('div'),
    actions = document.createElement('div');
  actions.className = 'workshop-actions';
  detail.className = 'workshop-detail';
  const close = () => {
    const menu = element.closest('details');
    if (!menu) return;
    menu.open = false;
    menu.querySelector('summary')?.focus();
  };
  element.onkeydown = (event) => {
    if (event.key === 'Escape') close();
  };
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
  const choices = parts.map((kind) => {
    const b = button(label(kind), () => {
      controller.choose(kind);
      refresh();
      if (!b.matches(':focus-visible')) element.scrollTop = 0;
    });
    const icon = document.createElement('canvas');
    icon.width = icon.height = 16;
    drawWorkshopIcon(icon.getContext('2d')!, art, kind);
    const price = document.createElement('small');
    price.textContent = workshopCost(cost(kind));
    b.prepend(icon);
    b.append(price);
    palette.append(b);
    return { b, kind };
  });
  const heading = document.createElement('h3');
  heading.textContent = 'Build parts';
  element.append(tools, status, detail, actions, heading, palette);
  let lastActions = '',
    lastMachine = '',
    revision = -1;
  const activity: boolean[] = [];
  function refresh() {
    const { works, selected, available } = controller.read();
    const { part, ghost, machine: m } = controller;
    inspect.setAttribute('aria-pressed', String(!part));
    rotate.disabled = !part;
    const facing = label(ghost?.plan.direction ?? controller.direction);
    for (const { b, kind } of choices) b.setAttribute('aria-pressed', String(kind === part));
    const identity = JSON.stringify([works.owner, m?.id]);
    if (identity !== lastMachine) {
      if (m) element.scrollTop = 0;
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
    const message = ghost?.pieces
      ? [ghost.pieces.length + ' belts', stock(ghost.cost), warning].filter(Boolean).join(' · ')
      : (warning ??
        (part
          ? label(part) + ' · ' + facing + ' · ' + workshopCost(cost(part), available)
          : m
            ? label(m.kind) + ' · ' + label(m.status)
            : 'Select a machine on the ground.'));
    if (status.textContent !== message) status.textContent = message;
    const staffInfo = m && enterprise?.isAvailable?.() ? enterprise.readMachineStaff?.(m) : undefined;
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
          ...(staffInfo?.detailLine ? [staffInfo.detailLine] : []),
        ].join('\n')
      : '';
    const key = JSON.stringify([
      identity,
      m?.enabled,
      m?.input,
      m?.output,
      selected,
      staffInfo?.supported ?? false,
      staffInfo?.staffed ?? false,
      staffInfo?.buttonLabel ?? null,
    ]);
    if (key === lastActions) return;
    lastActions = key;
    const focused = actions.contains(document.activeElement) ? document.activeElement?.textContent : null;
    actions.replaceChildren();
    if (!m) {
      if (focused) inspect.focus();
      return;
    }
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
    if (staffInfo?.supported && enterprise?.openEnterprise) {
      actions.append(
        button(staffInfo.buttonLabel, () =>
          enterprise.openEnterprise?.({ tab: staffInfo.staffed ? 'staff' : 'hire', machineId: m.id }),
        ),
      );
    }
    actions.append(
      button(m.enabled ? 'Stop' : 'Start', () => controller.act(m.enabled ? 'stop' : 'start')),
      button('Remove', () => controller.act('remove')),
    );
    if (focused) {
      const match = [...actions.querySelectorAll<HTMLButtonElement>('button:enabled')].find(
        (b) => b.textContent === focused,
      );
      (match ?? inspect).focus();
    }
  }
  refresh();
  return { element, refresh };
}
