import type { Direction } from '@orchard/sim';
import type { PlayerAppearanceSelection } from '@orchard/sim/appearance';
import type { UiRect } from '../../../geometry.js';
import { personLook, wornItemLook } from '../../../wardrobe/index.js';
import type { LooksFigures } from '../looks/figure.js';
import { paintLooksMirror } from '../looks/figure.js';
import type { SpotPart } from '../skills/stage.js';
import { bookSpot } from './parts.js';
import { BOOK_PAPER, bookText } from './paint.js';

/** The player in the mirror, the same on the Character page and on the Looks page. */
export const MIRROR_TURNS: readonly Direction[] = ['down', 'right', 'up', 'left'];
/** As large as the mirror allows, hats and high hair included. */
export const mirrorScale = (width: number, height: number): number => Math.max(1, Math.min(7, Math.floor(height / 31), Math.floor(width / 26)));
export interface BookMirrorOptions {
  readonly figures: LooksFigures; readonly name: string; /** Under the name. */ readonly caption?: string; /** What the name may not reach into. */ readonly keep?: number;
  readonly looks: PlayerAppearanceSelection; readonly wears: readonly { readonly itemKind: string; readonly dyes?: string | undefined }[]; readonly turned: number;
  /** Draws the person while the wardrobe's own art is not here yet. */
  readonly renderPortrait?: (context: CanvasRenderingContext2D, appearance: PlayerAppearanceSelection, facing: Direction, bounds: UiRect) => void;
  readonly painted?: () => void; readonly props?: Readonly<Record<string, unknown>>;
}
export function bookMirror(key: string, label: string, r: UiRect, options: BookMirrorOptions): SpotPart {
  const { figures, looks, turned } = options, facing = MIRROR_TURNS[turned]!, scale = mirrorScale(r.width, r.height), worn = Object.fromEntries(options.wears.flatMap(item => { const look = wornItemLook(item.dyes ? `${item.itemKind}@${item.dyes}` : item.itemKind); return look ? [look] : []; }));
  figures.dress('mirror', new Map([['self', { look: { ...personLook(looks), worn }, facing }]]));
  return bookSpot(key, label, r, (context, art) => {
    paintLooksMirror(context, art, { x: 0, y: 0, width: r.width, height: r.height }, scale, (middle, soles) => {
      if (!figures.draw(context, 'mirror', 'self', () => ({ scale, middle, foot: soles })))
        options.renderPortrait?.(context, looks, facing, { x: middle - 16 * scale, y: soles - 40 * scale, width: 32 * scale, height: 40 * scale });
    });
    options.painted?.();
    bookText(context, art, options.name, 10, 9, { font: 'header', room: r.width - 20 - (options.keep ?? 0) });
    if (options.caption) bookText(context, art, options.caption, 10, 25, { color: BOOK_PAPER.muted, room: r.width - 20 });
  }, { props: { appearance: looks, facing, scale, ...options.props } });
}
