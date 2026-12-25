import type { GameplayPainterInputs } from './gameplay-painter-inputs.js';
import type { createGameplayPainter } from './gameplay-painter.js';

/** The tools of a painter that depend on the height of whatever is drawn. */
export interface PainterLevel extends Pick<GameplayPainterInputs, 'projectionAt' | 'projectedWorldY' | 'projectTargetable' | 'projectedLight' | 'drawSouthFacingReceiver'> {
  readonly enqueueWorldDepth: ReturnType<typeof createGameplayPainter>['enqueueWorldDepth'];
}
/** Whether somebody stands on a deck: the fixed coordinates of the place where they are drawn, and the mark of their row. Nobody afloat does. */
export type StandsHigh = (x: number, y: number, deck: boolean | undefined) => boolean;

/** The tools for one of two levels: the ground, or a deck above it (wiki: Architecture/Decks). */
export const levelOf = <P extends object>(scene: P & { readonly upper?: PainterLevel | undefined }, high: boolean | undefined): P =>
  high === true && scene.upper !== undefined ? scene.upper as unknown as P : scene;
