import type { MachineCatalogue } from './catalogue.js';
import type { Command } from './index.js';
import { ends } from './machine-view.js';
import { roomFor, type Works } from './model.js';
import { outlook } from './step.js';

/** Who somebody is in a workshop: the roles of the homestead, and `visitor` for everybody else who is there. */
export const WORKSHOP_ROLES = ['visitor', 'guest', 'worker', 'builder', 'owner'] as const;
export type WorkshopRole = (typeof WORKSHOP_ROLES)[number];
export type WorkshopOp = Command['op'] | 'belts';

/**
 * The least role for each thing done in a workshop. It follows what the homestead already allows: workers use chests
 * and furnaces, builders place and take down objects. Loading a machine and turning its crank only ever adds to a
 * workshop, so everybody may; see `mayLoad` for what a visitor can load. The daily double speed is the owner's.
 */
const LEAST: Readonly<Record<WorkshopOp, WorkshopRole>> = {
  crank: 'visitor', deposit: 'visitor',
  withdraw: 'worker', start: 'worker', stop: 'worker', choose: 'worker', pick: 'worker',
  place: 'builder', belts: 'builder', remove: 'builder',
  boost: 'owner',
};
export const workshopAllows = (role: WorkshopRole, op: WorkshopOp) =>
  WORKSHOP_ROLES.indexOf(role) >= WORKSHOP_ROLES.indexOf(LEAST[op]);

/**
 * Whether somebody may put these goods in a machine. A worker may as the owner does. A visitor feeds machines and
 * fires, but no belts and stores, and only with goods that cannot stop the line: whatever the machine makes of them
 * must have a place at the end of its belts.
 */
export function mayLoad(role: WorkshopRole, works: Works, id: number, kind: string, catalogue: MachineCatalogue, store?: 'input' | 'fuel'): boolean {
  if (workshopAllows(role, 'withdraw')) return true;
  const m = works.machines.find((machine) => machine.id === id), spec = m && catalogue.machines.get(m.kind);
  if (!m || !spec) return false;
  const room = roomFor(m, kind, catalogue, store);
  if (room?.store === 'fuel') return true;
  if (room === null || spec.engine.type !== 'process') return false;
  const jobs = spec.processes.filter((process) => (m.recipe === null || process.id === m.recipe) && process.inputs.some((s) => s.kind === kind));
  // Half of a recipe would keep the owner's own goods out until the rest comes.
  if (m.recipe === null && jobs.some(({ inputs }) => inputs.length > 1) && !m.input.some((s) => s.kind === kind)) return false;
  const self = outlook(works, catalogue).units.find((unit) => unit.m.id === id);
  const targets = self ? ends(self, (unit) => unit.outs.map(({ to }) => to)) : [];
  return jobs.every(({ outputs }) => outputs.every((s) => targets.every((unit) => roomFor(unit.m, s.kind, catalogue) !== null)));
}
/** Why somebody may not give this command, or null when they may. */
export function workshopRefusal(role: WorkshopRole, works: Works, command: Command | { readonly op: 'belts' }, catalogue: MachineCatalogue): 'rights' | 'visitor_goods' | null {
  if (!workshopAllows(role, command.op)) return 'rights';
  if (command.op === 'deposit' && !mayLoad(role, works, command.id, command.stack.kind, catalogue, command.store)) return 'visitor_goods';
  return null;
}
