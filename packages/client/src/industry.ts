import {
  CHEST_INTERACTION_REACH_FIXED,
  TILE_SIZE_FIXED,
  industrySkillEffects,
  tileTargetIsBlocked,
  tileTargetWithinFixedReach,
  type CollisionMap,
  type ItemStack,
} from '@orchard/sim';
import { estateSiteCheck, type BeltRun } from '@orchard/sim/industrial-layout';
import {
  footprint, machineBounds, machineCatalogue, mayLoad, workshopAllows, type Command, type MachineCatalogue, type Tile, type WorkshopRole,
} from '@orchard/sim/automation';
import { key, type RailWorld } from '@orchard/sim/railway';
import { loadGeneratedAsset, type LoadedAsset } from '@orchard/ui';
import { DEFAULT_PLAYER_APPEARANCE, drawOverworldAvatar, type OverworldArt } from '@orchard/engine/overworld-art';
import { dressedAppearance } from './gameplay-wardrobe.js';
import { accountHexOf } from './camp-session.js';
import type { OverworldConnection, OverworldView } from './net/overworld-connection.js';
import {
  EnterpriseOverlayHost,
  enterpriseMachineStaffSummary,
  type EnterpriseNetwork,
} from './enterprise.js';
import { RailwayClient, type RailProjection } from './railway.js';
import { besideCar, freightSubject } from './railway-freight.js';
import { WorkshopLabels } from './workshop-labels.js';
import { WorkshopSource } from './workshop-source.js';
import { Workshop, refusal, type WorkshopSnapshot } from './workshop.js';
import { MachineWindowHost, workshopSubject, type MachineSubject } from './machine-window.js';
import { nearestInReach, tilesAway } from './content/station-labels.js';
import { workshopPanel } from './workshop-panel.js';
import {
  drawWorkshopGround,
  loadWorkshopArt,
  workshopBuildTile,
  workshopDepthItems,
  workshopTile,
  type WorkshopArt,
  type WorkshopCamera,
  type WorkshopScene,
} from './workshop-render.js';

export function workshopWire(action: Command | BeltRun, revision: number) {
  if (action.op === 'belts') {
    const { start, end, firstAxis } = action;
    return JSON.stringify({
      revision,
      op: action.op,
      tileX: start.tileX,
      tileY: start.tileY,
      endX: end.tileX,
      endY: end.tileY,
      firstAxis,
    });
  }
  if (action.op === 'place') {
    const { kind, direction, tileX, tileY } = action.plan;
    return JSON.stringify({ revision, op: action.op, kind, direction, tileX, tileY });
  }
  if ('stack' in action)
    return JSON.stringify({
      revision,
      op: action.op,
      id: action.id,
      kind: action.stack.kind,
      count: action.stack.count,
      ...(action.store ? { store: action.store } : {}),
    });
  if (action.op === 'choose') return JSON.stringify({ revision, op: action.op, id: action.id, recipe: action.recipe });
  return JSON.stringify({ revision, op: action.op, id: action.id });
}

/** What E does at a machine or a freight car. */
export interface IndustryInteraction {
  readonly kind: 'workshop';
  readonly stableId: string;
  readonly x: number;
  readonly y: number;
  readonly reachFixed: number;
  /** Belts and shafts are everywhere, so they come after everything else. */
  readonly last: boolean;
  readonly prompt: string;
  readonly activate: () => void;
}
/** The world takes a hand on a machine from this far. */
const MACHINE_REACH_TILES = 4;
/** For E one has to stand right at a belt or a shaft. */
const BELT_REACH_FIXED = 1.25 * TILE_SIZE_FIXED;

export function pointerInFrame(x: number, y: number, zoom: number, scale: number) {
  return { x: (x * scale) / zoom, y: (y * scale) / zoom };
}

/** Minimal network surface required by the workshop, railway, and enterprise HUDs.
 * The owner snapshot is subscribed only while its controls are visible. */
export type IndustryNetwork = Pick<
  OverworldConnection,
  'industryRows' | 'railwayAction' | 'workshopAction' | 'sessionGeneration'
> &
  Partial<EnterpriseNetwork & Pick<OverworldConnection, 'setEnterpriseVisible'>>;

const tileOf = (spaceId: number, at: { readonly x: number; readonly y: number }): Tile =>
  ({ spaceId, tileX: Math.floor(at.x / TILE_SIZE_FIXED), tileY: Math.floor(at.y / TILE_SIZE_FIXED) });

export function industryHud(network: IndustryNetwork, suspendPlay?: () => void) {
  const host = document.createElement('div');
  const menu = document.createElement('details');
  menu.className = 'workshop-menu';
  const summary = document.createElement('summary');
  summary.textContent = 'Workshop';
  const staffButton = document.createElement('button');
  staffButton.type = 'button';
  staffButton.className = 'workshop-enterprise-trigger';
  staffButton.textContent = 'Staff & Treasury';
  staffButton.setAttribute('aria-haspopup', 'dialog');
  staffButton.setAttribute('aria-expanded', 'false');
  staffButton.hidden = true;
  const feedback = document.createElement('div');
  feedback.setAttribute('role', 'status');
  menu.append(summary, staffButton, feedback);
  // Somebody in another's workshop has no menu, so a refusal needs a place of its own.
  const note = document.createElement('div');
  note.className = 'workshop-note';
  note.setAttribute('role', 'status');
  host.append(menu, note);
  host.hidden = menu.hidden = true;
  document.body.append(host);
  const rail = new RailwayClient(host, (args) => network.railwayAction(args.commandJson), openFreight);
  let scope = '',
    plotScope = '',
    art: WorkshopArt | undefined,
    loading = false;
  let panel: ReturnType<typeof workshopPanel> | undefined;
  let current: WorkshopSnapshot | undefined;
  let camera: WorkshopCamera | undefined;
  let railJson = '',
    signature = '';
  const source = new WorkshopSource();
  let role: WorkshopRole = 'visitor';
  let noteUntil = 0;
  let view: RailProjection | undefined;
  let tracks = new Set<string>(),
    machines = new Set<string>();
  let terrain: RailWorld | undefined;
  let actor = '';
  let standing = { x: 0, y: 0 };
  let pointed: Tile | null = null;
  let latestRevision = -1;
  let reopenMenuOnEnterpriseClose = false;
  const passengerPositions = new Set<string>();
  function say(words: string) {
    feedback.textContent = words;
    // The menu shows it, unless it is closed or a window lies over it.
    if (menu.open && !menu.hidden && !machineWindow.isOpen) return;
    note.textContent = words;
    noteUntil = performance.now() + 4000;
  }
  const send = (cmd: Command | BeltRun, revision: number): Promise<void> => {
    feedback.textContent = note.textContent = '';
    return network.workshopAction(workshopWire(cmd, revision)).then(() => {}, (e) =>
      say(e instanceof Error ? refusal(e.message) : 'Workshop request rejected.'));
  };
  const control = new Workshop(() => current!, (cmd, revision) => void send(cmd, revision));
  const machineWindow = new MachineWindowHost(host);
  let bag: () => readonly (ItemStack | null)[] = () => [];
  let carArt: LoadedAsset | undefined;
  /** The page of the machine's window that shows its worker is open. */
  let staffWanted = false;
  function openWindow(subject: MachineSubject) {
    staffWanted = false;
    if (!machineWindow.open(subject)) return false;
    suspendPlay?.();
    return true;
  }
  function openMachine() {
    return openWindow(workshopSubject(control, {
      send: (cmd) => send(cmd, control.read().works.revision),
      art: () => art,
      staff: () => (control.machine && enterprise.available
        ? enterpriseMachineStaffSummary(enterprise.snapshot, control.machine, current?.site.machines) : null),
      openStaff: (staffed) => {
        const machineId = control.machine?.id;
        machineWindow.close();
        if (!enterprise.openModal({ tab: staffed ? 'staff' : 'hire', ...(machineId === undefined ? {} : { machineId }) }))
          say(enterprise.lastError ?? 'Workshop staff data is still loading.');
      },
      tools: (open) => { staffWanted = open; machineWindow.refresh(); },
    }));
  }
  function openFreight(train: string, index: number) {
    if (!carArt) void loadGeneratedAsset('rail_freight_car').then((loaded) => { carArt = loaded; machineWindow.refresh(); }).catch(() => {});
    openWindow(freightSubject({
      car: () => rail.freightCar(train, index),
      around: () => camera && catalogueNow ? {
        machines: current?.works.machines ?? [], catalogue: catalogueNow, ports: role === 'owner' && !!current,
        player: tileOf(camera.spaceId, standing), bag: bag(),
        look: (animation) => carArt && { asset: carArt, animation },
      } : null,
      revision: () => current?.works.revision ?? 0,
      send: (action) => { note.textContent = ''; void rail.issue(action).then((wrong) => { if (wrong) say(wrong); }); },
      say,
    }));
  }
  let catalogueNow: MachineCatalogue | undefined;
  let beltPointer: number | null = null;
  function cancel(pointerId = beltPointer) {
    if (beltPointer === null || pointerId !== beltPointer) return;
    beltPointer = null;
    control.cancel();
    if (current) panel?.refresh();
  }
  const enterprise = new EnterpriseOverlayHost({
    host,
    sendCommand: (commandJson) => {
      if (typeof network.enterpriseCommand !== 'function') {
        return Promise.reject(new Error('Workshop staff controls are unavailable on this connection.'));
      }
      return network.enterpriseCommand(commandJson);
    },
    onOpenChange: (open) => {
      staffButton.setAttribute('aria-expanded', String(open));
      if (open) {
        suspendPlay?.();
        cancel();
        control.choose(null);
        rail.closePanel();
        reopenMenuOnEnterpriseClose = menu.open;
        menu.open = false;
      } else if (reopenMenuOnEnterpriseClose && !menu.hidden && !host.hidden) {
        reopenMenuOnEnterpriseClose = false;
        menu.open = true;
        if (!staffButton.hidden) staffButton.focus?.();
        else summary.focus?.();
      } else {
        reopenMenuOnEnterpriseClose = false;
      }
    },
  });
  staffButton.onclick = () => {
    feedback.textContent = '';
    if (!enterprise.openModal()) {
      feedback.textContent = enterprise.lastError ?? 'Workshop staff data is still loading.';
    }
  };
  function resetWorkshopSession(clearEnterprise: boolean) {
    cancel();
    if (clearEnterprise) {
      network.setEnterpriseVisible?.(false);
      reopenMenuOnEnterpriseClose = false;
      enterprise.clear();
      staffButton.hidden = true;
      staffButton.setAttribute('aria-expanded', 'false');
    }
    machineWindow.close();
    if (!scope) return;
    rail.clear();
    control.choose(null);
    control.target = null;
    scope = signature = railJson = actor = '';
    role = 'visitor';
    if (clearEnterprise) plotScope = '';
    current = terrain = view = camera = undefined;
    host.hidden = menu.hidden = true;
    menu.open = false;
    feedback.textContent = '';
    machines.clear();
    tracks.clear();
    passengerPositions.clear();
    latestRevision = -1;
    if (!art) loading = false;
  }
  function clear() {
    resetWorkshopSession(true);
  }
  function openArt(catalogue: MachineCatalogue) {
    if (art || loading) return;
    loading = true;
    void loadWorkshopArt(catalogue)
      .then((a) => {
        art = a;
        machineWindow.refresh();
      })
      .catch(() => {
        feedback.textContent = 'Workshop art unavailable. Re-enter the plot to retry.';
      });
  }
  menu.addEventListener('toggle', () => {
    if (menu.open) {
      if (enterprise.open) enterprise.closeModal();
      rail.closePanel();
      panel?.refresh();
    } else control.choose(null);
  });
  host.addEventListener('click', () => {
    if (rail.active) {
      menu.open = false;
      if (enterprise.open) enterprise.closeModal();
    }
  });
  /** What Escape closes next, or null when nothing here is open. */
  function topmost() {
    if (host.hidden) return null;
    if (machineWindow.isOpen) return machineWindow;
    if (enterprise.open) return enterprise;
    if (menu.open && !menu.hidden) return menu;
    return rail.active ? rail : null;
  }
  /** Closes one panel of the workshop or the railway. False when none is open, so the game may have the key. */
  function closeTopmost() {
    const open = topmost();
    if (open === machineWindow) machineWindow.back();
    else if (open === enterprise) enterprise.closeModal();
    else if (open === menu) closeMenu();
    else if (open === rail) rail.closePanel();
    return open !== null;
  }
  function closeMenu() {
    menu.open = false;
    summary.focus?.();
  }
  // In full screen the game has marked Escape as its own before it comes here.
  let marked = false, before: ReturnType<typeof topmost> = null;
  host.addEventListener('keydown', (e) => {
    marked = e.defaultPrevented;
    before = topmost();
  }, { capture: true });
  host.addEventListener('keydown', (e) => {
    // Something in the window that closed itself has used the key.
    const used = marked ? topmost() !== before : e.defaultPrevented;
    if (e.key === 'Escape' && !used && !closeTopmost()) return;
    e.stopPropagation();
  });
  function homeOf(snapshot: OverworldView, spaceId: number) {
    return snapshot.homesteads.get(spaceId) ??
      [...snapshot.homesteads].find((h) => h.residenceSpaceId !== undefined && h.residenceSpaceId + 1 === spaceId);
  }
  function readNow(snapshot: OverworldView, spaceId: number, tick: number) {
    const rows = network.industryRows(spaceId), home = homeOf(snapshot, spaceId);
    return rows && home ? source.read(rows, home.owner?.toHexString() ?? '', machineCatalogue(snapshot.content.registry), tick) : null;
  }
  /** What the machines here block. `sync` wants the ground without them. */
  function machinesOnGround(snapshot: OverworldView, spaceId: number) {
    return source.standing(readNow(snapshot, spaceId, Number(snapshot.clock?.authorityTick ?? 0n)), machineCatalogue(snapshot.content.registry));
  }
  function sync(
    snapshot: OverworldView,
    cam: WorkshopCamera,
    ground: CollisionMap,
    water: CollisionMap,
    canBuild: boolean,
    hidden: boolean,
    tick = Number(snapshot.clock?.authorityTick ?? 0n),
  ) {
    const { spaceId } = cam;
    const rows = network.industryRows(spaceId);
    const id = snapshot.identityHex;
    const player = id ? snapshot.players.get(id) : undefined;
    const home = homeOf(snapshot, spaceId);
    if (!rows || !id || !player || !home || player.spaceId !== spaceId) {
      clear();
      return;
    }
    const nextPlotScope = id + '/' + spaceId;
    const session = nextPlotScope + '/' + network.sessionGeneration;
    if (scope !== session) {
      const plotChanged = plotScope !== nextPlotScope;
      resetWorkshopSession(plotChanged);
      plotScope = nextPlotScope;
      scope = session;
      actor = id;
    }
    camera = cam;
    standing = { x: player.x, y: player.y };
    catalogueNow = machineCatalogue(snapshot.content.registry);
    bag = () => snapshot.playerCells.carried().filter(({ container }) => container !== 'equipment' && container !== 'crafting')
      .map(({ itemKind, quantity }) => (quantity > 0 ? { itemKind, quantity } : null));
    host.hidden = hidden;
    const { railway } = rows;
    const workshop = readNow(snapshot, spaceId, tick);
    const changed =
      railway?.snapshotJson !== railJson ||
      railway?.revision !== latestRevision ||
      workshop?.works !== current?.works;
    if (workshop && workshop.role !== role) {
      role = workshop.role;
      machineWindow.close();
      control.choose(null);
      menu.open = false;
    }
    if (railway && railway.snapshotJson !== railJson) {
      railJson = railway.snapshotJson;
      view = JSON.parse(railJson) as RailProjection;
      tracks = new Set(view.rails.map(key));
      passengerPositions.clear();
      for (const car of view.cars)
        for (const seat of car.seats) {
          if (seat.occupied && !seat.mine && seat.x !== undefined && seat.y !== undefined)
            passengerPositions.add(
              Math.round(seat.x * TILE_SIZE_FIXED) + ',' + Math.round(seat.y * TILE_SIZE_FIXED),
            );
        }
    }
    if (!railway && view) {
      rail.clear();
      view = undefined;
      tracks.clear();
      passengerPositions.clear();
      railJson = '';
      latestRevision = -1;
    }
    const mine = home.spaceId !== spaceId;
    const base = {
      spaceId,
      home,
      buildAllowed: true,
      role: canBuild ? ('builder' as const) : ('guest' as const),
      excavated: (x: number, y: number) => !!snapshot.cellarExcavations.get(JSON.stringify([spaceId, x, y])),
      obstruction: () => null,
    };
    // Collision already incorporates excavation rows in the subscribed space.
    const valid = estateSiteCheck(base);
    const inside = (p: Tile) => !valid(p);
    const clearTile = (p: Tile) => inside(p) && !tileTargetIsBlocked(ground, p) && !machines.has(key(p));
    const next: RailWorld = {
      loaded: inside,
      clear: clearTile,
      travel: (_, p) => inside(p),
      canStand: (_, p) => clearTile(p),
      canBoard: () => true,
      waterSource: (p) => !tileTargetIsBlocked(water, p),
      land: (_, p) =>
        !inside(p)
          ? null
          : mine
            ? { kind: 'mine', authorized: canBuild }
            : { kind: 'plot', role: canBuild ? 'builder' : 'guest' },
    };
    // Preserve the object used by the railway preview while terrain changes.
    if (!terrain) terrain = next;
    else Object.assign(terrain, next);
    if (workshop) {
      const catalogue = machineCatalogue(snapshot.content.registry);
      if (current?.works !== workshop.works || current.site.machines !== catalogue) {
        const { works } = workshop;
        machines = new Set(works.machines.flatMap((m) => footprint(m, catalogue).map(key)));
        const claim = {
          owner: works.owner,
          id: String(spaceId),
          type: mine ? ('mine' as const) : ('plot' as const),
        };
        current = {
          works,
          site: {
            // A builder builds for the owner. Others never get as far as a plan.
            actor: workshop.role === 'builder' ? works.owner : accountHexOf(id),
            machines: catalogue,
            automated: workshop.automated,
            loaded: (s) => s === spaceId,
            claim: (p) => (inside(p) ? claim : null),
            reachable: () => false,
            terrain: () => 'blocked',
          },
        };
      }
      current.may = (op) => workshopAllows(role, op);
      current.mayLoad = (machine, kind, store) => mayLoad(role, workshop.works, machine, kind, catalogue, store);
      current.skills = industrySkillEffects(snapshot.content.registry,
        Object.fromEntries([...snapshot.skillNodes].map(({ nodeId, rank }) => [nodeId, rank])));
      current.site.automated = workshop.automated;
      current.site.reachable = (p) =>
        canBuild && tileTargetWithinFixedReach(player.x, player.y, p, 4 * TILE_SIZE_FIXED);
      current.site.terrain = (p) =>
        tracks.has(key(p))
          ? 'blocked'
          : !tileTargetIsBlocked(ground, p)
            ? 'floor'
            : !mine && !tileTargetIsBlocked(water, p)
              ? 'water'
              : 'blocked';
      current.available = (kind) => {
        let n = 0;
        for (const cell of snapshot.playerCells.carried()) if (cell.itemKind === kind) n += cell.quantity;
        return n;
      };
      current.bag = bag;
      openArt(current.site.machines);
      if (art && !panel) {
        panel = workshopPanel(control, art, closeMenu);
        menu.append(panel.element);
      }
    } else if (current) {
      machineWindow.close();
      control.choose(null);
      current = undefined;
      machines.clear();
      menu.open = false;
    }
    if (changed && view && railway) {
      latestRevision = railway.revision;
      rail.update({
        state: view,
        terrain,
        spaceId,
        actor: id,
        revision: railway.revision,
        workshop: current?.works,
        // Riding and building are for the people of the homestead.
        watching: rows.workshop?.role === 'visitor',
      });
    }
    // Staff, wages and orders are the owner's business.
    const owns = role === 'owner', builds = canBuild && workshopAllows(role, 'place');
    network.setEnterpriseVisible?.(!!workshop && !!current && !hidden && owns && canBuild && !rail.riding(id)
      && home.spaceId === spaceId && (menu.open || enterprise.open || (machineWindow.isOpen && staffWanted)));
    if (workshop && current) {
      if (owns) {
        enterprise.sync({
          owner: accountHexOf(id),
          spaceId,
          sessionGeneration: network.sessionGeneration,
          snapshotJson: network.enterpriseSnapshotJson ?? null,
          fallbackWorks: current.works,
          machines: current.site.machines,
          canManage: canBuild && !rail.riding(id),
          hidden,
        });
        staffButton.hidden = !enterprise.available;
        const triggerText = enterprise.triggerLabel;
        if (staffButton.textContent !== triggerText) staffButton.textContent = triggerText;
      } else {
        if (enterprise.available) enterprise.clear();
        staffButton.hidden = true;
      }
    } else {
      enterprise.clear();
      staffButton.hidden = true;
    }
    const stamp = [
      current?.works.revision, current?.works.tick, workshop?.automated, railway?.revision, player.x, player.y,
      snapshot.playerCells.revision, enterprise.available, enterprise.snapshot?.state.revision ?? -1,
    ].join('/');
    if (hidden || rail.riding(id)) machineWindow.close();
    if (signature !== stamp) {
      if (menu.open) panel?.refresh();
      machineWindow.refresh();
    }
    signature = stamp;
    if (!menu.open || !workshop || !builds || rail.active || rail.riding(id) || enterprise.open) cancel();
    // The menu builds. A machine has its own window.
    menu.hidden = !workshop || rail.riding(id) || !builds;
    const label = workshop?.automated ? 'Workshop' : 'Hand mill';
    const text = menu.open ? 'Close ' + label + ' ×' : label;
    if (summary.textContent !== text) summary.textContent = text;
    if (note.textContent && performance.now() > noteUntil) note.textContent = '';
  }
  /** Whoever stands at a machine opens it by touching it, without a menu first. */
  function touchMachine(tile: Tile) {
    if (!current || !tileTargetWithinFixedReach(standing.x, standing.y, tile, MACHINE_REACH_TILES * TILE_SIZE_FIXED)) return false;
    const hit = current.works.machines.find((m) => footprint(m, current!.site.machines).some((t) => key(t) === key(tile)));
    if (!hit || machineBounds(hit, current.site.machines) === null) return false;
    control.select(tile);
    return openMachine();
  }
  /** Everything E can open here. The world picks the nearest, also among what is not of the workshop. */
  function interactions(): IndustryInteraction[] {
    if (!scope || !camera || host.hidden || rail.riding(actor)) return [];
    const from = { x: standing.x / TILE_SIZE_FIXED, y: standing.y / TILE_SIZE_FIXED }, found: IndustryInteraction[] = [];
    const add = (stableId: string, tile: Tile, reachFixed: number, name: string, activate: () => void) => found.push({
      kind: 'workshop', stableId, x: (tile.tileX + 0.5) * TILE_SIZE_FIXED, y: (tile.tileY + 0.5) * TILE_SIZE_FIXED, reachFixed,
      last: reachFixed === BELT_REACH_FIXED, prompt: `[E] Open ${name}`, activate,
    });
    for (const m of current?.works.machines ?? []) {
      // No machine is wider than its reach, so most of them need no closer look.
      if (tilesAway(m, from) > 2 * MACHINE_REACH_TILES) continue;
      const { machines: catalogue } = current!.site;
      const reach = machineBounds(m, catalogue) === null ? BELT_REACH_FIXED : CHEST_INTERACTION_REACH_FIXED;
      const tile = nearestInReach(footprint(m, catalogue), (t) => tilesAway(t, from));
      if (tile) add(`machine:${m.id}`, tile, reach, catalogue.machines.get(m.kind)?.definition.displayName ?? 'machine', () => {
        control.select(tile);
        openMachine();
      });
    }
    const player = tileOf(camera.spaceId, standing);
    for (const car of rail.freightCars())
      if (car.at && besideCar(car, player)) add(`freight:${car.train}:${car.index}`, car.at, CHEST_INTERACTION_REACH_FIXED, 'freight car', () => openFreight(car.train, car.index));
    return found;
  }
  function pointer(
    screenX: number,
    screenY: number,
    zoom: number,
    phase: 'down' | 'move' | 'up',
    pointerId: number,
  ) {
    if (enterprise.open || machineWindow.isOpen) {
      cancel(pointerId);
      return false;
    }
    if (beltPointer !== null && beltPointer !== pointerId) return true;
    const click = phase === 'down';
    if (phase === 'up') {
      if (beltPointer !== pointerId) return false;
      if (!camera || host.hidden || menu.hidden || !menu.open || rail.active || !current) {
        cancel();
        return false;
      }
      beltPointer = null;
      const { x, y } = pointerInFrame(screenX, screenY, zoom, camera.scale);
      control.release(workshopBuildTile(camera, x, y, current.works));
      panel?.refresh();
      return true;
    }
    if (host.hidden || !camera) return false;
    const { x, y } = pointerInFrame(screenX, screenY, zoom, camera.scale);
    if (phase === 'move') pointed = workshopTile(camera, x, y);
    if (rail.active) {
      const c = { x: camera.cameraX, y: camera.cameraY };
      rail.hover(x / camera.scale, y / camera.scale, c);
      return click ? rail.click(x / camera.scale, y / camera.scale, c) : true;
    }
    if (!menu.open || menu.hidden || !current || !panel) return click && touchMachine(workshopTile(camera, x, y));
    const p = control.part ? workshopBuildTile(camera, x, y, current.works) : workshopTile(camera, x, y);
    const changed = !control.target || key(control.target) !== key(p);
    control.hover(p);
    if (click) {
      if (control.part === 'belt_straight') beltPointer = pointerId;
      control.press(p);
      if (!control.part) openMachine();
    }
    if (changed || click) panel.refresh();
    return true;
  }
  function scene(sprites: OverworldArt, now: number): WorkshopScene | null {
    return scope && camera && current && art ? {
      camera, works: current.works, catalogue: current.site.machines, art, items: sprites.itemIcons, ms: now,
      ghost: menu.open && !host.hidden ? control.ghost : null,
      selectedId: menu.open ? control.machine?.id : undefined,
    } : null;
  }
  /** Machines that stand up, for the painter to sort with the people around them. */
  function depthItems(sprites: OverworldArt, now: number) {
    const shown = scene(sprites, now);
    return shown ? workshopDepthItems(shown) : [];
  }
  /** What lies on the ground, under everybody: belts, shafts, rails and trains. */
  function draw(ctx: CanvasRenderingContext2D, snapshot: OverworldView, sprites: OverworldArt, now: number) {
    if (!scope || !camera) return;
    machineWindow.useIcons(sprites.itemIcons);
    const shown = scene(sprites, now);
    if (shown) drawWorkshopGround(ctx, shown);
    ctx.save();
    ctx.scale(camera.scale, camera.scale);
    rail.draw(ctx, { x: camera.cameraX, y: camera.cameraY }, now, (context, id, x, y, direction) => {
      const facing = ({ north: 'up', east: 'right', south: 'down', west: 'left' } as const)[direction];
      const appearance = dressedAppearance(snapshot, id, snapshot.appearances.get(id) ?? DEFAULT_PLAYER_APPEARANCE);
      drawOverworldAvatar(context, sprites, x, y, facing, false, 0, 0, 0, 1, null, null, appearance);
    });
    ctx.restore();
  }
  const labels = new WorkshopLabels();
  /** One line for whoever reads machines at a glance (Workshop Eye, Flow Reader). */
  function label(tick: number) {
    if (!current?.skills || !camera || !scope || host.hidden || rail.riding(actor)) return null;
    return labels.read(current.works, current.site.machines, current.skills, control.target ?? pointed,
      { tileX: standing.x / TILE_SIZE_FIXED, tileY: standing.y / TILE_SIZE_FIXED }, tick);
  }
  return {
    sync,
    machinesOnGround,
    label,
    clear,
    draw,
    depthItems,
    pointer,
    interactions,
    closeTopmost,
    cancel,
    get targeting() {
      return !host.hidden && (enterprise.open || machineWindow.isOpen || rail.active || (menu.open && !menu.hidden));
    },
    get enterpriseOpen() {
      return enterprise.open || machineWindow.isOpen;
    },
    passengerAt: (local: boolean, x: number, y: number) =>
      local ? !!actor && rail.riding(actor) : passengerPositions.has(x + ',' + y),
    riding: () => !!actor && rail.riding(actor),
    leave: () => {
      if (beltPointer !== null) return;
      if (current) control.hover(null);
      pointed = null;
      rail.hover(NaN, NaN, { x: 0, y: 0 });
    },
  };
}
