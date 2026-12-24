import type { ItemStack } from '@orchard/sim';
import { drawArt } from '../../art-density.js';
import type { LoadedAsset } from '../../assets.js';
import { drawPixelText, fitPixelText, measurePixelText } from '../../pixel-ui.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import { UI_GROUNDS, UI_STATUS_TONES, type UiStatusState } from '../skin/grounds.js';
import { uiElementGround } from './art.js';
import { uiButton } from './button.js';
import { paintUiItemPicture, uiSlot } from './inventory.js';
import { uiFlex, uiScrollArea, uiSeparator } from './layout.js';
import { paintUiBar, paintUiStrip, uiCard, uiHeading, uiSunkFace } from './parts.js';
import { uiCountOf } from './machine/stations.js';
import { uiSlotArt } from './slot-art.js';
import { uiText } from './text.js';
import { uiWindow, type UiWindowElement } from './window.js';

/**
 * Bookbinder's Bench binding window (approved mock-ups 07, 08, 09).
 *
 * Shows the selected spell trail, a skinned status strip (`needs` / `ready` / `working`),
 * the Bookbinder's Bench sprite (`automation_bookbinders_bench` in `idle` / `run` / `done`),
 * numbered page slots `1..N` ("in any order") with shadows and mend badges (`!`),
 * required materials (`carried/needed`) + `>> Chapter`, and `Stop, lose nothing` / `Bind` / `Take it`.
 */

export interface UiBookbindingPage {
  readonly number: number;
  readonly itemKind: string;
  readonly status: 'missing' | 'half_only' | 'torn_ready' | 'faded' | 'sealed' | 'ready';
  /** Earned margin hint when readable, or seal/mend clue (never an unearned private hint). */
  readonly hint: string | null;
  readonly canMend: boolean;
  readonly mendLabel?: string;
}

export interface UiBookbindingTrail {
  readonly slug: string;
  readonly spellName: string;
  readonly road: string;
  readonly chapter: ItemStack;
  readonly chapterName: string;
  /** Icon item representing loose pages of this trail. */
  readonly looseIconItem?: ItemStack;
  readonly pageCount: number;
  readonly foundCount: number;
  readonly readyCount: number;
  readonly bound: boolean;
  readonly bindSeconds: number;
  readonly pages: readonly UiBookbindingPage[];
  readonly materials: readonly { readonly itemKind: string; readonly name: string; readonly needed: number; readonly carried: number }[];
  readonly canBind: boolean;
}

export interface UiBookbindingJob {
  readonly kind: 'mend' | 'bind';
  readonly label: string;
  readonly outputItemKind: string;
  /** 0..1 progress. */
  readonly progress: number;
  readonly remainingSeconds: number;
  readonly ready: boolean;
}

export interface UiBookbindingModel {
  readonly id: string;
  readonly title: string;
  readonly trails: readonly UiBookbindingTrail[];
  readonly selected: string | null;
  readonly job: UiBookbindingJob | null;
  readonly pending?: boolean;
}

export interface UiBookbindingOptions {
  readonly model: UiBookbindingModel;
  readonly artwork?: Readonly<Record<string, LoadedAsset>>;
  readonly iconAnimation?: (item: ItemStack) => string;
  readonly onSelect: (trailSlug: string) => void;
  readonly onMend: (trailSlug: string, pageNumber: number) => void;
  readonly onBind: (trailSlug: string) => void;
  readonly onCollect: () => void;
  readonly onCancel: () => void;
  readonly onShowGoods?: () => void;
  readonly onClose?: () => void;
}

export interface UiBookbindingElement extends UiWindowElement {
  updateBookbinding(model: UiBookbindingModel): void;
  arrangeBookbinding(width: number, height: number, touch: boolean): void;
}

function formatSpan(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.ceil(s / 60);
  return m === 1 ? '1 min' : `${m} min`;
}

function bannerOf(model: UiBookbindingModel, trail: UiBookbindingTrail | null): {
  readonly state: UiStatusState;
  readonly title: string;
  readonly subtitle: string;
  readonly progress?: number;
  readonly right?: string;
} {
  if (model.job !== null) {
    if (model.job.ready) {
      return {
        state: 'ready',
        title: model.job.kind === 'bind' ? 'The chapter is bound' : 'The page is mended',
        subtitle: model.job.kind === 'bind' ? 'Put it into your grimoire' : 'Ready to take from the bench',
      };
    }
    return {
      state: 'working',
      title: model.job.label,
      subtitle: 'You can leave. The bench goes on.',
      progress: model.job.progress,
      right: formatSpan(model.job.remainingSeconds),
    };
  }
  if (trail === null) {
    return { state: 'needs', title: 'No spell trail yet', subtitle: 'Find spell pages in the world to mend or bind them here' };
  }
  const mendable = trail.pages.find((p) => p.status === 'faded' || p.status === 'torn_ready');
  if (trail.readyCount < trail.pageCount) {
    return {
      state: 'needs',
      title: `${trail.readyCount} of ${trail.pageCount} pages ready`,
      subtitle: mendable !== undefined
        ? `Page ${mendable.number} needs mending (${mendable.mendLabel ?? 'mend'})`
        : 'Missing pages appear as shadows with their number',
    };
  }
  const short = trail.materials.find((m) => m.carried < m.needed);
  if (short !== undefined) {
    return {
      state: 'needs',
      title: `Missing ${uiCountOf(short.needed - short.carried, short.name)}`,
      subtitle: `All ${trail.pageCount} pages lie ready`,
    };
  }
  return {
    state: 'ready',
    title: 'Everything is here',
    subtitle: `Takes ${formatSpan(trail.bindSeconds)}`,
  };
}

/** Framed Bookbinder's Bench preview sprite (`idle`, `run`, or `done`) matching mock-ups 07/08/09. */
function benchPreviewWell(
  stationSprites: Readonly<Record<string, LoadedAsset>> | undefined,
  pose: 'idle' | 'run' | 'done',
  width: number,
  height: number,
): UiElement {
  return new UiElement({
    kind: 'bookbinding-bench-preview',
    style: { width: uiFixed(width), height: uiFixed(height), shrink: 0 },
    paint(element, { context, art }) {
      const r = element.rect;
      const ground = uiElementGround(element) ?? UI_GROUNDS.smoked;
      context.fillStyle = uiSunkFace(ground);
      context.fillRect(r.x, r.y, r.width, r.height);
      context.strokeStyle = ground.line;
      context.lineWidth = 1;
      context.strokeRect(r.x + 0.5, r.y + 0.5, r.width - 1, r.height - 1);
      const asset = stationSprites?.['automation_bookbinders_bench'];
      const frameList = asset?.metadata.animations[pose] ?? asset?.metadata.animations['idle'];
      const frame = frameList?.[0];
      if (asset !== undefined && frame !== undefined) {
        const scale = Math.min((r.width - 8) / frame.width, (r.height - 8) / frame.height);
        const dw = Math.max(1, Math.round(frame.width * scale));
        const dh = Math.max(1, Math.round(frame.height * scale));
        const dx = r.x + Math.floor((r.width - dw) / 2);
        const dy = r.y + Math.floor((r.height - dh) / 2);
        drawArt(context, asset.image, frame.x, frame.y, frame.width, frame.height, dx, dy, dw, dh);
      } else if (art) {
        drawPixelText(context, art.pixel, 'Press', r.x + 12, r.y + Math.floor(r.height / 2) - 4, { color: ground.muted });
      }
    },
  });
}

function statusBannerElement(info: ReturnType<typeof bannerOf>): UiElement {
  const height = info.progress !== undefined ? 32 : 24;
  return new UiElement({
    kind: 'bookbinding-banner',
    style: { width: 'grow', height: uiFixed(height), shrink: 0 },
    paint(element, { context, art }) {
      if (!art) return;
      const r = element.rect;
      const ground = uiElementGround(element) ?? UI_GROUNDS.smoked;
      paintUiStrip(context, art, r, info.state, ground.dark);
      const tone = UI_STATUS_TONES[info.state];
      const titleColor = ground.dark ? tone.bright : tone.deep;
      const textX = r.x + 20;
      const rightW = info.right ? measurePixelText(info.right, 1, 'bold') + 8 : 0;
      const titleW = Math.max(24, r.width - 24 - rightW);
      drawPixelText(context, art.pixel, fitPixelText(info.title, titleW, 1, 'bold'), textX, r.y + 3, { font: 'bold', color: titleColor });
      if (info.right) {
        drawPixelText(context, art.pixel, info.right, r.x + r.width - rightW + 2, r.y + 3, { font: 'bold', color: titleColor });
      }
      drawPixelText(context, art.pixel, fitPixelText(info.subtitle, Math.max(24, r.width - 24)), textX, r.y + 13, { color: ground.text });
      if (info.progress !== undefined) {
        paintUiBar(context, art, { x: textX, y: r.y + 23, width: Math.max(12, r.width - 26), height: 5 }, info.progress, 'work');
      }
    },
  });
}

export function uiBookbinding(options: UiBookbindingOptions): UiBookbindingElement {
  let model = options.model;
  let touch = false;
  let viewport = { width: 480, height: 270 };
  let hoveredPage: number | null = null;
  const artwork = options.artwork;
  const iconAnimation = options.iconAnimation;
  const slotArt = uiSlotArt({ artwork, iconAnimation });

  const body = uiFlex({ direction: 'column', gap: 4, width: 'grow', height: 'fit' });
  const footer = uiFlex({ direction: 'row', gap: 6, justify: 'space_between', align: 'center', width: 'grow' });
  const win = uiWindow({
    id: model.id,
    title: model.title,
    frame: 'workshop',
    children: [body],
    footer,
    onClose: options.onClose,
  });

  const rebuild = () => {
    for (const child of [...body.children]) child.dispose();
    for (const child of [...footer.children]) child.dispose();
    const compact = touch || viewport.width < 340;
    const trail = model.trails.find((t) => t.slug === model.selected) ?? model.trails[0] ?? null;
    const job = model.job;
    const pose: 'idle' | 'run' | 'done' = job === null ? 'idle' : job.ready ? 'done' : 'run';

    // 1. Header: selected trail + switcher + Goods toggle.
    const headerChildren: UiElement[] = [];
    if (trail !== null) {
      headerChildren.push(
        uiSlot({ stack: trail.looseIconItem ?? trail.chapter, art: slotArt, layout: { width: uiFixed(22), height: uiFixed(22) } }),
        uiFlex({ direction: 'column', gap: 2, width: 'grow', minWidth: uiFixed(0) }, [
          uiText(trail.spellName, { role: 'header', overflow: 'ellipsis', layout: { width: 'grow' } }),
          uiText(`${trail.road} · Chapter of ${trail.pageCount} pages`, { role: 'caption', overflow: 'ellipsis', layout: { width: 'grow' } }),
        ]),
      );
    } else {
      headerChildren.push(uiText('Bookbinding', { role: 'header', layout: { width: 'grow' } }));
    }
    if (options.onShowGoods !== undefined) {
      headerChildren.push(uiButton({
        id: 'bookbinding.goods',
        label: 'Goods',
        size: 'sm',
        disabled: job !== null,
        onPress: options.onShowGoods,
      }));
    }
    body.append(uiFlex({ direction: 'row', gap: 4, align: 'center', width: 'grow' }, headerChildren));

    // Optional trail selector pills when more than one trail has been started.
    if (model.trails.length > 1) {
      body.append(uiFlex({ direction: 'row', gap: 4, wrap: true, width: 'grow' }, model.trails.map((entry) => uiButton({
        id: `bookbinding.trail.${entry.slug}`,
        label: `${entry.spellName} (${entry.readyCount}/${entry.pageCount})`,
        size: 'sm',
        tone: entry.slug === trail?.slug ? 'info' : 'neutral',
        disabled: job !== null,
        onPress: () => options.onSelect(entry.slug),
      }))));
    }

    // 2. Status banner (`08-binding-states.png`).
    body.append(statusBannerElement(bannerOf(model, trail)));

    // 3. Pages grid (`in any order`) + bench illustration.
    const pageGridItems: UiElement[] = trail === null ? [] : trail.pages.map((page) => {
      const held = page.status === 'ready' || page.status === 'faded' || page.status === 'torn_ready' || page.status === 'sealed' || page.status === 'half_only';
      const showShadow = !held || (job?.kind === 'bind' && job.ready);
      const badge = page.canMend ? '!' : String(page.number);
      const slot = uiSlot({
        id: `bookbinding.page.${page.number}`,
        stack: showShadow ? null : { itemKind: page.itemKind, quantity: 1 },
        art: slotArt,
        layout: { width: uiFixed(24), height: uiFixed(24) },
        hotkey: badge,
        ...(hoveredPage === page.number ? { state: { selected: true } } : {}),
        ...(showShadow ? { status: () => ({ lack: 'book' as const }) } : {}),
      });
      return new UiElement({
        id: `bookbinding.pagecell.${page.number}`,
        kind: 'bookbinding-page-cell',
        pointerMode: 'capture',
        style: { width: uiFixed(24), height: uiFixed(24), shrink: 0 },
        onPointer(event) {
          if (event.type === 'move' && hoveredPage !== page.number) { hoveredPage = page.number; rebuild(); return false; }
          if (event.type === 'down' && event.button === 0 && page.canMend && job === null) {
            options.onMend(trail.slug, page.number);
            return true;
          }
          return false;
        },
        children: [slot],
      });
    });

    const activePage = trail?.pages.find((p) => p.number === hoveredPage)
      ?? trail?.pages.find((p) => p.canMend)
      ?? trail?.pages.find((p) => p.status !== 'ready')
      ?? trail?.pages[0]
      ?? null;
    const caption = job?.kind === 'bind' && job.ready
      ? 'Every page has become part of the chapter.'
      : job !== null
        ? 'The pages are sewn, one after the other.'
        : activePage?.hint
          ? `Page ${activePage.number}: ${activePage.hint}`
          : trail !== null && trail.readyCount === trail.pageCount
            ? `All ${trail.pageCount} pages lie ready.`
            : 'Shadows show what is missing. Mend faded or torn pages here.';

    const mendButtons: UiElement[] = trail === null || job !== null ? [] : trail.pages
      .filter((page) => page.status === 'faded' || page.status === 'torn_ready')
      .map((page) => uiButton({
        id: `bookbinding.mend.${page.number}`,
        label: `Mend p.${page.number}${page.mendLabel ? ` (${page.mendLabel})` : ''}`,
        size: 'sm',
        tone: 'warning',
        disabled: !page.canMend || model.pending === true,
        onPress: () => options.onMend(trail.slug, page.number),
      }));

    const pagesPane = uiFlex({ direction: 'column', gap: 4, width: 'grow', minWidth: uiFixed(0) }, [
      uiHeading('Pages', { right: 'in any order' }),
      uiFlex({ direction: 'row', gap: 4, wrap: true, width: 'grow' }, pageGridItems),
      uiText(caption, { role: 'caption', wrap: true, layout: { width: 'grow' } }),
      ...(mendButtons.length > 0 ? [uiFlex({ direction: 'row', gap: 4, wrap: true, width: 'grow' }, mendButtons)] : []),
    ]);

    // 4. Materials row (`You also need · ready in …` + `>> Chapter`).
    const materialsSection = trail === null ? null : uiFlex({ direction: 'column', gap: 4, width: 'grow' }, [
      uiHeading('You also need', { right: `ready in ${formatSpan(trail.bindSeconds)}` }),
      uiFlex({ direction: 'row', gap: 4, align: 'center', wrap: true, width: 'grow' }, [
        ...trail.materials.map((mat) => {
          const ok = mat.carried >= mat.needed;
          return uiFlex({ direction: 'column', align: 'center', gap: 2, shrink: 0 }, [
            uiSlot({
              stack: { itemKind: mat.itemKind, quantity: 1 },
              art: slotArt,
              layout: { width: uiFixed(22), height: uiFixed(22) },
              ...(ok ? {} : { status: () => ({ lack: 'item' as const }) }),
            }),
            uiText(`${mat.carried}/${mat.needed}`, { role: 'caption' }),
          ]);
        }),
        uiText('>>', { role: 'caption' }),
        uiFlex({ direction: 'column', align: 'center', gap: 2, shrink: 0 }, [
          uiSlot({
            stack: trail.chapter,
            art: slotArt,
            layout: { width: uiFixed(24), height: uiFixed(24) },
            ...(job?.kind === 'bind' && job.ready ? { state: { selected: true } } : { status: () => ({ lack: 'book' as const }) }),
          }),
          uiText('Chapter', { role: 'caption' }),
        ]),
      ]),
    ]);

    // 5. Footer action row (`Stop, lose nothing` / `Bind` / `Take it`).
    if (job !== null) {
      if (!job.ready) {
        footer.append(uiButton({
          id: 'bookbinding.cancel',
          label: compact ? 'Stop' : 'Stop, lose nothing',
          size: 'sm',
          tone: 'warning',
          disabled: model.pending === true,
          onPress: options.onCancel,
        }));
        footer.append(uiButton({
          id: 'bookbinding.collect',
          label: 'Working…',
          size: 'sm',
          tone: 'neutral',
          disabled: true,
          onPress: options.onCollect,
        }));
      } else {
        footer.append(uiFlex({ width: 'grow' }, []));
        footer.append(uiButton({
          id: 'bookbinding.collect',
          label: 'Take it',
          size: 'sm',
          tone: 'success',
          disabled: model.pending === true,
          onPress: options.onCollect,
        }));
      }
    } else if (trail !== null) {
      footer.append(uiFlex({ width: 'grow' }, []));
      footer.append(uiButton({
        id: 'bookbinding.bind',
        label: 'Bind',
        size: 'sm',
        tone: 'success',
        disabled: !trail.canBind || model.pending === true,
        onPress: () => options.onBind(trail.slug),
      }));
    }

    if (compact) {
      // Phone layout (`09-binding-phone.png`): Pages -> Materials -> Bench illustration; footer stays pinned at bottom.
      const scroll = uiScrollArea({ width: 'grow', height: 'grow', gap: 4 }, [
        pagesPane,
        ...(materialsSection ? [uiSeparator(), materialsSection] : []),
        uiFlex({ width: 'grow', justify: 'center' }, [benchPreviewWell(artwork, pose, 128, 72)]),
      ]);
      body.append(scroll);
      const w = Math.min(232, Math.max(190, viewport.width - 28));
      body.setStyle({ width: uiFixed(w), height: uiFixed(Math.min(264, Math.max(196, viewport.height - 76))) });
      footer.setStyle({ width: uiFixed(w) });
    } else {
      // Desktop layout (`07-binding-desktop.png` & `08-binding-states.png`): Bench illustration left, Pages right, Materials below; footer pinned.
      const middle = uiFlex({ direction: 'row', gap: 8, width: 'grow', height: 'fit', align: 'start' }, [
        benchPreviewWell(artwork, pose, 74, 88),
        pagesPane,
      ]);
      body.append(middle);
      if (materialsSection !== null) {
        body.append(uiSeparator());
        body.append(materialsSection);
      }
      const w = Math.min(352, Math.max(296, viewport.width - 36));
      body.setStyle({ width: uiFixed(w), height: 'fit' });
      footer.setStyle({ width: uiFixed(w) });
    }
  };

  rebuild();

  return Object.assign(win, {
    updateBookbinding(next: UiBookbindingModel) {
      model = next;
      rebuild();
    },
    arrangeBookbinding(width: number, height: number, isTouch: boolean) {
      const changed = touch !== isTouch || viewport.width !== width || viewport.height !== height;
      touch = isTouch;
      viewport = { width, height };
      if (changed) rebuild();
    },
  });
}

// Re-export helpers for UI lab and screenshot rendering.
export const bookbindingPaintItem = paintUiItemPicture;
export const bookbindingCard = uiCard;
export type BookbindingStyle = UiStyle;
