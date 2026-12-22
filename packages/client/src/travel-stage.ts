import { createPortalView, PORTAL_AFTER_TICKS, PORTAL_SIGN, PORTAL_SIZE, PortalArt, type PortalPicture, type PortalView } from '@orchard/engine/portal-art';
import { createSpellView, SPELL_MOTE_BUDGET, SpellPainter, type SpellDepth, type SpellView } from '@orchard/engine/spell-effects';
import { SpellLights } from '@orchard/engine/spell-lights';
import { portalEffect, type TravelLand } from '@orchard/engine/travel-effects';
import { TRAVEL_FIGURE, TravelFigure, type FigureShift } from '@orchard/engine/travel-figure';
import { terrainProjectedSortOffset } from '@orchard/engine/terrain-sampling';
import type { PointLight, RgbColor } from '@orchard/engine/lighting';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { worldDetailScale } from '@orchard/engine/world-detail';

/** A door of light as one side of it sees it. World pixels; `y` is the row of its foot. */
export interface TravelDoor {
  readonly id: number; readonly x: number; readonly y: number;
  /** The cast began, the door tears open, and it shuts; authority ticks. `cast`: the server has not opened it yet, `opened` is only when it should. */
  readonly begun: number; readonly opened: number; readonly closes: number; readonly cast: boolean;
  readonly here: TravelLand; readonly there: TravelLand; readonly picture: PortalPicture | undefined;
}
/** Somebody comes apart here, or together. */
export interface TravelShift {
  readonly id: string; readonly kind: FigureShift; readonly coming: boolean; readonly start: number; readonly ticks: number; readonly side: number;
  /** The anchor of the figure, as in the player row; its soles lie `SOLES` above. */ readonly x: number; readonly y: number;
  /** The door that is passed, whose skin answers. */ readonly door?: number;
  /** Paints the figure as it stands, soles at the point it is given. */
  readonly draw: (context: CanvasRenderingContext2D, solesX: number, solesY: number, scale: number) => void;
}
export interface TravelSceneInput {
  readonly tick: number; readonly doors: Iterable<TravelDoor>;
  readonly viewerX: number; readonly viewerY: number; readonly centreX: number; readonly centreY: number;
  readonly calm: boolean; readonly ambient: RgbColor;
  readonly project: (x: number, y: number) => number; readonly elevationAt?: (x: number, y: number) => number;
  readonly visible?: (x: number, y: number) => boolean;
}
type Mutable<T> = { -readonly [K in keyof T]: T[K] };
interface Door { used: boolean; seen: number; key: number; x: number; y: number; level: number; hidden: boolean; cast: boolean; glows: boolean; readonly art: PortalView; readonly air: SpellView; readonly items: readonly Mutable<WorldDepthItem>[] }
interface Shift { readonly what: TravelShift; figure: TravelFigure | undefined; readonly item: Mutable<WorldDepthItem>; footY: number; level: number }
/** A player's anchor lies this far below the soles. */
export const SOLES = 8;
export const MAX_DOORS = 8;
/** Ticks after the start of a passing at which the skin of the door answers. */
const TOUCH = 7;

/**
 * Doors of light and the people who go through them. The rows of the server say where a door stands and how long; this
 * file keeps what they cannot say: who has just passed, and the traces after it has shut.
 */
export class TravelStage {
  readonly art = new PortalArt(MAX_DOORS);
  readonly painter = new SpellPainter();
  readonly lights = new SpellLights();
  private readonly doors: Door[] = [];
  private readonly shifts = new Map<string, Shift>();
  private frame = 0; private tick = 0;
  private context: CanvasRenderingContext2D | null = null;
  private readonly camera = { x: 0, y: 0, scale: 1 };
  private readonly options: { calm: boolean; motes: number; lift?: number } = { calm: false, motes: 0 };
  private receiver: ((x: number, y: number, draw: () => void, face: 'flat' | 'south') => void) | undefined;
  sound: ((name: string, x: number, y: number) => void) | undefined;

  clear(): void { for (const door of this.doors) door.used = false; this.shifts.clear(); this.lights.begin(); this.lights.gate.clear(); }
  /** Someone goes or comes. The same `id` counts once. */
  shift(what: TravelShift): void {
    if (this.shifts.has(what.id) || this.tick > what.start + what.ticks) return;
    const shift: Shift = { what, figure: undefined, footY: what.y, level: 0, item: { footY: what.y, tie: `travel:${what.id}`, elevationLayer: 0, depthPhase: 'entity', draw: () => this.drawShift(shift) } };
    this.shifts.set(what.id, shift);
  }
  /** Whether that person is drawn by this stage now, so that the usual figure must not be. */
  replaces(id: string): boolean { const shift = this.shifts.get(id); return shift !== undefined && this.tick >= shift.what.start && this.tick < shift.what.start + shift.what.ticks; }
  *shown(): Iterable<PortalView> { for (const door of this.doors) if (door.used && !door.hidden) yield door.art; }

  update(input: TravelSceneInput): void {
    const before = this.tick; this.tick = input.tick; this.frame += 1; this.art.beginFrame(); this.painter.art.beginFrame(); this.options.calm = input.calm; this.options.motes = SPELL_MOTE_BUDGET;
    for (const row of input.doors) this.follow(row, input);
    this.lights.begin();
    for (const [id, { what }] of this.shifts) if (input.tick > what.start + what.ticks + 2) this.shifts.delete(id);
    for (const door of this.doors) {
      if (!door.used) continue;
      const { art, air } = door; art.tick = air.tick = input.tick; art.calm = input.calm;
      if (door.seen !== this.frame) {
        // The cast was broken off, or the door has run its time: what is left goes out by itself.
        if (door.cast) { if (air.cancelled < 0) air.cancelled = input.tick; if (input.tick - air.cancelled > 14) door.used = false; }
        else if (input.tick > art.closes + PORTAL_AFTER_TICKS || input.tick < art.closes - 4) door.used = false;
        if (!door.used) continue;
      }
      if (door.hidden) continue;
      const least = door.glows ? .92 : .6, far = (value: number): number => least + (1 - least) * value / 255, ramp = art.far; ramp[0] = far(input.ambient.r); ramp[1] = far(input.ambient.g); ramp[2] = far(input.ambient.b);
      const reach = (value: number): number => Math.max(-1, Math.min(1, value / 60)); art.lookX = reach(input.viewerX - door.x); art.lookY = reach(input.viewerY - SOLES - door.y - 14);
      if (art.ripples.length > 0 && input.tick - art.ripples[0]! > 30) art.ripples.shift();
      this.lights.add(air, { calm: input.calm, centreX: input.centreX, centreY: input.centreY, elevation: door.level, own: false });
      this.hear(door, before, input);
    }
    for (const { what } of this.shifts.values()) if (what.door !== undefined && crossed(before, input.tick, what.start + (what.coming ? 0 : TOUCH))) {
      const door = this.doors.find(one => one.used && one.key === what.door); if (door !== undefined) { door.art.ripples.push(input.tick); if (door.art.ripples.length > 8) door.art.ripples.shift(); }
      this.sound?.('travel_pass', what.x, what.y);
    }
  }
  private hear(door: Door, before: number, { tick }: TravelSceneInput): void {
    if (this.sound === undefined || before <= 0) return; const { art, air } = door, say = (name: string): void => this.sound!(name, door.x, door.y);
    if (crossed(before, tick, art.begun) && door.cast) say('travel_portal_charge');
    if (door.cast || air.release < 0) return;
    if (crossed(before, tick, art.opened)) say('travel_portal_open');
    // A hum that is begun again before it has ended; the beats of the warning; the shutting.
    const life = tick - art.opened, left = art.closes - tick; if (life > 24 && left > 110 && Math.floor((life - 24) / HUM) !== Math.floor((before - art.opened - 24) / HUM)) say('travel_portal_hum');
    for (const beat of BEATS) if (crossed(before, tick, art.closes - beat)) say('travel_portal_beat');
    if (crossed(before, tick, art.closes - 13)) say('travel_portal_close');
  }
  private follow(row: TravelDoor, input: TravelSceneInput): void {
    let door = this.doors.find(one => one.used && one.key === row.id);
    if (door === undefined) {
      if (!row.cast && input.tick >= row.closes) return;
      door = this.doors.find(one => !one.used); if (door === undefined) { if (this.doors.length >= MAX_DOORS) return; this.doors.push(door = this.create(this.doors.length)); }
      door.used = true; door.key = row.id; door.art.ripples.length = 0; door.air.cancelled = door.air.ended = -1; (door.art as { id: number }).id = row.id % 65536; door.air.id = row.id % 65536;
    }
    const { art, air } = door, life = Math.max(1, row.closes - row.opened);
    door.seen = this.frame; door.x = row.x; door.y = row.y; door.level = input.elevationAt?.(row.x, row.y) ?? 0; door.hidden = input.visible !== undefined && !input.visible(row.x, row.y); door.cast = row.cast; door.glows = row.there === 'ash';
    art.begun = air.start = row.begun; art.opened = row.cast ? Math.max(row.opened, input.tick + 1) : row.opened; art.closes = art.opened + life; art.picture = row.picture;
    air.effect = portalEffect(row.here, row.there, life); air.release = air.impact = row.cast ? -1 : row.opened;
    const ground = air.places.ground; ground.x = row.x; ground.y = row.y - input.project(row.x, row.y); for (const name of ['aim', 'caster', 'origin', 'tip', 'head', 'target'] as const) { air.places[name].x = ground.x; air.places[name].y = ground.y; }
  }
  private create(index: number): Door {
    const art = createPortalView(index), air = createSpellView(portalEffect('grass', 'grass', 600)), names = ['ground', 'behind', 'door', 'front'] as const;
    const door: Door = { used: false, seen: 0, key: -1, x: 0, y: 0, level: 0, hidden: false, cast: false, glows: false, art, air,
      items: names.map(name => ({ footY: 0, tie: `portal:${index}:${name}`, elevationLayer: 0, depthPhase: name === 'ground' ? 'surface' as const : 'entity' as const, draw: () => { if (name === 'door') this.drawDoor(door); else this.drawAir(door, name); } })) };
    return door;
  }
  enqueue(items: WorldDepthItem[], context: CanvasRenderingContext2D, cameraX: number, cameraY: number, scale: number, groundFootY: number, receiver?: TravelStage['receiver']): void {
    this.context = context; this.camera.x = cameraX; this.camera.y = cameraY; this.camera.scale = scale; this.receiver = receiver;
    const push = (item: Mutable<WorldDepthItem>, footY: number, level: number): void => {
      const prepared = item as Partial<Mutable<WorldDepthItem>>; delete prepared.sortKey; delete prepared.sortIdentity; delete prepared.debugTie;
      item.footY = footY; item.elevationLayer = Math.ceil(Math.max(0, level - .001)); item.depthOffset = terrainProjectedSortOffset(level); items.push(item);
    };
    for (const door of this.doors) {
      if (!door.used || door.hidden) continue; const y = door.air.places.ground.y;
      // Whoever stands on the threshold stands in front of the door.
      push(door.items[0]!, groundFootY, door.level); push(door.items[1]!, y - 1, door.level); push(door.items[2]!, y, door.level); push(door.items[3]!, y + SOLES + 1.5, door.level);
    }
    for (const shift of this.shifts.values()) if (this.replaces(shift.what.id)) push(shift.item, shift.what.y + (shift.what.kind === 'door' ? .5 : 0), shift.level);
  }
  private blit(canvas: HTMLCanvasElement, x: number, y: number, anchorX: number, anchorY: number, width: number, height: number): void {
    const { scale } = this.camera, context = this.context!; context.drawImage(canvas, 0, 0, width, height, Math.round(x * scale) - Math.round(this.camera.x * scale) - anchorX * scale, Math.round(y * scale) - Math.round(this.camera.y * scale) - anchorY * scale, width * scale, height * scale);
  }
  private drawAir(door: Door, depth: SpellDepth): void {
    const context = this.context; if (context === null) return; const { air } = door, { painter, options, camera } = this;
    context.save(); context.imageSmoothingEnabled = false;
    if (depth === 'ground' && air.cancelled < 0 && PortalArt.shows(door.art)) { const sign = this.art.sign(door.art, worldDetailScale(context) > 1 ? 2 : 1); if (sign !== null) this.blit(sign, air.places.ground.x, air.places.ground.y, PORTAL_SIGN.x, PORTAL_SIGN.y, PORTAL_SIGN.width, PORTAL_SIGN.height); }
    if (painter.has(air, depth, true, options)) {
      options.lift = door.y - air.places.ground.y; const paint = (): void => painter.paint(context, air, depth, true, camera, options);
      if (this.receiver) this.receiver(door.x, door.y, paint, depth === 'ground' ? 'flat' : 'south'); else paint();
    }
    painter.paint(context, air, depth, false, camera, options); context.restore();
  }
  private drawDoor(door: Door): void {
    const context = this.context; if (context === null || !PortalArt.shows(door.art)) return;
    const canvas = this.art.door(door.art, worldDetailScale(context) > 1 ? 2 : 1); if (canvas === null) return; const { ground } = door.air.places;
    context.save(); context.imageSmoothingEnabled = false; this.blit(canvas, ground.x, ground.y, PORTAL_SIZE.footX, PORTAL_SIZE.footY, PORTAL_SIZE.width, PORTAL_SIZE.height); context.restore();
  }
  private drawShift(shift: Shift): void {
    const context = this.context; if (context === null) return; const { what } = shift, density = worldDetailScale(context) > 1 ? 2 : 1;
    if (shift.figure === undefined) { shift.figure = new TravelFigure(density); shift.figure.capture((target, scale) => what.draw(target, TRAVEL_FIGURE.footX, TRAVEL_FIGURE.footY, scale)); }
    const p = Math.max(0, Math.min(1, (this.tick - what.start) / what.ticks)), canvas = shift.figure.paint(what.kind, what.coming ? 1 - p : p, what.side); if (canvas === null) return;
    context.save(); context.imageSmoothingEnabled = false; this.blit(canvas, what.x, what.y - SOLES, TRAVEL_FIGURE.footX, TRAVEL_FIGURE.footY, TRAVEL_FIGURE.width, TRAVEL_FIGURE.height); context.restore();
  }
  pushLights(lights: PointLight[]): void { this.lights.pushTo(lights); }
  compose(context: CanvasRenderingContext2D, cameraX: number, cameraY: number, scale: number, ambient: RgbColor, smooth: boolean): void {
    this.camera.x = cameraX; this.camera.y = cameraY; this.camera.scale = scale; this.lights.compose(context, this.camera, ambient, smooth);
  }
}
/** The hum lasts five seconds and begins again. */
const HUM = 96;
const BEATS = [100, 76, 56, 40, 28, 20];
const crossed = (before: number, now: number, at: number): boolean => before < at && now >= at && now - at < 6;
