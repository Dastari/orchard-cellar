/** E interacts with the nearby entity; F uses the selected item/context. An F
 * hint must never hide the independently available E interaction. Any E hint
 * from farming/context must yield to the same target that the E handler uses. */
export function worldActionPrompt(nearby: string | null, contextual: string | null): string | null {
  if (nearby === null) return contextual;
  if (contextual === null || nearby === contextual) return nearby;
  // Why the tool in hand can do nothing here matters only while nothing else can be done: "Milk the cow", not "Till soil before watering".
  if (nearby.includes('[E]') && !/\[[A-Z]+\]/.test(contextual)) return nearby;
  const eAction = /\[E\][\s\S]*?(?=\s+\[[A-Z]+\]|$)/g;
  const primary = nearby.match(eAction)?.[0]?.trim() ?? nearby;
  const secondary = contextual.replace(eAction, '').trim();
  // A second line is about what stands there, not about a key: it stays last.
  const line = primary.indexOf('\n');
  if (line >= 0 && secondary !== '') return `${primary.slice(0, line)}  ${secondary}${primary.slice(line)}`;
  if (secondary.startsWith(`${primary}  `)) return secondary;
  return secondary === '' || secondary === primary ? primary : `${primary}  ${secondary}`;
}

/** Climbing is done by walking, not by a key: its hint stands on a line of its own and hides nothing, nor does anything within reach hide it. */
export const withWallHint = (prompt: string | null, hint: string | null): string | null => prompt === null || hint === null ? prompt ?? hint : `${prompt}\n${hint}`;

const keyboardBuild = {
  enter: 'Build mode — pick from the palette, then click a tile',
  furnish: 'Furnish — choose an item, then click floor, wall or tabletop',
  review: 'Click tile to review before apply',
  pickup: 'Pick up — bag and storage checked on click',
  move: 'Choose a destination — click move again to cancel',
  furnishing: '[B] Exit furnishing  [Click] Place / pick up / move',
  exit: '[B] Exit build mode',
  build: '[Click] Build  [F] Carry / place',
};

const touchBuild = {
  enter: 'Choose a build item, then tap a tile',
  furnish: 'Choose an item, then tap a floor, wall or tabletop',
  review: 'Tap a tile to review before applying',
  pickup: 'Pick up — bag and storage checked on tap',
  move: 'Tap a destination or tap move again to cancel',
  furnishing: 'Tap hammer to exit  Tap to place / pick up / move',
  exit: 'Tap hammer to exit',
  build: 'Tap to build  [F] Carry / place',
};

export function buildGuidance(touch: boolean) {
  return touch ? touchBuild : keyboardBuild;
}

export function buildModePrompt(touch: boolean, furnishing: boolean, contextual: string | null): string {
  const hints = buildGuidance(touch);
  return furnishing ? hints.furnishing : `${hints.exit}  ${contextual ?? hints.build}`;
}
