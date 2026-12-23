import { createPortalView, PORTAL_AFTER_TICKS, PORTAL_MIDDLE, PORTAL_SIGN, PORTAL_SIZE, PortalArt, type PortalPicture, type PortalView } from '@orchard/engine/portal-art';
import { createSpellView, SPELL_MOTE_BUDGET, SpellPainter, type SpellDepth, type SpellView } from '@orchard/engine/spell-effects';
import { SpellLights } from '@orchard/engine/spell-lights';
import { portalEffect, type TravelEffect, type TravelLand } from '@orchard/engine/travel-effects';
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
  readonly id: string; readonly kind: FigureShift; readonly coming: boolean; readonly start: number; readonly ticks: number;
  /** Where it goes to (or, coming, where it comes from): each from -1 to 1. */ readonly side: number; readonly down?: number; /** In the light of a hearth. */ readonly warm?: boolean;
  /** This player, who may walk on while the last slivers still come in. */ readonly own?: boolean;
  /** The anchor of the figure, as in the player row; its soles lie `SOLES` above. */ readonly x: number; readonly y: number;
  /** The door that is passed, whose skin answers, and its foot: the figure is drawn from one to the other. */ readonly door?: number; readonly doorX?: number; readonly doorY?: number;
  /** Once gone, the figure stays gone for this long, until the server has moved it. */ readonly stays?: number;
  /** Paints the figure as it stands, soles at the point it is given. False: its clothes are still on their way, ask again. */
  readonly draw: (context: CanvasRenderingContext2D, solesX: number, solesY: number, scale: number) => boolean | void;
}
/** Light and dust in the air for something that has no body: a stone that wakes, a traveller who gathers, a passing. */
export interface TravelAir {
  readonly key: string; readonly effect: TravelEffect;
  /** The ground it stands on, and the soles of the one it is about; world pixels. */ readonly x: number; readonly y: number; readonly soleX: number; readonly soleY: number;
  readonly start: number; /** When it came true, or -1 while it still gathers. */ readonly done: number; readonly own: boolean;
}
export interface TravelSceneInput {
  readonly airs?: readonly TravelAir[];
  readonly tick: number; readonly doors: Iterable<TravelDoor>;
  readonly viewerX: number; readonly viewerY: number; readonly centreX: number; readonly centreY: number;
  readonly calm: boolean; readonly ambient: RgbColor;
  /** The setting of that name: light and doors glow and do not beat, but motes may still fly. */ readonly reducedFlashes?: boolean;
  readonly project: (x: number, y: number) => number; readonly elevationAt?: (x: number, y: number) => number;
  readonly visible?: (x: number, y: number) => boolean;
}
type Mutable<T> = { -readonly [K in keyof T]: T[K] };
interface Door { used: boolean; seen: number; key: number; x: number; y: number; level: number; hidden: boolean; cast: boolean; glows: boolean; readonly shine: Mutable<PointLight>; readonly art: PortalView; readonly air: SpellView; readonly items: readonly Mutable<WorldDepthItem>[] }
interface Air { used: boolean; seen: number; key: string; hidden: boolean; own: boolean; y: number; level: number; readonly view: SpellView; readonly items: readonly Mutable<WorldDepthItem>[] }
interface Shift { readonly what: TravelShift; figure: TravelFigure | undefined; dressed: boolean; asked: number; readonly item: Mutable<WorldDepthItem>; x: number; y: number; lift: number; level: number }
/** A player's anchor lies this far below the soles. */
export const SOLES = 8;
export const MAX_DOORS = 8;
export const MAX_AIRS = 16;
/** A gathering that broke off goes out in this time. */
const BROKEN_TICKS = 14;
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
  private readonly airs: Air[] = [];
  private readonly shifts = new Map<string, Shift>();
  private frame = 0; private tick = 0;
  private context: CanvasRenderingContext2D | null = null;
  private readonly camera = { x: 0, y: 0, scale: 1 };
  private readonly options: { calm: boolean; motes: number; lift?: number } = { calm: false, motes: 0 };
  private receiver: ((x: number, y: number, draw: () => void, face: 'flat' | 'south') => void) | undefined;
  sound: ((name: string, x: number, y: number) => void) | undefined;

  clear(): void { for (const door of this.doors) door.used = false; for (const air of this.airs) air.used = false; this.shifts.clear(); this.lights.begin(); this.lights.gate.clear(); }
  /** Someone goes or comes. The same `id` counts once. */
  shift(what: TravelShift): void {
    // Who comes out at the far side is no longer on the way out of the near one.
    if (this.tick > what.start + what.ticks || this.shifts.has(what.id) && !(what.coming && !this.shifts.get(what.id)!.what.coming)) return;
    const shift: Shift = { what, figure: undefined, dressed: false, asked: 0, x: what.x, y: what.y, lift: 0, level: 0, item: { footY: what.y, tie: `travel:${what.id}`, elevationLayer: 0, depthPhase: 'entity', draw: () => this.drawShift(shift) } };
    this.shifts.set(what.id, shift);
  }
  /** The journey broke off: the figure stands there again. */
  unshift(id: string): void { this.shifts.delete(id); }
  /** Whether that person is drawn by this stage now, so that the usual figure must not be. */
  replaces(id: string): boolean { const shift = this.shifts.get(id); return shift !== undefined && this.tick >= shift.what.start && this.tick < shift.what.start + lasts(shift.what); }
  *shown(): Iterable<PortalView> { for (const door of this.doors) if (door.used && !door.hidden) yield door.art; }

  update(input: TravelSceneInput): void {
    const before = this.tick; this.tick = input.tick; this.frame += 1; this.art.beginFrame(); this.painter.art.beginFrame(); this.options.calm = input.calm; this.options.motes = SPELL_MOTE_BUDGET;
    for (const row of input.doors) this.follow(row, input);
    this.lights.begin();
    if (input.airs !== undefined) for (const row of input.airs) this.followAir(row, input);
    for (const air of this.airs) if (air.used) this.updateAir(air, before, input);
    for (const [id, shift] of this.shifts) {
      const { what } = shift; if (input.tick > what.start + lasts(what) + 2) { this.shifts.delete(id); continue; }
      if (what.own && what.coming) { shift.x = input.viewerX; shift.y = input.viewerY; }
      if (what.doorX !== undefined && what.doorY !== undefined) {
        const p = Math.max(0, Math.min(1, (input.tick - what.start) / what.ticks)), near = Math.min(1, (what.coming ? 1 - p : p) * 1.7), t = near * near * (3 - 2 * near), fromX = what.own && what.coming ? input.viewerX : what.x, fromY = what.own && what.coming ? input.viewerY : what.y;
        shift.x = fromX + (what.doorX - fromX) * t; shift.y = fromY + (what.doorY + SOLES + 1 - fromY) * t;
      }
      shift.lift = input.project(shift.x, shift.y - SOLES); shift.level = input.elevationAt?.(shift.x, shift.y - SOLES) ?? 0;
    }
    for (const door of this.doors) {
      if (!door.used) continue;
      const { art, air } = door; art.tick = air.tick = input.tick; art.calm = input.calm || input.reducedFlashes === true;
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
      this.lights.add(air, { calm: input.calm || input.reducedFlashes === true, centreX: input.centreX, centreY: input.centreY, elevation: door.level, own: false });
      this.hear(door, before, input);
    }
    for (const { what } of this.shifts.values()) if (what.door !== undefined && crossed(before, input.tick, what.start + (what.coming ? 0 : TOUCH))) {
      const door = this.doors.find(one => one.used && one.key === what.door); if (door !== undefined) { door.art.ripples.push(input.tick); if (door.art.ripples.length > 8) door.art.ripples.shift(); }
      this.sound?.('travel_pass', what.x, what.y);
    }
  }
  private followAir(row: TravelAir, input: TravelSceneInput): void {
    let air = this.airs.find(one => one.used && one.key === row.key);
    if (air === undefined) {
      if (row.done >= 0 && input.tick > row.done + row.effect.after) return;
      air = this.airs.find(one => !one.used); if (air === undefined) { if (this.airs.length >= MAX_AIRS) return; this.airs.push(air = this.createAir(this.airs.length)); }
      air.used = true; air.key = row.key; air.view.id = (air.view.id * 7 + this.frame * 13 + this.airs.indexOf(air) + 1) % 65536; air.view.cancelled = air.view.ended = -1;
    }
    const { view } = air; air.seen = this.frame; air.own = row.own; air.y = row.y; air.level = input.elevationAt?.(row.x, row.y) ?? 0; air.hidden = input.visible !== undefined && !input.visible(row.x, row.y);
    view.effect = row.effect; view.start = row.start; view.release = view.impact = row.done;
    const lift = input.project(row.x, row.y), soleLift = input.project(row.soleX, row.soleY);
    for (const name of ['ground', 'aim', 'target'] as const) { view.places[name].x = row.x; view.places[name].y = row.y - lift; }
    for (const name of ['caster', 'origin', 'tip', 'head'] as const) { view.places[name].x = row.soleX; view.places[name].y = row.soleY - soleLift; }
  }
  private updateAir(air: Air, before: number, input: TravelSceneInput): void {
    const { view } = air; view.tick = input.tick;
    if (view.release < 0 && air.seen !== this.frame && view.cancelled < 0) view.cancelled = input.tick;
    if (view.cancelled >= 0 ? input.tick - view.cancelled > BROKEN_TICKS : view.impact >= 0 && input.tick - view.impact > view.effect.after) { air.used = false; return; }
    if (air.hidden) return;
    this.lights.add(view, { calm: input.calm || input.reducedFlashes === true, centreX: input.centreX, centreY: input.centreY, elevation: air.level, own: air.own });
    if (this.sound === undefined || before <= 0) return; const { sounds } = view.effect as TravelEffect;
    if (sounds?.charge !== undefined && view.release < 0 && crossed(before, input.tick, view.start)) this.sound(sounds.charge, view.places.caster.x, view.places.caster.y);
    if (sounds?.impact !== undefined && view.impact >= 0 && crossed(before, input.tick, view.impact)) this.sound(sounds.impact, view.places.caster.x, view.places.caster.y);
  }
  private createAir(index: number): Air {
    const view = createSpellView(portalEffect('grass', 'grass', 600)), names = ['ground', 'behind', 'front'] as const;
    const air: Air = { used: false, seen: 0, key: '', hidden: false, own: false, y: 0, level: 0, view,
      items: names.map(name => ({ footY: 0, tie: `travel-air:${index}:${name}`, elevationLayer: 0, depthPhase: name === 'ground' ? 'surface' as const : 'entity' as const, draw: () => this.drawLight(view, air.y, name) })) };
    return air;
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
      shine: { worldX: 0, worldY: 0, receiverDirectionWorldY: 0, radiusTiles: 3.4, color: SHINE, strengthPerMille: 0, intensityPerMille: 1500, profile: 'steady', elevationLayer: 0, open: true },
      items: names.map(name => ({ footY: 0, tie: `portal:${index}:${name}`, elevationLayer: 0, depthPhase: name === 'ground' ? 'surface' as const : 'entity' as const, draw: () => { if (name === 'door') this.drawDoor(door); else this.drawAir(door, name); } })) };
    return door;
  }
  enqueue(items: WorldDepthItem[], context: CanvasRenderingContext2D, cameraX: number, cameraY: number, scale: number, groundFootY: number, receiver?: TravelStage['receiver'],
    mapY?: (worldX: number, drawnFootY: number, level: number, lying: boolean) => number): void {
    this.context = context; this.camera.x = cameraX; this.camera.y = cameraY; this.camera.scale = scale; this.receiver = receiver;
    const push = (item: Mutable<WorldDepthItem>, footY: number, level: number, x: number, ground?: number): void => {
      const prepared = item as Partial<Mutable<WorldDepthItem>>; delete prepared.sortKey; delete prepared.sortIdentity; delete prepared.debugTie;
      item.footY = footY; item.elevationLayer = Math.ceil(Math.max(0, level - .001)); item.depthOffset = terrainProjectedSortOffset(level); item.mapY = mapY?.(x, ground ?? footY, level, ground !== undefined); items.push(item);
    };
    for (const door of this.doors) {
      if (!door.used || door.hidden) continue; const { x, y } = door.air.places.ground;
      // Whoever stands on the threshold stands in front of the door.
      push(door.items[0]!, groundFootY, door.level, x, y); push(door.items[1]!, y - 1, door.level, x); push(door.items[2]!, y, door.level, x); push(door.items[3]!, y + SOLES + 1.5, door.level, x);
    }
    for (const air of this.airs) {
      if (!air.used || air.hidden) continue; const { ground, caster } = air.view.places;
      push(air.items[0]!, groundFootY, air.level, ground.x, ground.y); push(air.items[1]!, Math.min(ground.y, caster.y) - 1, air.level, ground.x); push(air.items[2]!, Math.max(ground.y, caster.y + SOLES) + 1.5, air.level, ground.x);
    }
    for (const shift of this.shifts.values()) if (this.replaces(shift.what.id)) push(shift.item, shift.y - shift.lift + (shift.what.kind === 'door' ? .5 : 0), shift.level, shift.x);
  }
  private blit(canvas: HTMLCanvasElement, x: number, y: number, anchorX: number, anchorY: number, width: number, height: number): void {
    const { scale } = this.camera, context = this.context!; context.drawImage(canvas, 0, 0, width, height, Math.round(x * scale) - Math.round(this.camera.x * scale) - anchorX * scale, Math.round(y * scale) - Math.round(this.camera.y * scale) - anchorY * scale, width * scale, height * scale);
  }
  private drawAir(door: Door, depth: SpellDepth): void {
    const context = this.context, { air } = door;
    if (context !== null && depth === 'ground' && air.cancelled < 0 && PortalArt.shows(door.art)) {
      const sign = this.art.sign(door.art, worldDetailScale(context) > 1 ? 2 : 1);
      if (sign !== null) { context.save(); context.imageSmoothingEnabled = false; this.blit(sign, air.places.ground.x, air.places.ground.y, PORTAL_SIGN.x, PORTAL_SIGN.y, PORTAL_SIGN.width, PORTAL_SIGN.height); context.restore(); }
    }
    this.drawLight(air, door.y, depth);
  }
  private drawLight(view: SpellView, y: number, depth: SpellDepth): void {
    const context = this.context; if (context === null) return; const { painter, options, camera } = this;
    context.save(); context.imageSmoothingEnabled = false;
    if (painter.has(view, depth, true, options)) {
      options.lift = y - view.places.ground.y; const paint = (): void => painter.paint(context, view, depth, true, camera, options);
      if (this.receiver) this.receiver(view.places.ground.x, y, paint, depth === 'ground' ? 'flat' : 'south'); else paint();
    }
    painter.paint(context, view, depth, false, camera, options); context.restore();
  }
  private drawDoor(door: Door): void {
    const context = this.context; if (context === null || !PortalArt.shows(door.art)) return;
    const canvas = this.art.door(door.art, worldDetailScale(context) > 1 ? 2 : 1); if (canvas === null) return; const { ground } = door.air.places;
    context.save(); context.imageSmoothingEnabled = false; this.blit(canvas, ground.x, ground.y, PORTAL_SIZE.footX, PORTAL_SIZE.footY, PORTAL_SIZE.width, PORTAL_SIZE.height); context.restore();
  }
  private drawShift(shift: Shift): void {
    const context = this.context; if (context === null) return; const { what } = shift, density = worldDetailScale(context) > 1 ? 2 : 1;
    // Somebody never seen before may still be without hair and clothes: until those are here, the figure stays light.
    shift.figure ??= new TravelFigure(density);
    if (!shift.dressed && this.frame >= shift.asked) { shift.asked = this.frame + 3; shift.figure.capture((target, scale) => { shift.dressed = what.draw(target, TRAVEL_FIGURE.footX, TRAVEL_FIGURE.footY, scale) !== false; }); }
    const p = Math.max(0, Math.min(1, (this.tick - what.start) / what.ticks)), gone = what.coming ? 1 - p : p, canvas = shift.figure.paint(what.kind, shift.dressed ? gone : Math.max(.72, gone), what.side, what.down, what.warm); if (canvas === null) return;
    const paint = (): void => this.blit(canvas, shift.x, shift.y - SOLES - shift.lift, TRAVEL_FIGURE.footX, TRAVEL_FIGURE.footY, TRAVEL_FIGURE.width, TRAVEL_FIGURE.height);
    context.save(); context.imageSmoothingEnabled = false; if (this.receiver) this.receiver(shift.x, shift.y, paint, 'south'); else paint(); context.restore();
  }
  pushLights(lights: PointLight[]): void {
    this.lights.pushTo(lights);
    // The door is lit by itself, also where its lamp hangs inside a cliff behind it.
    for (const { used, hidden, art, air, level, shine } of this.doors) {
      if (!used || hidden) continue; const { ground } = air.places, open = Math.min(1, (this.tick - art.opened) / 6, (art.closes + 6 - this.tick) / 8); if (open <= 0) continue;
      shine.worldX = Math.round(ground.x); shine.worldY = Math.round(ground.y) - PORTAL_MIDDLE; shine.receiverDirectionWorldY = Math.round(ground.y) + 12; shine.strengthPerMille = Math.round(open * 20) * 50; shine.elevationLayer = level; lights.push(shine);
    }
  }
  compose(context: CanvasRenderingContext2D, cameraX: number, cameraY: number, scale: number, ambient: RgbColor, smooth: boolean): void {
    this.camera.x = cameraX; this.camera.y = cameraY; this.camera.scale = scale; this.lights.compose(context, this.camera, ambient, smooth);
  }
}
const lasts = (what: TravelShift): number => what.ticks + (what.stays ?? 0);
const SHINE: RgbColor = { r: 226, g: 255, b: 250 };
/** The hum lasts five seconds and begins again. */
const HUM = 96;
const BEATS = [100, 76, 56, 40, 28, 20];
const crossed = (before: number, now: number, at: number): boolean => before < at && now >= at && now - at < 6;
