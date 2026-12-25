import { drawAuthoredOverworldObject } from '@orchard/engine/overworld-art';
import { artSlot } from '@orchard/engine/lazy-art';
import { deterministicFlameFlicker } from '@orchard/engine/light-sources';
import type { PointLight, RgbColor } from '@orchard/engine/lighting';
import { LAID_FIRST } from '@orchard/engine/painter-depth';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import {
  DELVE_DART_SPEED, DELVE_TRAP_BEATS, ROGUE_ROOM_SIZE_TILES as SIZE, delveBeam, delveDartAt, delveFixtureTile, delveFixtureUsable, delveTrapState, delveWallNorth, isDelveTrap,
  type DelveDecor, type DelveFixture, type DelveFixtureKind, type DelveRoomNow, type DelveTheme,
} from '@orchard/sim';

type Hue = 'amber' | 'blue' | 'green' | 'violet';
const HUES: Readonly<Record<DelveTheme, Hue>> = { cave: 'amber', volcanic: 'amber', dungeon: 'violet', roots: 'green', ice: 'blue', drowned: 'green', caps: 'blue', sands: 'amber' };
const LIGHTS: Readonly<Record<Hue, RgbColor>> = { amber: { r: 255, g: 172, b: 92 }, blue: { r: 132, g: 198, b: 255 }, green: { r: 128, g: 240, b: 168 }, violet: { r: 184, g: 138, b: 255 } };
/** What floats in the air: its colour, and whether it rises. */
const AIR: Readonly<Record<DelveTheme, { readonly colour: string; readonly rises: boolean }>> = {
  cave: { colour: '#f4dcae', rises: false }, volcanic: { colour: '#ff9a48', rises: true }, dungeon: { colour: '#c9b8f4', rises: false },
  roots: { colour: '#c8f59a', rises: true }, ice: { colour: '#eefaff', rises: false }, drowned: { colour: '#a8f0dc', rises: true }, caps: { colour: '#bfeaf6', rises: false }, sands: { colour: '#f6e2b0', rises: false },
};
/** Sign over a door, by what waits behind it. */
const SIGNS: Readonly<Record<string, string>> = {
  combat: 'fight', elite: 'elite', trap: 'trap', puzzle: 'riddle', vein: 'ore', recovery: 'rest', shop: 'trader', treasure: 'treasure', vault: 'vault', boss: 'guardian', stair: 'deeper', home: 'home',
};
const PROMPTS: Partial<Readonly<Record<DelveFixtureKind, string>>> = {
  lever: 'Pull the lever', valve: 'Turn the wheel', mirror: 'Turn the mirror', block: 'Push the stone', reset: 'Ring the bell', gate: 'Force the gate (costs Health)', chest: 'Open the chest', vein: 'Dig the ore',
};
export const delveFixturePrompt = (kind: DelveFixtureKind): string => `[E] ${PROMPTS[kind] ?? 'Use'}`;

export interface DelveRoomScene {
  readonly context: CanvasRenderingContext2D; readonly cameraX: number; readonly cameraY: number; readonly scale: number;
  /** Ticks of the authority, with their part: traps are where the server has them. */
  readonly tick: number;
  readonly room: DelveRoomNow; readonly roomKey: string;
  readonly doors: Iterable<{ readonly slot: number; readonly tileX: number; readonly tileY: number; readonly destinationKind: string }>;
  /** Where everybody stands, in pixels of the world. */
  readonly people: readonly { readonly x: number; readonly y: number }[];
  /** Less movement was asked for: nothing floats and nothing flutters. */
  readonly calm: boolean;
}
const share = (x: number, y: number, salt: number): number => (Math.imul(x * 73_856_093 ^ y * 19_349_663 ^ salt * 83_492_791, 0x9e3779b1) >>> 0) / 2 ** 32;
const clamp = (value: number): number => Math.max(0, Math.min(1, value));
const STARTLE = 4 * 16, FLIGHT = 64, OPENING = 14;

/** Everything that stands, moves and shines in a room of the Delve (wiki: Systems/Delves). */
export class DelveRoomStage {
  private key = '';
  private marks: readonly number[] = [];
  private readonly changed = new Map<number, number>();
  private readonly startled = new Map<DelveDecor, { readonly at: number; readonly away: 1 | -1 }>();
  private doorsAt: number | null = null;

  /** Notices what changed since the last picture, so it can move from the one to the other. */
  observe(scene: Pick<DelveRoomScene, 'room' | 'roomKey' | 'tick' | 'people'>, doorsOpen: boolean): void {
    const { room, tick } = scene;
    if (scene.roomKey !== this.key) { this.key = scene.roomKey; this.changed.clear(); this.startled.clear(); this.doorsAt = null; }
    else room.marks.forEach((mark, id) => { if (this.marks[id] !== mark) this.changed.set(id, tick); });
    this.marks = room.marks;
    if (!doorsOpen) this.doorsAt = null; else this.doorsAt ??= tick;
    for (const decor of room.layout.decor) {
      if (decor.kind !== 'bats' || this.startled.has(decor)) continue;
      const x = decor.tileX * 16 + 8, y = decor.tileY * 16 + 8;
      const by = scene.people.find(person => (person.x - x) ** 2 + (person.y - y) ** 2 < STARTLE ** 2);
      if (by !== undefined) this.startled.set(decor, { at: tick, away: by.x > x ? -1 : 1 });
    }
  }
  private since(id: number, tick: number): number { return tick - (this.changed.get(id) ?? -1e6); }

  items(scene: DelveRoomScene): WorldDepthItem[] {
    const { context, cameraX, cameraY, scale, tick, room, calm } = scene, { layout, marks } = room, { theme } = layout, hue = HUES[theme], items: WorldDepthItem[] = [];
    const at = (asset: string, group: string, frame: number, x: number, y: number) => (): void => {
      const slot = artSlot(asset);
      drawAuthoredOverworldObject(context, slot.value, group, frame, x, y, cameraX, cameraY, scale);
    };
    const stand = (tie: string, x: number, footY: number, draw: () => void): void => { items.push({ footY, mapY: footY, elevationLayer: 0, depthPhase: 'entity', tie: `delve:${tie}`, draw }); };
    const lie = (tie: string, footY: number, draw: () => void): void => { items.push({ footY, mapY: LAID_FIRST, elevationLayer: 0, depthPhase: 'surface', tie: `delve:${tie}`, draw }); };
    const loop = (frames: number, ticks: number, salt = 0): number => Math.floor(tick / ticks + salt) % frames;
    const rect = (x: number, y: number, w: number, h: number, colour: string, alpha: number): void => {
      context.globalAlpha = alpha; context.fillStyle = colour;
      context.fillRect(Math.round((x - cameraX) * scale), Math.round((y - cameraY) * scale), Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))); context.globalAlpha = 1;
    };

    for (const fixture of layout.fixtures) {
      const tile = delveFixtureTile(fixture, marks), x = tile.tileX * 16 + 8, y = tile.tileY * 16 + 15, id = fixture.id, mark = marks[id]!, since = this.since(id, tick), tie = `${fixture.kind}:${id}`;
      if (isDelveTrap(fixture)) { this.trap(scene, fixture, x, y, { at, stand, lie, rect }); continue; }
      switch (fixture.kind) {
        case 'gate': {
          // Three tiles hold one gate, drawn at the middle one.
          const row = layout.fixtures.filter(other => other.kind === 'gate');
          if (row[1] !== fixture) break;
          stand(tie, x, y - 1, at('prop_delve_gate', 'base', mark === 0 ? 0 : Math.min(6, Math.floor(since / OPENING * 6)), x, y)); break;
        }
        case 'lever': stand(tie, x, y, at('prop_delve_lever', 'base', since < 3 ? 1 : mark === 1 ? 2 : 0, x, y)); break;
        case 'valve': stand(tie, x, y, at('prop_delve_valve', 'base', since < 16 ? Math.floor(since / 2) % 4 : 0, x, y)); break;
        case 'mirror': stand(tie, x, y, at('prop_delve_mirror', 'base', mark, x, y)); break;
        case 'plate': { const down = layout.fixtures.some(other => other.kind === 'block' && marks[other.id] === fixture.tileY * SIZE + fixture.tileX); lie(tie, y, at('prop_delve_plate', hue, down ? 1 : 0, x, y)); break; }
        case 'block': stand(tie, x, y, at('prop_delve_block', hue, 0, x, y)); break;
        case 'reset': stand(tie, x, y, at('prop_delve_bell', 'base', this.rung(scene) < 24 ? [0, 1, 0, 2][Math.floor(this.rung(scene) / 3) % 4]! : 0, x, y)); break;
        case 'lamp': {
          if (layout.puzzle === 'mirrors') stand(tie, x, y, at('prop_delve_source', 'base', loop(4, 4), x, y));
          else stand(tie, x, y, at('prop_delve_lamp', hue, mark === 0 ? 0 : 1 + loop(4, 3, id), x, y));
          break;
        }
        case 'eye': stand(tie, x, y, at('prop_delve_eye', hue, delveBeam(layout, marks)?.eye === true ? 1 + loop(4, 4) : 0, x, y)); break;
        case 'chest': stand(tie, x, y, at('prop_delve_chest', hue, mark === 0 ? 0 : since < 8 ? 1 + Math.floor(since / 4) : 3 + loop(4, 4), x, y)); break;
        case 'vein': { const shake = since < 6 ? (Math.floor(since) % 2 === 0 ? 1 : -1) : 0; stand(tie, x, y, at('prop_delve_vein', theme, Math.min(3, mark), x + shake, y)); break; }
        case 'fire': stand(tie, x, y, at('prop_delve_fire', 'base', loop(4, 3), x, y)); break;
        case 'spring': stand(tie, x, y, at('prop_delve_spring', 'base', loop(6, 3), x, y)); break;
        // Two seals in one another, cut into the floor of a hall. They glow when the guardian gets up.
        case 'seal': { const inner = layout.fixtures.find(other => other.kind === 'seal') === fixture; items.push({ footY: y - 1e4, mapY: LAID_FIRST, elevationLayer: 0, depthPhase: 'surface', tie: `delve:${tie}`, draw: at(`prop_delve_seal_${inner ? 'inner' : 'outer'}`, theme, mark === 0 ? 0 : 1 + loop(6, 4), x, y - 7) }); break; }
        case 'monument': if (fixture.beat === 0) stand(tie, x + 8, y, at(`prop_delve_monument_${theme}`, 'base', loop(6, 4, id), x + 8, y)); break;
        case 'stall': stand(tie, x, y, at('prop_delve_stall', 'base', loop(4, 6), x, y)); break;
      }
    }

    for (const [index, decor] of layout.decor.entries()) {
      const x = decor.tileX * 16 + 8, y = decor.tileY * 16 + 14, tie = `${decor.kind}:${index}`;
      switch (decor.kind) {
        // It hangs on the face of the rock above the floor.
        case 'torch': stand(tie, x, (decor.tileY + 1) * 16, at('prop_delve_torch', hue, loop(4, 2.5, decor.variant), x, y - 1)); break;
        case 'hanging': stand(tie, x, (decor.tileY + 1) * 16, at('prop_delve_hanging', theme, decor.variant % 3, x, y - 1)); break;
        case 'glow': stand(tie, x, y, at('prop_delve_glow', theme, decor.variant % 3, x, y)); break;
        case 'cluster': stand(tie, x, y, at('prop_delve_cluster', theme, decor.variant % 3, x, y)); break;
        case 'rubble': lie(tie, y, at('prop_delve_rubble', theme, decor.variant % 3, x, y)); break;
        case 'bones': lie(tie, y, at('prop_delve_bones', 'base', decor.variant % 3, x, y)); break;
        case 'drip': {
          if (calm) break;
          const beat = 74 + decor.variant * 17, moment = (tick + index * 31) % beat;
          if (moment < 18) stand(tie, x, y, at('prop_delve_drip', 'base', Math.floor(moment / 2.25), x, y));
          break;
        }
        case 'dust': if (!calm) this.air(scene, index, x, y, stand, rect); break;
        case 'bats': this.bats(scene, decor, index, stand, at); break;
      }
    }
    if (!calm) for (let ty = 0; ty < SIZE; ty += 1) for (let tx = 0; tx < SIZE; tx += 1) {
      // Light runs over what is wet, or frozen, or molten.
      if (layout.liquid[ty * SIZE + tx] === 0 || share(tx, ty, 11) > 0.34) continue;
      const beat = 70 + Math.floor(share(tx, ty, 12) * 70), moment = (tick + share(tx, ty, 13) * beat) % beat;
      if (moment < 24) lie(`glint:${tx}:${ty}`, ty * 16 + 15, at('prop_delve_glint', theme, Math.floor(moment / 4), tx * 16 + 8, ty * 16 + 15));
    }
    this.beam(scene, lie);
    if (this.doorsAt !== null) {
      const shown = clamp((tick - this.doorsAt) / 10);
      for (const door of scene.doors) {
        // Its foot is the upper edge of the tile, so whoever walks in stands before it.
        const x = door.tileX * 16 + 8, y = door.tileY * 16 + 1, group = door.destinationKind === 'stair' ? 'deeper' : door.destinationKind === 'home' ? 'home' : 'way';
        const way = at(`prop_delve_door_${theme}`, group, loop(4, 3, door.slot), x, y), sign = at('prop_delve_sign', SIGNS[door.destinationKind] ?? 'fight', 0, x, y - 33);
        stand(`door:${door.slot}`, x, y, () => { context.globalAlpha = shown; way(); sign(); context.globalAlpha = 1; });
      }
    }
    return items;
  }

  /** Ticks since the stones went back to where they began: the bell swings then. */
  private rung({ room: { layout, marks }, tick }: Pick<DelveRoomScene, 'room' | 'tick'>): number {
    const stones = layout.fixtures.filter(other => other.kind === 'block');
    return stones.every(stone => marks[stone.id] === stone.initial) ? Math.min(...stones.map(stone => this.since(stone.id, tick))) : 1e6;
  }

  private trap(scene: DelveRoomScene, fixture: DelveFixture & { readonly kind: 'spikes' | 'darts' | 'stones' }, x: number, y: number, on: Painter): void {
    const { tick, context } = scene, { marks, layout: { theme } } = scene.room, state = delveTrapState(fixture, tick, marks), { part } = state, tie = `${fixture.kind}:${fixture.id}`;
    if (fixture.kind === 'spikes') {
      if (state.phase === 'strike') {
        const frame = part < 0.12 ? 2 : part < 0.24 ? 3 : part > 0.9 ? 6 : 4 + Math.floor(tick / 5) % 2;
        on.stand(tie, x, y - 3, on.at('prop_delve_spikes', theme, frame, x, y));
      } else {
        // The tips look out and tremble before they rise.
        const tremble = state.phase === 'warn' && part > 0.4 && Math.floor(tick) % 2 === 0 ? 0.5 : 0;
        on.lie(tie, y, on.at('prop_delve_spikes', theme, state.phase === 'warn' ? 1 : 0, x + tremble, y));
      }
    } else if (fixture.kind === 'darts') {
      on.stand(`${tie}:slit`, x, (fixture.tileY + 1) * 16, on.at('prop_delve_dart_slit', 'base', state.phase === 'warn' ? 1 + Math.min(2, Math.floor(part * 3)) : 0, x, y - 1));
      const flown = delveDartAt(fixture, tick);
      if (flown === null) return;
      const ground = (fixture.tileY + 0.5 + flown) * 16 + 5;
      on.lie(`${tie}:shadow`, ground, () => on.rect(x - 1.5, ground, 3, 1.5, '#000000', 0.34));
      on.stand(`${tie}:dart`, x, ground, () => {
        for (let trail = 1; trail <= 4; trail += 1) if (flown - trail * 0.22 > 0.5) on.rect(x - 0.5, ground - 12 - trail * DELVE_DART_SPEED * 5, 1, 3, '#fff2d0', 0.34 - trail * 0.07);
        on.at('prop_delve_dart', 'base', 0, x, ground - 2)();
      });
    } else {
      const falls = state.phase === 'warn' ? clamp((part - 0.5) / 0.5) : 0, { strike, beat, warn } = DELVE_TRAP_BEATS.stones, rest = beat - warn - strike;
      // Where the seal is dark, or has only begun to glow, nothing has fallen yet.
      const fresh = fixture.seal !== undefined && (marks[fixture.seal] === 0 || this.since(fixture.seal, tick) < rest);
      // The broken floor shows where the roof is loose, long before anything falls.
      const shadow = state.phase === 'warn' ? Math.min(3, Math.floor(part * 4)) : 0;
      on.lie(tie, y, () => { context.globalAlpha = state.phase === 'warn' ? 1 : 0.42; on.at('prop_delve_stone_shadow', 'base', shadow, x, y)(); context.globalAlpha = 1; });
      if (state.phase === 'warn' && !scene.calm) for (let grain = 0; grain < 3; grain += 1) {
        const drop = (part * 2.2 + share(fixture.id, grain, 21)) % 1;
        on.stand(`${tie}:grain:${grain}`, x, y, () => on.rect(x - 5 + share(fixture.id, grain, 22) * 10, y - 60 + drop * 58, 1, 1.5, '#d9c4a4', 0.6));
      }
      if (falls > 0) on.stand(`${tie}:falling`, x, y + 1, on.at('prop_delve_stone', theme, fixture.id % 3, x, y - 104 * (1 - falls * falls)));
      const after = state.phase === 'strike' ? part * strike : state.phase === 'rest' && !fresh ? strike + part * rest : 1e6;
      if (after < 16) on.stand(`${tie}:burst`, x, y, () => { context.globalAlpha = clamp((16 - after) / 5); on.at('prop_delve_stone_burst', theme, Math.min(3, Math.floor(after / 2.5)), x, y + 1)(); context.globalAlpha = 1; });
    }
  }

  private air(scene: DelveRoomScene, index: number, x: number, y: number, stand: Painter['stand'], rect: Painter['rect']): void {
    const { colour, rises } = AIR[scene.room.layout.theme];
    for (let mote = 0; mote < 7; mote += 1) {
      const long = 130 + share(index, mote, 31) * 150, life = ((scene.tick + share(index, mote, 32) * long) % long) / long, drift = Math.sin(life * 5 + mote) * 5;
      const px = x - 30 + share(index, mote, 33) * 60 + drift, py = y - 4 + (share(index, mote, 34) - 0.5) * 46 + (rises ? -life : life - 1) * 34;
      stand(`mote:${index}:${mote}`, px, y + 24, () => rect(px, py, 0.5 + Math.round(share(index, mote, 35)) * 0.5, 0.5 + Math.round(share(index, mote, 35)) * 0.5, colour, Math.sin(life * Math.PI) * (rises ? 0.85 : 0.6)));
    }
  }

  /** They sleep under the edge of the rock and start up when somebody comes. */
  private bats(scene: DelveRoomScene, decor: DelveDecor, index: number, stand: Painter['stand'], at: Painter['at']): void {
    const flight = this.startled.get(decor), wall = delveWallNorth(scene.room.layout.elevations, decor.tileX, decor.tileY);
    const roostX = decor.tileX * 16 + 8, roostY = (wall + 1) * 16 - 12;
    for (let bat = 0; bat < 3 + decor.variant % 2; bat += 1) {
      const x = roostX + (bat - 1) * 8, y = roostY + (bat % 2) * 4;
      if (flight === undefined) { stand(`bat:${index}:${bat}`, x, (wall + 1) * 16 + 0.5, at('prop_delve_bat', 'base', 0, x, y)); continue; }
      const age = scene.tick - flight.at - bat * 4;
      if (scene.calm || age > FLIGHT) continue;
      if (age < 0) { stand(`bat:${index}:${bat}`, x, (wall + 1) * 16 + 0.5, at('prop_delve_bat', 'base', 0, x, y)); continue; }
      const p = age / FLIGHT, px = x + flight.away * (age * 2.1 + Math.sin(age / 5 + bat) * 9), py = y + Math.sin(p * Math.PI * 1.1) * 26 - p * p * 96 + Math.sin(age / 3 + bat * 2) * 4;
      const draw = at('prop_delve_bat', 'base', 1 + Math.floor(age / 1.6 + bat) % 4, px, py);
      stand(`bat:${index}:${bat}`, px, py + 160, () => { scene.context.globalAlpha = clamp((1 - p) * 4); draw(); scene.context.globalAlpha = 1; });
    }
  }

  private beam(scene: DelveRoomScene, lie: Painter['lie']): void {
    const { room: { layout, marks }, context, cameraX, cameraY, scale, tick } = scene, beam = delveBeam(layout, marks);
    if (beam === null || beam.path.length < 2) return;
    lie('beam', 0, () => {
      const to = (tile: { readonly tileX: number; readonly tileY: number }): readonly [number, number] => [(tile.tileX * 16 + 8 - cameraX) * scale, (tile.tileY * 16 + 4 - cameraY) * scale];
      context.save(); context.globalCompositeOperation = 'lighter'; context.lineJoin = 'miter'; context.lineCap = 'butt';
      const pulse = 0.9 + Math.sin(tick / 6) * 0.1;
      for (const [wide, colour] of [[7, `rgba(150,110,40,${0.22 * pulse})`], [3.5, `rgba(230,180,90,${0.42 * pulse})`], [1.2, 'rgba(255,240,200,0.9)']] as const) {
        context.strokeStyle = colour; context.lineWidth = wide * scale; context.beginPath();
        beam.path.forEach((tile, step) => { const [px, py] = to(tile); if (step === 0) context.moveTo(px, py); else context.lineTo(px, py); });
        context.stroke();
      }
      context.restore();
    });
  }

  /** What shines in the room. */
  lights({ room, tick, calm, doors }: Pick<DelveRoomScene, 'room' | 'tick' | 'calm' | 'doors'>): PointLight[] {
    const { layout, marks } = room, { theme } = layout, colour = LIGHTS[HUES[theme]], lights: PointLight[] = [];
    const shine = (id: number, tileX: number, tileY: number, lift: number, radiusTiles: number, color: RgbColor, flame: boolean, strength = 1_000): void => {
      const flicker = flame && !calm ? deterministicFlameFlicker(BigInt(id * 7_919 + layout.fixtures.length), tick) : { radiusOffset: 0, strengthPerMille: 1_000 };
      lights.push({ worldX: tileX * 16 + 8, worldY: tileY * 16 + 14 - lift, receiverDirectionWorldY: tileY * 16 + 14, radiusTiles: radiusTiles + flicker.radiusOffset, steady: { radiusTiles, strengthPerMille: strength }, color,
        strengthPerMille: Math.round(flicker.strengthPerMille * strength / 1_000), profile: flame ? 'flame' : 'steady' });
    };
    for (const [index, decor] of layout.decor.entries()) {
      if (decor.kind === 'torch') shine(index + 1, decor.tileX, decor.tileY + 1, 6, 6, colour, true);
      else if (decor.kind === 'glow') shine(index + 101, decor.tileX, decor.tileY, 4, 3.2, colour, false, 900);
    }
    const beam = delveBeam(layout, marks);
    for (const fixture of layout.fixtures) {
      const { tileX, tileY, id, kind } = fixture, mark = marks[id]!;
      if (kind === 'fire') shine(id + 201, tileX, tileY, 6, 6, LIGHTS.amber, true);
      else if (kind === 'stall') shine(id + 201, tileX, tileY, 14, 5, LIGHTS.amber, true);
      else if (kind === 'spring') shine(id + 201, tileX, tileY, 4, 4.5, LIGHTS.blue, false, 800);
      else if (kind === 'lamp' && mark === 1) shine(id + 201, tileX, tileY, 14, 3.5, layout.puzzle === 'mirrors' ? LIGHTS.amber : colour, true);
      else if (kind === 'eye' && beam?.eye === true) shine(id + 201, tileX, tileY, 10, 4, colour, false);
      else if (kind === 'chest' && mark === 1) shine(id + 201, tileX, tileY, 6, 3, LIGHTS.amber, false, 760);
      else if (kind === 'monument' && fixture.beat === 0) shine(id + 201, tileX + 0.5, tileY, 18, 4.5, colour, theme === 'volcanic', 860);
      else if (kind === 'seal' && mark > 0) shine(id + 201, tileX, tileY, 2, 4.5, colour, false, 620);
      else if (kind === 'vein' && mark > 0) shine(id + 201, tileX, tileY, 6, 2, colour, false, 520);
      else if (kind === 'darts' && delveTrapState({ ...fixture, kind }, tick).phase === 'warn') shine(id + 201, tileX, tileY + 1, 8, 1.6, { r: 255, g: 96, b: 48 }, false, 700);
    }
    beam?.path.forEach((tile, step) => { if (step % 4 === 2) shine(900 + step, tile.tileX, tile.tileY, 6, 2, LIGHTS.amber, false, 520); });
    if (this.doorsAt !== null) for (const door of doors) shine(960 + door.slot, door.tileX, door.tileY, 4, 3.4, door.destinationKind === 'home' ? LIGHTS.amber : door.destinationKind === 'stair' ? LIGHTS.violet : colour, false, Math.round(900 * clamp((tick - this.doorsAt) / 10)));
    if (layout.theme === 'volcanic') for (let index = 0; index < layout.liquid.length; index += 1) {
      const x = index % SIZE, y = Math.floor(index / SIZE);
      if (layout.liquid[index] === 2 && x % 2 === 0 && y % 2 === 0) shine(1_000 + index, x, y, 4, 3, { r: 255, g: 108, b: 40 }, true, 760);
    }
    return lights;
  }
}
interface Painter {
  readonly at: (asset: string, group: string, frame: number, x: number, y: number) => () => void;
  readonly stand: (tie: string, x: number, footY: number, draw: () => void) => void;
  readonly lie: (tie: string, footY: number, draw: () => void) => void;
  readonly rect: (x: number, y: number, w: number, h: number, colour: string, alpha: number) => void;
}

/** What somebody on this tile can use now, the nearest first. The server measures the same way. */
export function delveFixturesNear({ layout, marks }: DelveRoomNow, tileX: number, tileY: number): readonly DelveFixture[] {
  return layout.fixtures.map(fixture => ({ fixture, tile: delveFixtureTile(fixture, marks) }))
    .filter(({ fixture, tile }) => {
      const dx = Math.abs(tile.tileX - tileX), dy = Math.abs(tile.tileY - tileY);
      return Math.max(dx, dy) === 1 && (fixture.kind !== 'block' || dx + dy === 1) && delveFixtureUsable(layout, marks, fixture);
    })
    .sort((a, b) => (Math.abs(a.tile.tileX - tileX) + Math.abs(a.tile.tileY - tileY)) - (Math.abs(b.tile.tileX - tileX) + Math.abs(b.tile.tileY - tileY)) || a.fixture.id - b.fixture.id)
    .map(({ fixture }) => fixture);
}
