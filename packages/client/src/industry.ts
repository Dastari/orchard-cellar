import {
  TILE_SIZE_FIXED,
  industrySkillEffects,
  tileTargetIsBlocked,
  tileTargetWithinFixedReach,
  type CollisionMap,
} from '@orchard/sim';
import { estateSiteCheck, type BeltRun } from '@orchard/sim/industrial-layout';
import { footprint, machineCatalogue, readWorks, type Command, type MachineCatalogue, type Tile } from '@orchard/sim/automation';
import { key, type RailWorld } from '@orchard/sim/railway';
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
import { WorkshopLabels } from './workshop-labels.js';
import { Workshop, refusal, type WorkshopSnapshot } from './workshop.js';
import { MachineWindowHost } from './machine-window.js';
import { workshopPanel, type WorkshopEnterpriseHooks } from './workshop-panel.js';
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
  host.append(menu);
  host.hidden = menu.hidden = true;
  document.body.append(host);
  const rail = new RailwayClient(host, (args) => network.railwayAction(args.commandJson));
  let scope = '',
    plotScope = '',
    art: WorkshopArt | undefined,
    loading = false;
  let panel: ReturnType<typeof workshopPanel> | undefined;
  let current: WorkshopSnapshot | undefined;
  let camera: WorkshopCamera | undefined;
  let railJson = '',
    workJson = '',
    signature = '';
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
  const send = (cmd: Command | BeltRun, revision: number) => {
    feedback.textContent = '';
    void network.workshopAction(workshopWire(cmd, revision)).catch((e) => {
      feedback.textContent = e instanceof Error ? refusal(e.message) : 'Workshop request rejected.';
    });
  };
  const control = new Workshop(() => current!, send);
  const machineWindow = new MachineWindowHost(host, control, (command) => send(command, control.read().works.revision));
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
  const enterpriseHooks: WorkshopEnterpriseHooks = {
    isAvailable: () => enterprise.available,
    readMachineStaff: (machine) => enterpriseMachineStaffSummary(enterprise.snapshot, machine, current?.site.machines),
    openEnterprise: (opts) => {
      if (!enterprise.openModal(opts)) {
        feedback.textContent = enterprise.lastError ?? 'Workshop staff data is still loading.';
      }
    },
  };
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
    scope = signature = railJson = workJson = actor = '';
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
  host.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      // A window that closed itself has used the key.
      if (e.defaultPrevented) return;
      if (machineWindow.isOpen) {
        machineWindow.close();
        return;
      }
      if (enterprise.open) {
        if (!e.defaultPrevented) enterprise.closeModal();
        return;
      }
      menu.open = false;
      rail.closePanel();
    }
  });
  function sync(
    snapshot: OverworldView,
    cam: WorkshopCamera,
    ground: CollisionMap,
    water: CollisionMap,
    canBuild: boolean,
    selected: WorkshopSnapshot['selected'],
    hidden: boolean,
  ) {
    const { spaceId } = cam;
    const rows = network.industryRows(spaceId);
    const id = snapshot.identityHex;
    const player = id ? snapshot.players.get(id) : undefined;
    const home =
      snapshot.homesteads.get(spaceId) ??
      [...snapshot.homesteads].find((h) => h.residenceSpaceId !== undefined && h.residenceSpaceId + 1 === spaceId);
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
    host.hidden = hidden;
    const { workshop, railway } = rows;
    const changed =
      railway?.snapshotJson !== railJson ||
      railway?.revision !== latestRevision ||
      (workshop?.stateJson ?? '') !== workJson;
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
      if (!current || workshop.stateJson !== workJson || current.site.machines !== catalogue) {
        workJson = workshop.stateJson;
        const works = readWorks(workJson, catalogue, 0);
        machines = new Set(works.machines.flatMap((m) => footprint(m, catalogue).map(key)));
        const claim = {
          owner: works.owner,
          id: String(spaceId),
          type: mine ? ('mine' as const) : ('plot' as const),
        };
        current = {
          works,
          selected,
          site: {
            actor: accountHexOf(id),
            machines: catalogue,
            automated: workshop.automated,
            loaded: (s) => s === spaceId,
            claim: (p) => (inside(p) ? claim : null),
            reachable: () => false,
            terrain: () => 'blocked',
          },
        };
      }
      current.selected = selected;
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
      openArt(current.site.machines);
      if (art && !panel) {
        panel = workshopPanel(control, art, enterpriseHooks);
        menu.append(panel.element);
      }
    } else if (current) {
      machineWindow.close();
      control.choose(null);
      current = undefined;
      machines.clear();
      workJson = '';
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
      });
    }
    network.setEnterpriseVisible?.(!!workshop && !!current && !hidden && canBuild && !rail.riding(id)
      && home.spaceId === spaceId && (menu.open || enterprise.open));
    if (workshop && current) {
      const enterpriseJson = network.enterpriseSnapshotJson ?? null;
      enterprise.sync({
        owner: accountHexOf(id),
        spaceId,
        sessionGeneration: network.sessionGeneration,
        snapshotJson: enterpriseJson,
        fallbackWorks: current.works,
        machines: current.site.machines,
        canManage: canBuild && !rail.riding(id),
        hidden,
      });
      staffButton.hidden = !enterprise.available;
      const triggerText = enterprise.triggerLabel;
      if (staffButton.textContent !== triggerText) staffButton.textContent = triggerText;
      const stamp = [
        current.works.revision,
        current.works.tick,
        selected?.kind,
        selected?.count,
        workshop.automated,
        player.x,
        player.y,
        enterprise.available,
        enterprise.snapshot?.state.revision ?? -1,
      ].join('/');
      if (hidden || !canBuild || !menu.open) machineWindow.close();
      if (menu.open && signature !== stamp) {
        panel?.refresh();
        machineWindow.refresh();
      }
      signature = stamp;
    } else {
      enterprise.clear();
      staffButton.hidden = true;
    }
    if (!menu.open || !workshop || !canBuild || rail.active || rail.riding(id) || enterprise.open) cancel();
    menu.hidden = !workshop || !canBuild || rail.riding(id);
    const label = workshop?.automated ? 'Workshop' : 'Hand mill';
    const text = menu.open ? 'Close ' + label + ' ×' : label;
    if (summary.textContent !== text) summary.textContent = text;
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
    if (!menu.open || menu.hidden || !current || !panel) return false;
    const p = control.part ? workshopBuildTile(camera, x, y, current.works) : workshopTile(camera, x, y);
    const changed = !control.target || key(control.target) !== key(p);
    control.hover(p);
    if (click) {
      if (control.part === 'belt_straight') beltPointer = pointerId;
      control.press(p);
      if (!control.part && machineWindow.open()) suspendPlay?.();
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
    label,
    clear,
    draw,
    depthItems,
    pointer,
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
