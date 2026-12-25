import { assetRequestQueue } from './asset-request-queue.js';
import { loadHtmlImage } from './html-image.js';
import { UI_LUCIDE_FILES } from './kit/skin/lucide.js';
import { releaseFile } from './release-file.js';

/** The interface's line symbols. A module of its own: skin.ts reaches the game's whole content through the emblems of skills. */
export const UI_ICON_NAMES = [
  "chevronDown", "chevronRight", "chevronLeft", "search", "sort", "filter",
  "undo",
  "redo",
  "save",
  "load",
  "export",
  "import",
  "randomize",
  "grid",
  "height",
  "collision",
  "autoEdges",
  "cloudConnect",
  "cloudPublish",
  "visibility",
  "layers",
  "pointer",
  "sprout",
  "brush",
  "landPlot",
  "pickaxe",
  "cave",
  "waves",
  "route",
  "mountain",
  "moveDown",
  "level",
  "flatten",
  "stairs",
  "penTool",
  "eraser",
  "replace",
  "map",
  "box",
  "palette",
  "gamepad",
  "trees",
  "package",
  "copy",
  "trash",
  "eyeOff",
  "lock",
  "unlock",
  "rotate",
  "flip",
  "scale",
] as const;
export type UiIconName = (typeof UI_ICON_NAMES)[number];

export interface UiIconAsset {
  readonly image: CanvasImageSource;
  readonly width: number;
  readonly height: number;
}

export type UiIconSet = Readonly<Record<UiIconName, UiIconAsset>>;

/** Public asset-contract seam for build/test tooling. Runtime consumers still
 * request semantic icon names and never select SVG filenames directly. */
export function uiIconFileName(name: UiIconName): string {
  return UI_LUCIDE_FILES[name];
}

const uiIconPromises = new Map<UiIconName, Promise<UiIconAsset>>();

async function loadUiIcon(name: UiIconName, timeoutMs?: number): Promise<UiIconAsset> {
  const existing = uiIconPromises.get(name);
  if (existing !== undefined) return await existing;
  const promise = assetRequestQueue.run(async () => ({
    image: await loadHtmlImage(releaseFile(`/ui/lucide/${uiIconFileName(name)}`), `UI icon ${name}`, timeoutMs),
    width: 24,
    height: 24,
  }));
  uiIconPromises.set(name, promise);
  try {
    return await promise;
  } catch (error) {
    uiIconPromises.delete(name);
    throw error;
  }
}

/** Loads only the browser-rasterized UI symbols needed by a canvas surface.
 * This keeps focused editor shells from paying for the complete icon set. */
export async function loadUiIconSet<const N extends readonly UiIconName[]>(
  names: N,
  timeoutMs?: number,
): Promise<Readonly<Pick<UiIconSet, N[number]>>> {
  return Object.fromEntries(await Promise.all(names.map(async (name) => (
    [name, await loadUiIcon(name, timeoutMs)] as const
  )))) as Readonly<Pick<UiIconSet, N[number]>>;
}
