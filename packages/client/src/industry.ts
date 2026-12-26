import {
  CHEST_INTERACTION_REACH_FIXED,
  TILE_SIZE_FIXED,
  industrySkillEffects,
  tileTargetIsBlocked,
  tileTargetWithinFixedReach,
  type CollisionMap,
  type ContentRegistry,
  type ItemStack,
} from '@orchard/sim';
import { estateSiteCheck, type BeltRun } from '@orchard/sim/industrial-layout';
import {
  cliffFall, feet, footprint, groundAt, landHeights, landLevel, machineBounds, machineCatalogue, mayLoad, workshopAllows, type Command, type LandHeights, type MachineCatalogue, type Tile, type WorkshopRole,
} from '@orchard/sim/automation';
import { key, type RailWorld } from '@orchard/sim/railway';
import { loadGeneratedAsset, type LoadedAsset } from '@orchard/ui';
import { CAR_CARRIER, lookInside } from '@orchard/ui/game';
import { DEFAULT_PLAYER_APPEARANCE, drawOverworldAvatar, type OverworldArt } from '@orchard/engine/overworld-art';
import { dressedAppearance } from './gameplay-wardrobe.js';
import { accountHexOf } from './camp-session.js';
import type { OverworldConnection, OverworldView } from './net/overworld-connection.js';
import {
  EnterpriseOverlayHost,
  enterpriseMachineStaffSummary,
  type EnterpriseNetwork,
} from './enterprise.js';
import type { DrawRider } from './rail-render.js';
import { RailwayClient, type RailProjection } from './railway.js';
import { besideCar, freightSubject, hasFreePlace } from './railway-freight.js';
import { WorkshopLabels } from './workshop-labels.js';
import { WorkshopSource } from './workshop-source.js';
import { Workshop, refusal, type WorkshopSnapshot } from './workshop.js';
import { MachineWindowHost, workshopSubject, type MachineSubject } from './machine-window.js';
import { nearestInReach, tilesAway } from './content/station-labels.js';
import { cropCalendarOffsetForSnapshot } from './content/timing-clock.js';
import { DAY_MINUTES, dayMinutesOf } from '@orchard/sim/calendar-pace';
import { WORKSHOP_MENU, workshopMenu } from './workshop-panel.js';
import { DockMenuHost, type DockSubject } from './dock-menu.js';
import {
  drawWorkshopGround,
  loadWorkshopArt,
  workshopBuildTile,
  workshopDepthItems,
  workshopLights,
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
    const { kind, direction, tileX, tileY, end } = action.plan;
    return JSON.stringify({ revision, op: action.op, kind, direction, tileX, tileY, ...(end ? { endX: end[0], endY: end[1] } : {}) });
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
  if (action.op === 'pick') return JSON.stringify({ revision, op: action.op, id: action.id, pick: action.pick });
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

/** `free` is how many CSS pixels a menu leaves free under itself on a desktop, for what the game shows there. */
export function industryHud(network: IndustryNetwork, suspendPlay?: () => void, free?: () => number, sortBag?: () => void, clock?: () => boolean) {
  const host = document.createElement('div');
  // The menus stand on a canvas, so whoever listens hears here what went wrong.
  const feedback = document.createElement('div');
  feedback.className = 'enterprise-sr-status';
  feedback.setAttribute('role', 'status');
  // Somebody in another's workshop has no menu, so a refusal needs a place of its own.
  const note = document.createElement('div');
  note.className = 'workshop-note';
  note.setAttribute('role', 'status');
  host.append(feedback, note);
  host.hidden = true;
  document.body.append(host);
  /** Whether the menu of the workshop is open, and whether there is one for this player here. */
  let menuOpen = false, offered = false;
  const rail = new RailwayClient((args) => network.railwayAction(args.commandJson), openFreight, () => syncMenus());
  let scope = '',
    plotScope = '',
    art: WorkshopArt | undefined,
    loading = false;
  let current: WorkshopSnapshot | undefined;
  let camera: WorkshopCamera | undefined;
  /** The hills of the land here, worked out once for each ground. */
  let hills: { readonly ground: CollisionMap; readonly heights: LandHeights | null } | undefined;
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
    syncMenus();
    // The menu shows it, unless it is closed or a window lies over it.
    if (menuOpen && offered && !machineWindow.isOpen) return;
    note.textContent = words;
    noteUntil = performance.now() + 4000;
  }
  const send = (cmd: Command | BeltRun, revision: number): Promise<void> => {
    feedback.textContent = note.textContent = '';
    return network.workshopAction(workshopWire(cmd, revision)).then(() => {}, (e) =>
      say(e instanceof Error ? refusal(e.message) : 'Workshop request rejected.'));
  };
  const control = new Workshop(() => current!, (cmd, revision) => void send(cmd, revision));
  const machineWindow = new MachineWindowHost(host, sortBag);
  let bag: () => readonly (ItemStack | null)[] = () => [];
  let carried: (kind: string) => number = () => 0;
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
      ...(clock ? { clock } : {}),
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
        player: tileOf(camera.spaceId, standing), bag: bag(), ...(hills?.heights ? { level: hills.heights.level } : {}),
        look: (animation) => carArt && { asset: carArt, animation },
        inside: (chest) => registryNow && lookInside(registryNow, chest, filledNow, CAR_CARRIER),
      } : null,
      revision: () => current?.works.revision ?? 0,
      send: (action) => { note.textContent = ''; void rail.issue(action).then((wrong) => { if (wrong) say(wrong); }); },
      close: () => machineWindow.close(), refresh: () => machineWindow.refresh(),
      say,
    }));
  }
  let catalogueNow: MachineCatalogue | undefined;
  let registryNow: ContentRegistry | null = null, filledNow: OverworldView['filledCells'];
  let beltPointer: number | null = null;
  function cancel(pointerId = beltPointer) {
    if (beltPointer === null || pointerId !== beltPointer) return;
    beltPointer = null;
    control.cancel();
    syncMenus();
  }
  const dock = new DockMenuHost(host, free);
  const workshopDock: DockSubject = {
    id: 'workshop',
    read: () => workshopMenu(control, {
      title: menuTitle(), art, cliffs: !!hills?.heights, touch: globalThis.matchMedia?.('(pointer: coarse)').matches === true, message: feedback.textContent ?? '',
      staff: enterprise.available ? enterprise.triggerLabel : undefined,
    }),
    act(id) {
      feedback.textContent = '';
      if (id === WORKSHOP_MENU.staff) openStaff();
      else if (id === WORKSHOP_MENU.rotate) control.rotate();
      else control.choose(id.startsWith(WORKSHOP_MENU.part) ? id.slice(WORKSHOP_MENU.part.length) : null);
      syncMenus();
    },
    close: putMenuAway,
  };
  const railwayDock: DockSubject = {
    id: 'railway',
    read: () => rail.menu(carried),
    act: (id) => rail.act(id),
    close: () => rail.closePanel(),
  };
  const menuTitle = () => (current?.site.automated ? 'Workshop' : 'Hand mill');
  /** Shows the menu that is open, as it is now. */
  function syncMenus() {
    const free = host.hidden || enterprise.open;
    dock.show(free ? null : menuOpen && offered && current ? workshopDock : rail.active ? railwayDock : null);
  }
  function openMenu() {
    if (!offered || host.hidden) return;
    if (enterprise.open) enterprise.closeModal();
    rail.closePanel();
    feedback.textContent = '';
    menuOpen = true;
    syncMenus();
  }
  function closeMenu() {
    menuOpen = false;
    control.choose(null);
    syncMenus();
  }
  /** Closed by whoever builds, who may open it again further on and go on. */
  function putMenuAway() {
    menuOpen = false;
    control.putAway();
    syncMenus();
  }
  function openStaff() {
    if (!enterprise.openModal()) say(enterprise.lastError ?? 'Workshop staff data is still loading.');
  }
  let dayMinutes = DAY_MINUTES;
  const enterprise = new EnterpriseOverlayHost({
    host,
    dayMinutes: () => dayMinutes,
    sendCommand: (commandJson) => {
      if (typeof network.enterpriseCommand !== 'function') {
        return Promise.reject(new Error('Workshop staff controls are unavailable on this connection.'));
      }
      return network.enterpriseCommand(commandJson);
    },
    onOpenChange: (open) => {
      if (open) {
        suspendPlay?.();
        cancel();
        control.choose(null);
        rail.closePanel();
        reopenMenuOnEnterpriseClose = menuOpen;
        menuOpen = false;
      } else {
        menuOpen = reopenMenuOnEnterpriseClose && offered && !host.hidden;
        reopenMenuOnEnterpriseClose = false;
      }
      syncMenus();
    },
  });
  function resetWorkshopSession(clearEnterprise: boolean) {
    cancel();
    if (clearEnterprise) {
      network.setEnterpriseVisible?.(false);
      reopenMenuOnEnterpriseClose = false;
      enterprise.clear();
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
    host.hidden = true;
    menuOpen = offered = false;
    feedback.textContent = '';
    syncMenus();
    machines.clear();
    tracks.clear();
    occupiedCache = EMPTY_TILES;
    occupiedDirty = false;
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
        syncMenus();
      })
      .catch(() => {
        say('Workshop art unavailable. Re-enter the plot to retry.');
      });
  }
  /** What Escape closes next, or null when nothing here is open. */
  function topmost() {
    if (host.hidden) return null;
    if (machineWindow.isOpen) return machineWindow;
    if (enterprise.open) return enterprise;
    if (menuOpen && offered) return control;
    return rail.active ? rail : null;
  }
  /** Closes one panel of the workshop or the railway. False when none is open, so the game may have the key. */
  function closeTopmost() {
    const open = topmost();
    if (open === machineWindow) machineWindow.back();
    else if (open === enterprise) enterprise.closeModal();
    else if (open === control && control.takeBack()) syncMenus();
    else if (open === control) closeMenu();
    else if (open === rail) rail.closePanel();
    return open !== null;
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
    if (e.key === 'Escape' ? !used && !closeTopmost() : !used && !machineWindow.isOpen && !enterprise.open) return;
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
    dayMinutes = dayMinutesOf(cropCalendarOffsetForSnapshot(snapshot));
    if (hills?.ground !== ground) hills = { ground, heights: landHeights(ground) };
    rail.heights = hills.heights;
    standing = { x: player.x, y: player.y };
    catalogueNow = machineCatalogue(snapshot.content.registry);
    registryNow = snapshot.content.registry; filledNow = snapshot.filledCells;
    bag = () => snapshot.playerCells.carried().filter(({ container }) => container !== 'equipment' && container !== 'crafting')
      .map(({ itemKind, quantity }) => (quantity > 0 ? { itemKind, quantity } : null));
    carried = (kind) => {
      let n = 0;
      for (const cell of snapshot.playerCells.carried()) if (cell.itemKind === kind) n += cell.quantity;
      return n;
    };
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
      closeMenu();
    }
    if (railway && railway.snapshotJson !== railJson) {
      railJson = railway.snapshotJson;
      view = JSON.parse(railJson) as RailProjection;
      tracks = new Set(view.rails.map(key));
      occupiedDirty = true;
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
      occupiedDirty = true;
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
      level: (p) => landLevel(ground, p),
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
        occupiedDirty = true;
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
      current.site.terrain = (p) => (tracks.has(key(p)) ? 'blocked' : groundAt(ground, () => (mine ? null : water), p));
      current.site.fall = (p, side) => cliffFall(ground, p, side);
      current.available = carried;
      current.bag = bag;
      openArt(current.site.machines);
    } else if (current) {
      machineWindow.close();
      closeMenu();
      current = undefined;
      machines.clear();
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
      && home.spaceId === spaceId && (menuOpen || enterprise.open || (machineWindow.isOpen && staffWanted)));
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
      } else if (enterprise.available) enterprise.clear();
    } else enterprise.clear();
    const stamp = [
      current?.works.revision, current?.works.tick, workshop?.automated, railway?.revision, player.x, player.y,
      snapshot.playerCells.revision, snapshot.filledCells?.revision, enterprise.available, enterprise.snapshot?.state.revision ?? -1,
    ].join('/');
    if (hidden || rail.riding(id)) machineWindow.close();
    // The menu builds. A machine has its own window.
    offered = !!workshop && !rail.riding(id) && builds;
    const fresh = [stamp, hidden, offered, rail.offered, enterprise.available && enterprise.triggerLabel].join('/');
    if (signature !== fresh) {
      signature = fresh;
      if (!offered && menuOpen) closeMenu();
      syncMenus();
      machineWindow.refresh();
    }
    if (!menuOpen || !offered || rail.active || enterprise.open) cancel();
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
  /** `inArms` is the chest or barrel somebody carries, which E puts into a car. Everything E can open here. The world picks the nearest, also among what is not of the workshop. */
  function interactions(inArms: string | null = null): IndustryInteraction[] {
    if (!scope || !camera || host.hidden || rail.riding(actor)) return [];
    const from = { x: standing.x / TILE_SIZE_FIXED, y: standing.y / TILE_SIZE_FIXED }, found: IndustryInteraction[] = [];
    const add = (stableId: string, tile: Tile, reachFixed: number, does: string, activate: () => void) => found.push({
      kind: 'workshop', stableId, x: (tile.tileX + 0.5) * TILE_SIZE_FIXED, y: (tile.tileY + 0.5) * TILE_SIZE_FIXED, reachFixed,
      last: reachFixed === BELT_REACH_FIXED, prompt: `[E] ${does}`, activate,
    });
    for (const m of current?.works.machines ?? []) {
      // No machine is wider than its reach, so most of them need no closer look.
      if (feet(m).every((foot) => tilesAway(foot, from) > 2 * MACHINE_REACH_TILES)) continue;
      const { machines: catalogue } = current!.site;
      const reach = machineBounds(m, catalogue) === null ? BELT_REACH_FIXED : CHEST_INTERACTION_REACH_FIXED;
      const tile = nearestInReach(footprint(m, catalogue), (t) => tilesAway(t, from));
      if (tile) add(`machine:${m.id}`, tile, reach, `Open ${catalogue.machines.get(m.kind)?.definition.displayName ?? 'machine'}`, () => {
        control.select(tile);
        openMachine();
      });
    }
    const player = tileOf(camera.spaceId, standing), level = hills?.heights?.level;
    for (const car of rail.freightCars()) {
      if (!car.at || !besideCar(car, player)) continue;
      // Nobody lifts a chest over the edge of a cliff.
      const { train, index } = car, loads = inArms !== null && hasFreePlace(car) && level?.(player) === level?.(car.at);
      add(`freight:${train}:${index}`, car.at, CHEST_INTERACTION_REACH_FIXED, loads ? `Load ${inArms}` : 'Open freight car', () => {
        if (!loads) { openFreight(train, index); return; }
        note.textContent = '';
        void rail.issue({ op: 'stow', train, car: index }).then((wrong) => { if (wrong) say(wrong); });
      });
    }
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
      if (!camera || host.hidden || !offered || !menuOpen || rail.active || !current) {
        cancel();
        return false;
      }
      beltPointer = null;
      const { x, y } = pointerInFrame(screenX, screenY, zoom, camera.scale);
      control.release(workshopBuildTile(camera, x, y, current.works, hills?.heights));
      syncMenus();
      return true;
    }
    if (host.hidden || !camera) return false;
    const { x, y } = pointerInFrame(screenX, screenY, zoom, camera.scale);
    if (phase === 'move') pointed = workshopTile(camera, x, y, hills?.heights);
    if (rail.active) {
      const c = { x: camera.cameraX, y: camera.cameraY };
      rail.hover(x / camera.scale, y / camera.scale, c);
      return click ? rail.click(x / camera.scale, y / camera.scale, c) : true;
    }
    if (!menuOpen || !offered || !current) return click && touchMachine(workshopTile(camera, x, y, hills?.heights));
    const p = control.part ? workshopBuildTile(camera, x, y, current.works, hills?.heights) : workshopTile(camera, x, y, hills?.heights);
    const changed = !control.target || key(control.target) !== key(p);
    control.hover(p);
    if (click) {
      control.press(p);
      if (control.dragging) beltPointer = pointerId;
      if (!control.part) openMachine();
    }
    if (changed || click) syncMenus();
    return true;
  }
  function scene(sprites: OverworldArt, now: number): WorkshopScene | null {
    return scope && camera && current && art ? {
      camera, works: current.works, catalogue: current.site.machines, art, items: sprites.itemIcons, ms: now,
      ghost: menuOpen && !host.hidden ? control.ghost : null,
      selectedId: menuOpen ? control.machine?.id : undefined, heights: hills?.heights,
    } : null;
  }
  /** The people on the trains, in their own clothes. */
  const rider = (snapshot: OverworldView, sprites: OverworldArt): DrawRider => (context, id, x, y, direction) => {
    const facing = ({ north: 'up', east: 'right', south: 'down', west: 'left' } as const)[direction];
    const appearance = dressedAppearance(snapshot, id, snapshot.appearances.get(id) ?? DEFAULT_PLAYER_APPEARANCE);
    drawOverworldAvatar(context, sprites, x, y, facing, false, 0, 0, 0, 1, null, null, appearance);
  };
  /** Machines that stand up, and everything on a hill, for the painter to sort with the people around them. */
  function depthItems(snapshot: OverworldView, sprites: OverworldArt, now: number) {
    if (!scope || !camera) return [];
    const shown = scene(sprites, now);
    return [...(shown ? workshopDepthItems(shown) : []),
      ...rail.depthItems({ x: camera.cameraX, y: camera.cameraY, scale: camera.scale }, now, rider(snapshot, sprites))];
  }
  /** What shines by itself: storm jars. */
  const lights = () => (current && camera ? workshopLights(current.works, camera.spaceId, current.site.machines, hills?.heights) : []);
  /** What lies on level ground, under everybody: belts, shafts, rails and trains. */
  function draw(ctx: CanvasRenderingContext2D, snapshot: OverworldView, sprites: OverworldArt, now: number) {
    if (!scope || !camera) return;
    machineWindow.useIcons(sprites.itemIcons);
    dock.useIcons(sprites.itemIcons);
    const shown = scene(sprites, now);
    if (shown) drawWorkshopGround(ctx, shown);
    ctx.save();
    ctx.scale(camera.scale, camera.scale);
    rail.draw(ctx, { x: camera.cameraX, y: camera.cameraY }, now, rider(snapshot, sprites));
    ctx.restore();
  }
  const labels = new WorkshopLabels();
  /** One line for whoever reads machines at a glance (Workshop Eye, Flow Reader). */
  function label(tick: number) {
    if (!current?.skills || !camera || !scope || host.hidden || rail.riding(actor)) return null;
    return labels.read(current.works, current.site.machines, current.skills, control.target ?? pointed,
      { tileX: standing.x / TILE_SIZE_FIXED, tileY: standing.y / TILE_SIZE_FIXED }, tick, hills?.heights);
  }
  const EMPTY_TILES: readonly { readonly tileX: number; readonly tileY: number }[] = [];
  let occupiedCache: readonly { readonly tileX: number; readonly tileY: number }[] = EMPTY_TILES;
  let occupiedDirty = false;
  /** Tiles occupied by machines or tracks in the active space, so overhanging cliff-edge rocks leave them clear. */
  function occupiedTiles(): readonly { readonly tileX: number; readonly tileY: number }[] {
    if (!occupiedDirty) return occupiedCache;
    occupiedDirty = false;
    const spaceId = camera?.spaceId;
    if (spaceId === undefined) return occupiedCache = EMPTY_TILES;
    const seen = new Set<string>();
    const result: { readonly tileX: number; readonly tileY: number }[] = [];
    const add = (tileX: number, tileY: number) => {
      const k = `${tileX},${tileY}`;
      if (seen.has(k)) return;
      seen.add(k);
      result.push({ tileX, tileY });
    };
    if (current) {
      for (const m of current.works.machines) {
        if (m.spaceId !== spaceId) continue;
        for (const t of footprint(m, current.site.machines)) add(t.tileX, t.tileY);
      }
    }
    if (view) {
      for (const r of view.rails) {
        if (r.spaceId === spaceId) add(r.tileX, r.tileY);
      }
    }
    return occupiedCache = result.length === 0 ? EMPTY_TILES : result;
  }
  return {
    sync,
    machinesOnGround,
    occupiedTiles,
    get audibleMachines() { return current?.works.machines; },
    label,
    clear,
    draw,
    depthItems,
    lights,
    pointer,
    interactions,
    closeTopmost,
    cancel,
    get targeting() {
      return !host.hidden && (enterprise.open || machineWindow.isOpen || rail.active || (menuOpen && offered));
    },
    /** The buttons for the row of the HUD: whether there is one here, what it is called and whether its menu is open. */
    get menus() {
      return {
        workshop: offered ? { name: menuTitle(), open: menuOpen } : undefined,
        railway: rail.offered ? { name: 'Railway', open: rail.active } : undefined,
      };
    },
    toggleWorkshop: () => (menuOpen ? putMenuAway() : openMenu()),
    toggleRailway() {
      if (rail.active) return rail.closePanel();
      if (host.hidden) return;
      if (enterprise.open) enterprise.closeModal();
      closeMenu();
      rail.openPanel();
    },
    get enterpriseOpen() {
      return enterprise.open || machineWindow.isOpen;
    },
    passengerAt: (local: boolean, x: number, y: number) =>
      local ? !!actor && rail.riding(actor) : passengerPositions.has(x + ',' + y),
    rideSound: () => actor ? rail.rideSound(actor) : undefined,
    riding: () => !!actor && rail.riding(actor),
    leave: () => {
      if (beltPointer !== null) return;
      if (current) control.hover(null);
      pointed = null;
      rail.hover(NaN, NaN, { x: 0, y: 0 });
    },
  };
}
