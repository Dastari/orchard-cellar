import { accepts, byHand, cost, missingFor, visual, type Machine, type MachineCatalogue, type MachineState, type Stack } from '@orchard/sim/automation';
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
const states: Record<MachineState, string> = {
  working: 'Working', idle: 'Idle', needs_input: 'Waiting for goods', no_power: 'No turning power',
  low_power: 'Not enough turning power', no_fuel: 'No fuel', no_water: 'No water', output_full: 'Output full',
  off: 'Turned off', bad_site: 'The ground here changed',
};
function name(kind: string, machines: MachineCatalogue) {
  return machines.machines.get(kind)?.definition.displayName ?? label(kind);
}
function state(m: Machine, machines: MachineCatalogue) {
  const spec = machines.machines.get(m.kind);
  const missing = m.state === 'needs_input' && spec ? missingFor(m, spec).map((kind) => machines.itemName(kind)) : [];
  return missing.length && missing.length < 4 ? 'Waiting for ' + missing.join(' and ') : states[m.state];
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
  element.append(tools, status, detail, actions, heading, palette);
  let lastActions = '',
    lastMachine = '',
    seen = -1;
  const activity: boolean[] = [];
  function refresh() {
    const { works, selected, available, skills, may = () => true, mayLoad = () => true, site: { machines } } = controller.read();
    const builds = may('place');
    heading.hidden = palette.hidden = inspect.hidden = rotate.hidden = !builds;
    const { part, ghost, machine: m } = controller;
    inspect.setAttribute('aria-pressed', String(!part));
    rotate.disabled = !part;
    const facing = label(ghost?.plan.direction ?? controller.direction);
    for (const { b, kind } of choices) b.setAttribute('aria-pressed', String(kind === part));
    const identity = JSON.stringify([works.owner, m?.id]);
    if (identity !== lastMachine) {
      if (m) element.scrollTop = 0;
      activity.length = 0;
      seen = -1;
      lastMachine = identity;
    }
    if (m && works.tick !== seen) {
      seen = works.tick;
      activity.push(m.state === 'working' || m.state === 'low_power');
      if (activity.length > 32) activity.shift();
    }
    const warning =
      ghost?.reason ?? (m?.state === 'output_full' ? 'Output full · empty it or check the next inlet.' : null);
    status.classList.toggle('warning', !!warning);
    const message = ghost?.pieces
      ? [ghost.pieces.length + ' belts', stock(ghost.cost), warning].filter(Boolean).join(' · ')
      : (warning ??
        (part
          ? name(part, machines) + ' · ' + facing + ' · ' + workshopCost(cost(part, machines), available)
          : m
            ? name(m.kind, machines) + ' · ' + state(m, machines)
            : 'Select a machine on the ground.'));
    if (status.textContent !== message) status.textContent = message;
    const staffInfo = m && enterprise?.isAvailable?.() ? enterprise.readMachineStaff?.(m) : undefined;
    detail.textContent = m
      ? [
          label(m.direction) + ' · Power ' + m.power,
          'Progress ' +
            Math.round(visual(m, machines).progressFraction * 100) +
            '% · Efficiency ' +
            Math.round((100 * activity.filter(Boolean).length) / activity.length) +
            '% running (' +
            activity.length +
            ' samples)',
          'Input · ' + stock(m.input),
          'Output · ' + stock(m.output),
          ...(m.fuel.length || m.burning ? ['Fuel · ' + stock(m.fuel) + (m.burning ? ' · Burning ' + label(m.burning.kind) : '')] : []),
          ...(staffInfo?.detailLine ? [staffInfo.detailLine] : []),
          ...(may('withdraw') ? [] : [VISITOR_NOTE]),
        ].join('\n')
      : '';
    // Master Engineer: the world keeps count of the days.
    const engine = m && machines.machines.get(m.kind)?.engine;
    const boosted = m?.boostUntil !== undefined && m.boostUntil > works.tick;
    const canBoost = may('boost') && !!skills?.engineer && engine?.type === 'process' && !byHand(machines.machines.get(m!.kind));
    const key = JSON.stringify([
      identity,
      boosted,
      canBoost,
      builds,
      may('withdraw'),
      m?.enabled,
      m?.input,
      m?.output,
      m?.fuel,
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
    if (byHand(machines.machines.get(m.kind))) {
      const crank = button('Crank', () => controller.act('crank'));
      crank.disabled = !m.enabled || !m.input.length;
      actions.append(crank);
    }
    if (canBoost || boosted) {
      const boost = button(boosted ? 'Double speed is on' : 'Double speed for 10 minutes', () => controller.act('boost'));
      boost.disabled = boosted || !m.enabled;
      actions.append(boost);
    }
    const deposit = button(selected ? 'Deposit 1 ' + label(selected.kind) : 'Select inventory item', () =>
      controller.act('deposit'),
    );
    deposit.disabled = !selected || selected.count < 1 || !accepts(m, { kind: selected.kind, count: 1 }, machines)
      || !mayLoad(m.id, selected.kind);
    actions.append(deposit);
    if (may('withdraw')) for (const kind of new Set([...m.output, ...m.input, ...m.fuel].map((s) => s.kind)))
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
    if (may('stop')) actions.append(button(m.enabled ? 'Stop' : 'Start', () => controller.act(m.enabled ? 'stop' : 'start')));
    if (may('remove')) actions.append(button('Remove', () => controller.act('remove')));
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
