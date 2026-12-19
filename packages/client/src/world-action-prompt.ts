/** E interacts with the nearby entity; F uses the selected item/context. An F
 * hint must never hide the independently available E interaction. Any E hint
 * from farming/context must yield to the same target that the E handler uses. */
export function worldActionPrompt(nearby: string | null, contextual: string | null): string | null {
  if (nearby === null) return contextual;
  if (contextual === null || nearby === contextual) return nearby;
  const eAction = /\[E\][\s\S]*?(?=\s+\[[A-Z]+\]|$)/g;
  const primary = nearby.match(eAction)?.[0]?.trim() ?? nearby;
  const secondary = contextual.replace(eAction, '').trim();
  if (secondary.startsWith(`${primary}  `)) return secondary;
  return secondary === '' || secondary === primary ? primary : `${primary}  ${secondary}`;
}

const keyboardBuild = {
  enter: 'BUILD MODE — PICK FROM THE PALETTE, THEN CLICK A TILE',
  furnish: 'FURNISH — CHOOSE AN ITEM, THEN CLICK FLOOR, WALL OR TABLETOP',
  review: 'CLICK TILE TO REVIEW BEFORE APPLY',
  pickup: 'PICK UP — BAG AND STORAGE CHECKED ON CLICK',
  move: 'CHOOSE A DESTINATION — CLICK MOVE AGAIN TO CANCEL',
  furnishing: '[B] EXIT FURNISHING  [CLICK] PLACE / PICK UP / MOVE',
  exit: '[B] EXIT BUILD MODE',
  build: '[CLICK] BUILD  [F] CARRY / PLACE',
};

const touchBuild = {
  enter: 'CHOOSE A BUILD ITEM, THEN TAP A TILE',
  furnish: 'CHOOSE AN ITEM, THEN TAP A FLOOR, WALL OR TABLETOP',
  review: 'TAP A TILE TO REVIEW BEFORE APPLYING',
  pickup: 'PICK UP — BAG AND STORAGE CHECKED ON TAP',
  move: 'TAP A DESTINATION OR TAP MOVE AGAIN TO CANCEL',
  furnishing: 'TAP HAMMER TO EXIT  TAP TO PLACE / PICK UP / MOVE',
  exit: 'TAP HAMMER TO EXIT',
  build: 'TAP TO BUILD  [F] CARRY / PLACE',
};

export function buildGuidance(touch: boolean) {
  return touch ? touchBuild : keyboardBuild;
}

export function buildModePrompt(touch: boolean, furnishing: boolean, contextual: string | null): string {
  const hints = buildGuidance(touch);
  return furnishing ? hints.furnishing : `${hints.exit}  ${contextual ?? hints.build}`;
}
