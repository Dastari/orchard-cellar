import { createAutoInterfaceScale, readInterfaceSize } from '@orchard/ui/interface-size';

const autoScale = createAutoInterfaceScale();

/** CSS pixels to a logical pixel for a window on a canvas of its own: the size the player chose, as far as it fits there. */
export const windowUiScale = (width: number, height: number): number => autoScale(readInterfaceSize(), {
  width, height, dpr: Math.max(1, globalThis.devicePixelRatio || 1), touch: globalThis.matchMedia?.('(pointer: coarse)').matches ?? false,
});
