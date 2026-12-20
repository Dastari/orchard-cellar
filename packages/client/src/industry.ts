import {
  TILE_SIZE_FIXED,
  tileTargetIsBlocked,
  tileTargetWithinFixedReach,
  type CollisionMap,
} from '@orchard/sim';
import { estateSiteCheck, type BeltRun } from '@orchard/sim/industrial-layout';
import { footprint, type Command, type Works, type Tile } from '@orchard/sim/automation';
import { key, type RailWorld } from '@orchard/sim/railway';
import { drawOverworldAvatar, type OverworldArt } from '@orchard/engine/overworld-art';
import { playerLook, drawWorldResident } from './gameplay-residents.js';
import type { OverworldConnection, OverworldView } from './net/overworld-connection.js';
import { RailwayClient, type RailProjection } from './railway.js';
import { Workshop, type WorkshopSnapshot } from './workshop.js';
import { workshopPanel } from './workshop-panel.js';
import {
  drawWorkshop,
  loadWorkshopArt,
  workshopBuildTile,
  workshopTile,
  type WorkshopArt,
  type WorkshopCamera,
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
    });
  return JSON.stringify({ revision, op: action.op, id: action.id });
}

export function pointerInFrame(x: number, y: number, zoom: number, scale: number) {
  return { x: (x * scale) / zoom, y: (y * scale) / zoom };
}

export function industryHud(network: OverworldConnection) {
  const host = document.createElement('div');
  const menu = document.createElement('details');
  menu.className = 'workshop-menu';
  const summary = document.createElement('summary');
  summary.textContent = 'Workshop';
  const feedback = document.createElement('div');
  feedback.setAttribute('role', 'status');
  menu.append(summary, feedback);
  host.append(menu);
  host.hidden = menu.hidden = true;
  document.body.append(host);
  const rail = new RailwayClient(host, (args) => network.railwayAction(args.commandJson));
  let scope = '',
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
  let latestRevision = -1;
  const passengerPositions = new Set<string>();
  const control = new Workshop(
    () => current!,
    (cmd, revision) => {
      feedback.textContent = '';
      void network.workshopAction(workshopWire(cmd, revision)).catch((e) => {
        feedback.textContent = e instanceof Error ? e.message : 'Workshop request rejected.';
      });
    },
  );
  let beltPointer: number | null = null;
  function cancel(pointerId = beltPointer) {
    if (beltPointer === null || pointerId !== beltPointer) return;
    beltPointer = null;
    control.cancel();
    if (current) panel?.refresh();
  }
  function clear() {
    cancel();
    if (!scope) return;
    rail.clear();
    control.choose(null);
    control.target = null;
    scope = signature = railJson = workJson = actor = '';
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
  function openArt() {
    if (art || loading) return;
    loading = true;
    void loadWorkshopArt()
      .then((a) => {
        art = a;
      })
      .catch(() => {
        feedback.textContent = 'Workshop art unavailable. Re-enter the plot to retry.';
      });
  }
  menu.addEventListener('toggle', () => {
    if (menu.open) {
      rail.closePanel();
      panel?.refresh();
    } else control.choose(null);
  });
  host.addEventListener('click', () => {
    if (rail.active) menu.open = false;
  });
  host.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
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
    const session = id + '/' + spaceId + '/' + network.sessionGeneration;
    if (scope !== session) {
      clear();
      scope = session;
      actor = id;
    }
    camera = cam;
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
      if (!current || workshop.stateJson !== workJson) {
        workJson = workshop.stateJson;
        const works = JSON.parse(workJson) as Works;
        machines = new Set(works.machines.flatMap((m) => footprint(m).map(key)));
        const claim = {
          owner: works.owner,
          id: String(spaceId),
          type: mine ? ('mine' as const) : ('plot' as const),
        };
        current = {
          works,
          selected,
          site: {
            actor: id,
            automated: workshop.automated,
            loaded: (s) => s === spaceId,
            claim: (p) => (inside(p) ? claim : null),
            reachable: () => false,
            terrain: () => 'blocked',
          },
        };
      }
      current.selected = selected;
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
      openArt();
      if (art && !panel) {
        panel = workshopPanel(control, art);
        menu.append(panel.element);
      }
      const stamp = [
        current.works.revision,
        selected?.kind,
        selected?.count,
        workshop.automated,
        player.x,
        player.y,
      ].join('/');
      if (menu.open && signature !== stamp) panel?.refresh();
      signature = stamp;
    } else if (current) {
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
    if (!menu.open || !workshop || !canBuild || rail.active || rail.riding(id)) cancel();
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
    }
    if (changed || click) panel.refresh();
    return true;
  }
  function draw(ctx: CanvasRenderingContext2D, snapshot: OverworldView, sprites: OverworldArt, now: number) {
    if (!scope || !camera) return;
    if (current && art)
      drawWorkshop(
        ctx,
        camera,
        current.works,
        art,
        sprites.itemIcons,
        now,
        menu.open && !host.hidden ? control.ghost : null,
        menu.open ? control.machine?.id : undefined,
      );
    ctx.save();
    ctx.scale(camera.scale, camera.scale);
    rail.draw(ctx, { x: camera.cameraX, y: camera.cameraY }, now, (context, id, x, y, direction) => {
      const facing = ({ north: 'up', east: 'right', south: 'down', west: 'left' } as const)[direction];
      if (!drawWorldResident(context, playerLook(snapshot, id), x, y, facing, false, 0, 0, 0, 1))
        drawOverworldAvatar(context, sprites, x, y, facing, false, 0, 0, 0, 1, null);
    });
    ctx.restore();
  }
  return {
    sync,
    clear,
    draw,
    pointer,
    cancel,
    get targeting() {
      return !host.hidden && (rail.active || (menu.open && !menu.hidden));
    },
    passengerAt: (local: boolean, x: number, y: number) =>
      local ? !!actor && rail.riding(actor) : passengerPositions.has(x + ',' + y),
    riding: () => !!actor && rail.riding(actor),
    leave: () => {
      if (beltPointer !== null) return;
      if (current) control.hover(null);
      rail.hover(NaN, NaN, { x: 0, y: 0 });
    },
  };
}
