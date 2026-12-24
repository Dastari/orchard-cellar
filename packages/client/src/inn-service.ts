import './inn-service.css';
import { loadGeneratedAsset, selectAtlasFrame, type LoadedAsset } from '@orchard/ui';
import {
  decodeInnServiceNotice,
  dishLabel,
  dishSprite,
  type InnDish,
  type InnSeatProjection,
  type InnServiceProjection,
} from '../../sim/src/living/inn-service.js';
import palette from '../../assets/palette.json' with { type: 'json' };
import cookedFishSprite from '../../assets/props/item_cf_cooked_fish.sprite.json' with { type: 'json' };
import rawFishSprite from '../../assets/props/item_cf_raw_fish.sprite.json' with { type: 'json' };
import turnipSprite from '../../assets/props/item_cf_crop_turnip.sprite.json' with { type: 'json' };
import lanternSprite from '../../assets/props/item_cf_lantern.sprite.json' with { type: 'json' };
import diningTableSprite from '../../assets/props/prop_cf_furniture_rustic_dining_table.sprite.json' with { type: 'json' };
import heartyStewSprite from '../../assets/ui/icon_food_hearty_stew.sprite.json' with { type: 'json' };
import orchardTeaSprite from '../../assets/ui/icon_cf_effect_orchard_tea.sprite.json' with { type: 'json' };
import coinBronzeSprite from '../../assets/ui/icon_cf_coin_bronze.sprite.json' with { type: 'json' };

export interface NativeSpriteSheet {
  name: string;
  size: readonly number[];
  anchor?: readonly number[];
  sourcePalette?: Readonly<Record<string, string>>;
  frames: Readonly<Record<string, readonly (readonly string[])[]>>;
}

export const INN_SERVICE_NATIVE_SPRITES: Readonly<Record<string, NativeSpriteSheet>> = {
  item_cf_cooked_fish: cookedFishSprite,
  item_cf_raw_fish: rawFishSprite,
  item_cf_crop_turnip: turnipSprite,
  item_cf_lantern: lanternSprite,
  prop_cf_furniture_rustic_dining_table: diningTableSprite,
  icon_food_hearty_stew: heartyStewSprite,
  icon_cf_effect_orchard_tea: orchardTeaSprite,
  icon_cf_coin_bronze: coinBronzeSprite,
};

export type InnServiceArt = Readonly<Record<string, LoadedAsset | undefined>>;

export interface InnServiceCamera {
  spaceId: number;
  cameraX: number;
  cameraY: number;
  scale: number;
}

export interface InnServiceDepthItem {
  footY: number;
  tie: string;
  elevationLayer: number;
  depthPhase: 'entity';
  draw: (ctx: CanvasRenderingContext2D) => void;
}

const masterPalette: Readonly<Record<string, string>> = palette.colors;

export async function loadInnServiceArt(
  load: (name: string) => Promise<LoadedAsset> = loadGeneratedAsset,
): Promise<InnServiceArt> {
  const names = Object.keys(INN_SERVICE_NATIVE_SPRITES);
  const entries = await Promise.all(
    names.map(async (name) => {
      try {
        return [name, await load(name)] as const;
      } catch {
        return [name, undefined] as const;
      }
    }),
  );
  return Object.fromEntries(entries);
}

/** Paint a native .sprite.json frame directly onto any 2D canvas context with exact palette pixels. */
export function drawNativeSpriteSheet(
  ctx: CanvasRenderingContext2D,
  name: string,
  dx: number,
  dy: number,
  scale = 1,
  frameName = 'base',
): boolean {
  const sheet = INN_SERVICE_NATIVE_SPRITES[name];
  const frame = sheet?.frames[frameName]?.[0];
  if (!sheet || !frame) return false;
  const localPalette = sheet.sourcePalette;
  for (let row = 0; row < frame.length; row++) {
    const line = frame[row]!;
    for (let col = 0; col < line.length; col++) {
      const ch = line[col]!;
      if (ch === '.') continue;
      const color = localPalette?.[ch] ?? masterPalette[ch];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(
        Math.round(dx + col * scale),
        Math.round(dy + row * scale),
        Math.ceil(scale),
        Math.ceil(scale),
      );
    }
  }
  return true;
}

function drawSprite(
  ctx: CanvasRenderingContext2D,
  art: InnServiceArt | undefined,
  name: string,
  dx: number,
  dy: number,
  scale: number,
  ms = 0,
) {
  const loaded = art?.[name];
  if (loaded) {
    const fps = loaded.metadata.animationMeta?.base?.fps ?? 8;
    const frame = selectAtlasFrame(loaded.metadata, 'base', Math.floor((ms * fps) / 1000));
    if (frame) {
      ctx.drawImage(
        loaded.image,
        frame.x,
        frame.y,
        frame.width,
        frame.height,
        Math.round(dx),
        Math.round(dy),
        Math.round(frame.width * scale),
        Math.round(frame.height * scale),
      );
      return;
    }
  }
  drawNativeSpriteSheet(ctx, name, dx, dy, scale);
}

function drawWoodenPlate(ctx: CanvasRenderingContext2D, cx: number, cy: number, scale: number, dirty: boolean) {
  const r = Math.max(2, Math.round(4.5 * scale));
  ctx.fillStyle = '#3f2832';
  ctx.fillRect(Math.round(cx - r), Math.round(cy - r * 0.6), r * 2, Math.round(r * 1.2));
  ctx.fillStyle = dirty ? '#bf6f4a' : '#f2e3c2';
  ctx.fillRect(
    Math.round(cx - r + scale),
    Math.round(cy - r * 0.6 + scale),
    Math.max(1, r * 2 - Math.round(2 * scale)),
    Math.max(1, Math.round(r * 1.2 - 2 * scale)),
  );
  if (dirty) {
    // Stacked rim and crumbs for visible cleanup cue
    ctx.fillStyle = '#8a5a2b';
    ctx.fillRect(Math.round(cx - r * 0.5), Math.round(cy - r * 0.2), Math.round(r), Math.max(1, Math.round(scale)));
    ctx.fillStyle = '#5a3a2a';
    ctx.fillRect(Math.round(cx - r * 0.4), Math.round(cy + scale * 0.4), Math.max(1, Math.round(scale)), Math.max(1, Math.round(scale)));
    ctx.fillRect(Math.round(cx + r * 0.2), Math.round(cy - scale * 0.3), Math.max(1, Math.round(scale)), Math.max(1, Math.round(scale)));
  }
}

function drawSteam(ctx: CanvasRenderingContext2D, cx: number, cy: number, scale: number, ms: number) {
  const phase = Math.floor(ms / 280) % 3;
  ctx.fillStyle = 'rgba(255, 246, 224, 0.72)';
  for (let i = 0; i < 2; i++) {
    const px = Math.round(cx + (i === 0 ? -2 : 2) * scale + ((phase + i) % 2 ? scale * 0.5 : 0));
    const py = Math.round(cy - (6 + phase * 1.6 + i * 2) * scale);
    ctx.fillRect(px, py, Math.max(1, Math.round(scale)), Math.max(1, Math.round(2 * scale)));
  }
}

function drawSeatSetting(
  ctx: CanvasRenderingContext2D,
  seat: InnSeatProjection,
  camera: InnServiceCamera,
  art: InnServiceArt | undefined,
  ms: number,
) {
  const { scale } = camera;
  const worldX = seat.tableTileX * 16 + 8 + seat.plateOffsetPx[0];
  const worldY = seat.tableTileY * 16 + 8 + seat.plateOffsetPx[1];
  const sx = Math.round(worldX * scale) - Math.round(camera.cameraX * scale);
  const sy = Math.round(worldY * scale) - Math.round(camera.cameraY * scale);
  const iconScale = scale * 0.65;

  if (seat.phase === 'booked') {
    // Warm supper place card / candle glow indicating a booked seat
    ctx.fillStyle = 'rgba(255, 233, 138, 0.75)';
    ctx.fillRect(Math.round(sx - 2 * scale), Math.round(sy - scale), Math.round(4 * scale), Math.round(2 * scale));
    return;
  }

  if (seat.phase === 'seated') {
    drawWoodenPlate(ctx, sx, sy, scale, false);
    const pulse = (Math.floor(ms / 450) % 2) === 0;
    ctx.fillStyle = pulse ? '#ffe98a' : '#e0a62d';
    ctx.fillRect(Math.round(sx - 1.5 * scale), Math.round(sy - 7 * scale), Math.round(3 * scale), Math.round(3 * scale));
    return;
  }

  if (seat.phase === 'served' || seat.phase === 'eating') {
    drawWoodenPlate(ctx, sx, sy, scale, false);
    if (seat.dish) {
      drawSprite(ctx, art, dishSprite(seat.dish), sx - 8 * iconScale, sy - 9 * iconScale, iconScale, ms);
      drawSteam(ctx, sx, sy, scale, ms);
    }
    if (seat.drink) {
      drawSprite(
        ctx,
        art,
        dishSprite(seat.drink),
        sx - 3 * iconScale,
        sy + 2 * scale,
        iconScale * 0.72,
        ms,
      );
    }
    if (seat.phase === 'eating') {
      const barW = Math.round(12 * scale);
      const barH = Math.max(2, Math.round(2 * scale));
      const bx = Math.round(sx - barW / 2);
      const by = Math.round(sy - 10 * scale);
      ctx.fillStyle = '#2b1d0e';
      ctx.fillRect(bx, by, barW, barH);
      ctx.fillStyle = '#7ec850';
      ctx.fillRect(bx, by, Math.round(barW * Math.max(0.08, Math.min(1, seat.eatProgress))), barH);
    }
    return;
  }

  if (seat.phase === 'paid') {
    drawWoodenPlate(ctx, sx, sy, scale, false);
    drawSprite(ctx, art, 'icon_cf_coin_bronze', sx - 5 * iconScale, sy - 9 * iconScale, iconScale * 0.9, ms);
    return;
  }

  if (seat.phase === 'dirty') {
    drawWoodenPlate(ctx, sx, sy, scale, true);
    ctx.strokeStyle = '#ff8f5e';
    ctx.lineWidth = Math.max(1, Math.round(scale * 0.7));
    ctx.strokeRect(
      Math.round(sx - 6 * scale),
      Math.round(sy - 4 * scale),
      Math.round(12 * scale),
      Math.round(8 * scale),
    );
    return;
  }

  if (seat.phase === 'turned_away') {
    ctx.fillStyle = '#c03a2b';
    ctx.fillRect(Math.round(sx - 2 * scale), Math.round(sy - 2 * scale), Math.round(4 * scale), Math.round(4 * scale));
  }
}

function drawKitchenPass(
  ctx: CanvasRenderingContext2D,
  projection: InnServiceProjection,
  camera: InnServiceCamera,
  art: InnServiceArt | undefined,
  ms: number,
) {
  const { scale } = camera;
  const sx = Math.round((projection.kitchenPass.tileX * 16 + 8) * scale) - Math.round(camera.cameraX * scale);
  const sy = Math.round((projection.kitchenPass.tileY * 16 + 4) * scale) - Math.round(camera.cameraY * scale);
  const iconScale = scale * 0.75;

  drawSprite(ctx, art, 'item_cf_lantern', sx - 12 * scale, sy - 8 * scale, iconScale, ms);
  if (projection.pantry.fishReady > 0) {
    drawSprite(ctx, art, 'item_cf_cooked_fish', sx - 4 * scale, sy - 6 * scale, iconScale, ms);
  } else if (projection.pantry.fishCooking) {
    drawSprite(ctx, art, 'item_cf_raw_fish', sx - 4 * scale, sy - 6 * scale, iconScale, ms);
    drawSteam(ctx, sx + 2 * scale, sy - 2 * scale, scale, ms);
  } else if (projection.pantry.pantryLunch > 0) {
    drawSprite(ctx, art, 'icon_food_hearty_stew', sx - 4 * scale, sy - 6 * scale, iconScale, ms);
  }

  if (projection.delivery.status === 'missed' || projection.delivery.status === 'late') {
    ctx.strokeStyle = projection.delivery.status === 'missed' ? '#e85d3d' : '#f7c94b';
    ctx.lineWidth = Math.max(1, Math.round(scale));
    ctx.strokeRect(
      Math.round(sx - 13 * scale),
      Math.round(sy - 10 * scale),
      Math.round(26 * scale),
      Math.round(16 * scale),
    );
  }
}

/** Draw all visible in-world supper plates, eating progress, coins, dirty dishes, and kitchen pass cues. */
export function drawInnService(
  ctx: CanvasRenderingContext2D,
  camera: InnServiceCamera,
  projection: InnServiceProjection,
  art?: InnServiceArt,
  ms = 0,
) {
  if (camera.spaceId !== projection.spaceId) return;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  drawKitchenPass(ctx, projection, camera, art, ms);
  for (const seat of projection.seats) {
    drawSeatSetting(ctx, seat, camera, art, ms);
  }
  ctx.restore();
}

/** Depth-sorted draw items matching overworld-main's worldDepthItems contract. */
export function innServiceDepthItems(
  projection: InnServiceProjection,
  camera: InnServiceCamera,
  art?: InnServiceArt,
  ms = 0,
): InnServiceDepthItem[] {
  if (camera.spaceId !== projection.spaceId) return [];
  const items: InnServiceDepthItem[] = [
    {
      footY: projection.kitchenPass.tileY * 16 + 15,
      tie: `inn-service-pass:${projection.town}`,
      elevationLayer: 0,
      depthPhase: 'entity',
      draw: (ctx) => {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        drawKitchenPass(ctx, projection, camera, art, ms);
        ctx.restore();
      },
    },
  ];
  const byTable = new Map<string, InnSeatProjection[]>();
  for (const seat of projection.seats) {
    const group = byTable.get(seat.tableId) ?? [];
    group.push(seat);
    byTable.set(seat.tableId, group);
  }
  for (const [tableId, seats] of byTable.entries()) {
    const first = seats[0]!;
    items.push({
      footY: first.tableTileY * 16 + 17,
      tie: `inn-service-table:${tableId}`,
      elevationLayer: 0,
      depthPhase: 'entity',
      draw: (ctx) => {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        for (const seat of seats) drawSeatSetting(ctx, seat, camera, art, ms);
        ctx.restore();
      },
    });
  }
  return items;
}

/**
 * Render a standalone in-world dining hall scene preview (using native table & food sprites)
 * suitable for visual verification, Studio preview, or UI thumbnails.
 */
export function drawInnServiceScenePreview(
  ctx: CanvasRenderingContext2D,
  projection: InnServiceProjection,
  width: number,
  height: number,
  scale = 3,
  ms = 0,
  art?: InnServiceArt,
) {
  ctx.save();
  ctx.imageSmoothingEnabled = false;

  // Warm tavern floor planks
  ctx.fillStyle = '#4a2f17';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#5a3a2a';
  for (let y = 0; y < height; y += 8 * scale) {
    ctx.fillRect(0, y, width, Math.max(1, scale));
  }

  // Fit both dining tables cleanly inside the preview viewport
  const xs = projection.seats.map((s) => s.tableTileX);
  const ys = projection.seats.map((s) => s.tableTileY);
  const minX = Math.min(...xs, projection.kitchenPass.tileX) - 3;
  const maxX = Math.max(...xs, projection.kitchenPass.tileX) + 3;
  const minY = Math.min(...ys) - 3;
  const maxY = Math.max(...ys) + 3;
  const centerWorldX = ((minX + maxX) / 2) * 16 + 8;
  const centerWorldY = ((minY + maxY) / 2) * 16 + 8;
  const camera: InnServiceCamera = {
    spaceId: projection.spaceId,
    cameraX: centerWorldX - width / (2 * scale),
    cameraY: centerWorldY - height / (2 * scale),
    scale,
  };

  // Draw native rustic dining tables under the place settings
  const drawnTables = new Set<string>();
  for (const seat of projection.seats) {
    if (drawnTables.has(seat.tableId)) continue;
    drawnTables.add(seat.tableId);
    const tableSheet = INN_SERVICE_NATIVE_SPRITES.prop_cf_furniture_rustic_dining_table!;
    const anchorX = tableSheet.anchor?.[0] ?? 24;
    const anchorY = tableSheet.anchor?.[1] ?? 31;
    const dx = Math.round((seat.tableTileX * 16 + 8 - anchorX) * scale) - Math.round(camera.cameraX * scale);
    const dy = Math.round((seat.tableTileY * 16 + 15 - anchorY) * scale) - Math.round(camera.cameraY * scale);
    drawSprite(ctx, art, 'prop_cf_furniture_rustic_dining_table', dx, dy, scale, ms);
  }

  // Draw kitchen pass + all table settings on top using native sprites
  drawInnService(ctx, camera, projection, art, ms);

  // Header & status strip
  ctx.fillStyle = 'rgba(20, 14, 22, 0.85)';
  ctx.fillRect(0, 0, width, 44);
  drawSprite(ctx, art, 'item_cf_lantern', 10, 6, 2, ms);
  ctx.fillStyle = '#ffe98a';
  ctx.font = 'bold 14px system-ui, sans-serif';
  ctx.fillText(`${projection.innName} · ${projection.menu.headline}`, 46, 20);
  ctx.fillStyle = '#f2e3c2';
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText(
    `Served ${projection.counts.mealsServed}/${projection.targetBookings} · Fish ${projection.pantry.fishReady} · Lunch ${projection.pantry.pantryLunch} · Dirty ${projection.counts.dirty} · ${kitchenMood(projection)}`,
    46,
    37,
  );
  ctx.restore();
}

export interface InnServiceSeatAction {
  label: string;
  action: string;
}

export function seatActionForViewer(
  seat: InnSeatProjection,
  projection: InnServiceProjection,
): InnServiceSeatAction | null {
  if (seat.phase === 'booked' || seat.phase === 'cleared') {
    return { label: 'Take Seat', action: `service/seat/${seat.seatId}` };
  }
  if (seat.phase === 'seated') {
    const hasStock =
      projection.pantry.fishReady > 0 ||
      projection.pantry.pantryLunch > 0 ||
      projection.pantry.stapleMeal > 0;
    if (hasStock) return { label: 'Serve Meal', action: `service/serve/${seat.seatId}` };
    if (seat.isViewer) return { label: 'Leave (Sold Out)', action: `service/leave/${seat.seatId}` };
    return null;
  }
  if (seat.phase === 'served' || (seat.phase === 'eating' && seat.eatProgress < 1)) {
    if (seat.isViewer) return { label: 'Eat Meal', action: `service/eat/${seat.seatId}/60` };
    return null;
  }
  if (seat.phase === 'eating' && seat.eatProgress >= 1) {
    if (seat.isViewer) {
      return {
        label: `Pay Tab (${seat.priceBronze + seat.drinkBronze}b)`,
        action: `service/pay/${seat.seatId}`,
      };
    }
    return null;
  }
  if (seat.phase === 'paid') {
    if (seat.isViewer) return { label: 'Leave Table', action: `service/leave/${seat.seatId}` };
    return null;
  }
  if (seat.phase === 'dirty') {
    return { label: 'Clear Table (+2b)', action: `service/clean/${seat.seatId}` };
  }
  return null;
}

/** The world tells who speaks for the kitchen, with the name of today. */
const kitchenMood = (projection: InnServiceProjection): string =>
  `${projection.dialogue.find((line) => line.speakerId === 'npc:willow_cook')?.speakerName ?? 'Kitchen'}: ${projection.nellMood}`;

function createSpriteIconCanvas(spriteName: string, pixelScale = 2): HTMLElement {
  const canvas = document.createElement('canvas');
  canvas.className = 'inn-service-icon';
  const sheet = INN_SERVICE_NATIVE_SPRITES[spriteName];
  const width = (sheet?.size[0] ?? 16) * pixelScale;
  const height = (sheet?.size[1] ?? 16) * pixelScale;
  canvas.width = width;
  canvas.height = height;
  const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
    drawNativeSpriteSheet(ctx, spriteName, 0, 0, pixelScale);
  }
  return canvas;
}

export interface InnServiceWidgetOptions {
  container: HTMLElement;
  send: (action: string, revision: number) => Promise<void>;
}

export interface InnServiceWidget {
  readonly element: HTMLElement;
  render: (projection: InnServiceProjection | null, activeSpeakerId?: string) => void;
  setVisible: (visible: boolean) => void;
  destroy: () => void;
}

/** Create a reusable, mobile-friendly chalkboard menu, table controls, and dialogue consequence panel. */
export function createInnServiceWidget(options: InnServiceWidgetOptions): InnServiceWidget {
  const panel = document.createElement('details');
  panel.className = 'inn-service';
  panel.hidden = true;

  const summary = document.createElement('summary');
  const lanternIcon = createSpriteIconCanvas('item_cf_lantern', 1);
  const titleText = document.createElement('span');
  titleText.textContent = 'Supper Service';
  const moodBadge = document.createElement('span');
  moodBadge.className = 'inn-service-mood';
  summary.append(lanternIcon, titleText, moodBadge);

  const body = document.createElement('div');
  const status = document.createElement('div');
  status.className = 'inn-service-status';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');

  panel.append(summary, body, status);
  options.container.append(panel);

  let busy = false;
  let lastKey = '';
  let latestRevision = 0;

  async function dispatch(action: string, revision: number, label: string) {
    if (busy) return;
    busy = true;
    status.textContent = `${label}…`;
    const buttons = panel.querySelectorAll('button');
    buttons.forEach((b) => {
      (b as HTMLButtonElement).disabled = true;
    });
    try {
      await options.send(action, revision);
      status.textContent = 'Supper board updated.';
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'Action unavailable';
      buttons.forEach((b) => {
        (b as HTMLButtonElement).disabled = false;
      });
    } finally {
      busy = false;
    }
  }

  function actionButton(label: string, action: string, revision: number) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.onclick = () => {
      void dispatch(action, revision, label);
    };
    return btn;
  }

  function render(projection: InnServiceProjection | null, activeSpeakerId?: string) {
    if (!projection) {
      lastKey = '';
      body.replaceChildren();
      panel.hidden = true;
      return;
    }
    latestRevision = projection.revision;
    const key = JSON.stringify([projection, activeSpeakerId ?? '']);
    if (key === lastKey) return;
    lastKey = key;

    titleText.textContent = `${projection.innName} · ${projection.counts.mealsServed}/${projection.targetBookings} served`;
    moodBadge.textContent = kitchenMood(projection);
    moodBadge.setAttribute('data-mood', projection.nellMood);

    body.replaceChildren();

    // Consequence banner
    const banner = document.createElement('div');
    banner.className = 'inn-service-banner';
    banner.setAttribute('data-delivery', projection.delivery.status);
    const headline = document.createElement('strong');
    headline.textContent = projection.menu.headline;
    const consequence = document.createElement('div');
    consequence.textContent = projection.menu.consequence;
    banner.append(headline, consequence);
    if (projection.menu.carryoverNote) {
      const carry = document.createElement('div');
      carry.className = 'inn-service-carryover';
      carry.textContent = projection.menu.carryoverNote;
      banner.append(carry);
    }
    if (projection.menu.nextDayNote) {
      const nextNote = document.createElement('div');
      nextNote.className = 'inn-service-dish-meta';
      nextNote.textContent = projection.menu.nextDayNote;
      banner.append(nextNote);
    }
    body.append(banner);

    // Top refresh / open controls
    const topActions = document.createElement('div');
    topActions.className = 'inn-service-actions';
    topActions.append(actionButton('Refresh Service', 'check', latestRevision));
    body.append(topActions);

    // Evening chalkboard menu with native sprites
    const menuHeading = document.createElement('div');
    menuHeading.className = 'inn-service-section-title';
    menuHeading.textContent = 'Tonight’s Pantry Menu';
    const menuList = document.createElement('div');
    menuList.className = 'inn-service-menu';
    for (const dish of projection.menu.dishes) {
      const row = document.createElement('div');
      row.className = 'inn-service-dish';
      row.setAttribute('data-status', dish.status);
      const icon = createSpriteIconCanvas(dish.sprite, 1);
      const info = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = dish.label;
      const note = document.createElement('div');
      note.className = 'inn-service-dish-meta';
      note.textContent = dish.note;
      info.append(name, note);
      const price = document.createElement('span');
      price.className = 'inn-service-price';
      price.textContent = `${dish.priceBronze}b`;
      row.append(icon, info, price);
      menuList.append(row);
    }
    body.append(menuHeading, menuList);

    // Dining tables & seats
    const seatHeading = document.createElement('div');
    seatHeading.className = 'inn-service-section-title';
    seatHeading.textContent = `Supper Tables (${projection.seats.length} bookings)`;
    const seatGrid = document.createElement('div');
    seatGrid.className = 'inn-service-seats';
    for (const seat of projection.seats) {
      const card = document.createElement('div');
      card.className = 'inn-service-seat';
      card.setAttribute('data-phase', seat.phase);
      card.setAttribute('data-viewer', String(seat.isViewer));

      const seatTitle = document.createElement('strong');
      seatTitle.textContent = `${seat.seatId.replace('table-', 'T').replace('-seat-', ' · S')} · ${seat.phase.replace('_', ' ')}`;
      const guestLine = document.createElement('div');
      guestLine.textContent = seat.guestLabel
        ? `${seat.guestLabel}${seat.dish ? ` — ${dishLabel(seat.dish as InnDish)}` : ''}`
        : seat.turnedAwayReason
          ? `Turned away (${seat.turnedAwayReason.replaceAll('_', ' ')})`
          : 'Open supper booking';
      card.append(seatTitle, guestLine);

      if (seat.phase === 'eating') {
        const bar = document.createElement('div');
        bar.className = 'inn-service-progress';
        const fill = document.createElement('span');
        fill.style.width = `${Math.round(seat.eatProgress * 100)}%`;
        bar.append(fill);
        card.append(bar);
      }

      if (seat.provenanceSummary) {
        const prov = document.createElement('div');
        prov.className = 'inn-service-dish-meta';
        prov.textContent = seat.provenanceSummary;
        card.append(prov);
      }

      const nextAction = seatActionForViewer(seat, projection);
      if (nextAction) {
        card.append(actionButton(nextAction.label, nextAction.action, latestRevision));
      }
      seatGrid.append(card);
    }
    body.append(seatHeading, seatGrid);

    // Dialogue consequences
    const dialogueHeading = document.createElement('div');
    dialogueHeading.className = 'inn-service-section-title';
    dialogueHeading.textContent = 'Inn Voices & Ledger';
    const dialogueBox = document.createElement('div');
    dialogueBox.className = 'inn-service-dialogue';
    const orderedLines = activeSpeakerId
      ? [
          ...projection.dialogue.filter((d) => d.speakerId === activeSpeakerId),
          ...projection.dialogue.filter((d) => d.speakerId !== activeSpeakerId),
        ]
      : projection.dialogue;
    for (const entry of orderedLines) {
      const quote = document.createElement('div');
      quote.className = 'inn-service-quote';
      const speaker = document.createElement('strong');
      speaker.textContent = `${entry.speakerName}: `;
      quote.append(speaker, entry.line);
      dialogueBox.append(quote);
    }
    body.append(dialogueHeading, dialogueBox);
  }

  return {
    element: panel,
    render,
    setVisible(visible: boolean) {
      panel.hidden = !visible;
    },
    destroy() {
      panel.remove();
    },
  };
}

export interface InnServiceNetworkSource {
  readonly innBoard: {
    readonly position: { readonly spaceId: number; readonly x: number; readonly y: number };
    readonly board: { readonly revision: number; readonly notice: string };
  } | null;
  innOrder(action: string, revision: number): Promise<void>;
  view(): {
    readonly activeDialogue?: { readonly npcId: bigint } | null;
    readonly content: {
      readonly registry: {
        readonly npcs: ReadonlyMap<string, { readonly id: string; readonly runtimeId: string }>;
      };
    };
  };
}

/**
 * Ready-to-wire client hook for shared entrypoints (e.g. overworld-main.ts).
 * Parses `[Inn service v1]` from the existing `own_inn_board` subscription with zero schema changes.
 */
export function installInnService(
  network: InnServiceNetworkSource,
  visible: () => boolean,
  container: HTMLElement = document.body,
) {
  const widget = createInnServiceWidget({
    container,
    send: (action, revision) => network.innOrder(action, revision),
  });
  let current: InnServiceProjection | null = null;

  const poll = () => {
    const data = visible() ? network.innBoard : null;
    if (!data) {
      current = null;
      widget.render(null);
      widget.setVisible(false);
      return;
    }
    const projection = decodeInnServiceNotice(data.board.notice, data.board.revision);
    current = projection;
    if (!projection || data.position.spaceId !== projection.spaceId) {
      widget.setVisible(false);
      return;
    }
    const view = network.view();
    const npcId = view.activeDialogue?.npcId;
    const activeSpeaker =
      npcId !== undefined
        ? [...view.content.registry.npcs.values()].find((n) => String(n.runtimeId) === String(npcId))?.id
        : undefined;
    widget.render(projection, activeSpeaker);
    widget.setVisible(true);
  };

  const timer = window.setInterval(poll, 300);
  return {
    widget,
    poll,
    projection: () => current,
    dispose() {
      window.clearInterval(timer);
      widget.destroy();
    },
  };
}

export { decodeInnServiceNotice };
