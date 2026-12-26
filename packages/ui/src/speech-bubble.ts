import { drawArt } from './art-density.js';
import { drawPixelText, measurePixelText, type PixelUi } from './pixel-ui.js';
import type { LoadedAsset } from './assets.js';
import type { UiRect } from './geometry.js';
import { uiAssetFrame, type UiSkin } from './skin.js';

const LINE_HEIGHT = 10;
const HORIZONTAL_PADDING = 8;
const TOP_PADDING = 7, BOTTOM_PADDING = 6;
const MINIMUM_WIDTH = 33;
// Columns of the drawing: a 24 pixels wide frame in the middle of a 32 pixels wide picture. The light lines of the tail begin in
// column 8 and end in column 17, so an edge may only be stretched from a column outside of those.
const FRAME_LEFT = 4, FRAME_RIGHT = 28, CAP = 4, TAIL_LEFT = 8, TAIL_WIDTH = 11, PLAIN_LEFT = 7, PLAIN_RIGHT = 20;
/** How far a tail stands out of its frame. */
const TAIL_REACH = 5;
export const SPEECH_BUBBLE_LIFETIME_MICROS = 6_000_000n;

export type SpeechBubbleDirection = 'down' | 'up' | 'left' | 'right';
export type SpeechBubbleKind = 'say' | 'shout' | 'tell' | 'guild' | 'thought' | 'reserved' | 'other';
export type SpeechBubbleTone = 'white' | 'red' | 'purple' | 'green' | 'blue' | 'yellow' | 'beige';

export interface SpeechBubbleLayout {
  readonly lines: readonly string[];
  readonly width: number;
  readonly height: number;
}

export interface EdgeSpeechAnchor {
  readonly x: number;
  readonly y: number;
  readonly direction: SpeechBubbleDirection;
}

export function speechBubbleIsRecent(
  sentAtMicros: bigint,
  nowMicros: bigint,
  lifetimeMicros = SPEECH_BUBBLE_LIFETIME_MICROS,
): boolean {
  const age = nowMicros - sentAtMicros;
  return age >= 0n && age < lifetimeMicros;
}

/** Positions the pointer at the top of a 32-world-pixel player sprite. The
 * small-screen floor keeps the bubble clear without restoring the old extra
 * tile of vertical separation. */
export function speechBubbleHeadOffset(worldZoom: number, uiScale: number, mounted = false): number {
  const worldPixelScale = worldZoom / uiScale;
  return Math.max(18, 32 * worldPixelScale) + (mounted ? 16 * worldPixelScale : 0);
}

export function wrapSpeechText(text: string, maximumCharacters: number): readonly string[] {
  const maximum = Math.max(1, Math.floor(maximumCharacters));
  const lines: string[] = [];
  let remaining = text.replace(/\s+/g, ' ').trim();
  while (remaining.length > maximum) {
    const candidate = remaining.slice(0, maximum + 1);
    const whitespace = candidate.lastIndexOf(' ');
    const split = whitespace > 0 ? whitespace : maximum;
    lines.push(remaining.slice(0, split));
    remaining = remaining.slice(split).trimStart();
  }
  if (remaining.length > 0) lines.push(remaining);
  return lines.length > 0 ? lines : [''];
}

/** The words in as few lines as they need, the lines as even as they can be, and a frame that fits them. */
export function speechBubbleLayout(
  body: string,
  maximumCharacters = 24,
): SpeechBubbleLayout {
  let lines = wrapSpeechText(body, maximumCharacters), widest = widestLine(lines);
  // A narrower wrap with the same number of lines leaves no single word alone on the last one. No word is broken for it.
  const longestWord = Math.max(...body.split(/\s+/).map((word) => word.length));
  for (let maximum = maximumCharacters - 1; maximum >= longestWord && lines.length > 1; maximum -= 1) {
    const narrower = wrapSpeechText(body, maximum), width = widestLine(narrower);
    if (narrower.length > lines.length) break;
    if (width < widest) { lines = narrower; widest = width; }
  }
  const width = Math.max(MINIMUM_WIDTH, widest + HORIZONTAL_PADDING * 2);
  return {
    lines,
    // Odd, so that the tail, which is eleven pixels wide, stands exactly in the middle.
    width: width % 2 === 0 ? width + 1 : width,
    height: lines.length * LINE_HEIGHT + TOP_PADDING + BOTTOM_PADDING,
  };
}
function widestLine(lines: readonly string[]): number {
  return Math.max(...lines.map((line) => measurePixelText(line)));
}

/** Intersects the direction to an off-screen speaker with an inset viewport. */
export function edgeSpeechAnchor(
  speakerX: number,
  speakerY: number,
  viewportWidth: number,
  viewportHeight: number,
  margin = 8,
): EdgeSpeechAnchor {
  const centerX = viewportWidth / 2;
  const centerY = viewportHeight / 2;
  const dx = speakerX - centerX;
  const dy = speakerY - centerY;
  if (dx === 0 && dy === 0) return { x: centerX, y: margin, direction: 'up' };
  const horizontalScale = dx === 0 ? Number.POSITIVE_INFINITY : (viewportWidth / 2 - margin) / Math.abs(dx);
  const verticalScale = dy === 0 ? Number.POSITIVE_INFINITY : (viewportHeight / 2 - margin) / Math.abs(dy);
  const scale = Math.max(0, Math.min(horizontalScale, verticalScale));
  if (horizontalScale < verticalScale) {
    return { x: centerX + dx * scale, y: centerY + dy * scale, direction: dx > 0 ? 'right' : 'left' };
  }
  return { x: centerX + dx * scale, y: centerY + dy * scale, direction: dy > 0 ? 'down' : 'up' };
}

export function speechBubbleRect(
  anchor: EdgeSpeechAnchor,
  layout: Pick<SpeechBubbleLayout, 'width' | 'height'>,
  viewportWidth: number,
  viewportHeight: number,
  margin = 4,
): UiRect {
  let x = anchor.x - layout.width / 2;
  let y = anchor.y - layout.height / 2;
  if (anchor.direction === 'down') y = anchor.y - layout.height - 4;
  else if (anchor.direction === 'up') y = anchor.y + 4;
  else if (anchor.direction === 'right') x = anchor.x - layout.width - 4;
  else x = anchor.x + 4;
  return {
    x: Math.round(Math.max(margin, Math.min(viewportWidth - layout.width - margin, x))),
    y: Math.round(Math.max(margin, Math.min(viewportHeight - layout.height - margin, y))),
    width: layout.width,
    height: layout.height,
  };
}

/** Stable channel-to-palette contract. Yellow remains reserved for future
 * attention speech, while beige is the fallback for system/other bubbles. */
export function speechBubbleTone(kind: SpeechBubbleKind): SpeechBubbleTone {
  if (kind === 'say') return 'white';
  if (kind === 'shout') return 'red';
  if (kind === 'tell') return 'purple';
  if (kind === 'guild') return 'green';
  if (kind === 'thought') return 'blue';
  if (kind === 'reserved') return 'yellow';
  return 'beige';
}

function bubbleAsset(skin: UiSkin, kind: SpeechBubbleKind): LoadedAsset {
  const tone = speechBubbleTone(kind);
  if (tone === 'white') return skin.speechBubbleWhite;
  if (tone === 'red') return skin.speechBubbleRed;
  if (tone === 'purple') return skin.speechBubblePurple;
  if (tone === 'green') return skin.speechBubbleGreen;
  if (tone === 'blue') return skin.speechBubbleBlue;
  if (tone === 'yellow') return skin.speechBubbleYellow;
  return skin.speechBubbleBeige;
}

/** The authored frame stretched to `rect`. With the tail, that replaces (rather than overlays) the lower edge in the
 * middle, so its outline remains joined to the bubble exactly as authored, and it hangs 5px below the rect. */
function drawAuthoredFrame(context: CanvasRenderingContext2D, asset: LoadedAsset, rect: UiRect, tailed: boolean): void {
  const frame = uiAssetFrame(asset);
  if (frame === null) return;
  const { x, width } = rect, right = x + width;
  const tail = Math.round(x + (width - TAIL_WIDTH) / 2);
  const band = (from: number, height: number, y: number, stretched = height): void => {
    if (stretched <= 0) return;
    const piece = (column: number, wide: number, at: number, across = wide): void => {
      if (across > 0) drawArt(context, asset.image, frame.x + column, frame.y + from, wide, height, at, y, across, stretched);
    };
    piece(FRAME_LEFT, CAP, x);
    if (tailed) {
      piece(PLAIN_LEFT, 1, x + CAP, tail - x - CAP);
      piece(TAIL_LEFT, TAIL_WIDTH, tail);
      piece(PLAIN_RIGHT, 1, tail + TAIL_WIDTH, right - CAP - tail - TAIL_WIDTH);
    } else piece(PLAIN_LEFT, 1, x + CAP, width - CAP * 2);
    piece(FRAME_RIGHT - CAP, CAP, right - CAP);
  };
  context.imageSmoothingEnabled = false;
  band(0, 4, rect.y);
  band(4, 17, rect.y + 4, rect.height - 9);
  band(21, tailed ? 10 : 5, rect.y + rect.height - 5);
}

/** Outline, light line and paper of the drawings, for the tails that have none of their own. */
const TAIL_COLORS: Readonly<Record<SpeechBubbleTone, readonly [string, string, string]>> = {
  white: ['#161a2e', '#dbe7ee', '#b3c4d6'],
  red: ['#2a0a1e', '#ee6a56', '#c0323c'],
  purple: ['#24103c', '#c97acb', '#93449f'],
  green: ['#0a2028', '#4fb552', '#1f7a45'],
  blue: ['#10163c', '#45a9ea', '#2470bd'],
  yellow: ['#36121a', '#ffd96a', '#f7b636'],
  beige: ['#26101c', '#f6cb86', '#e0a35c'],
};
/** A tail on the upper edge or on a side, where the frame is thin: rows of half a pixel from the tip inwards. */
function drawThinTail(context: CanvasRenderingContext2D, rect: UiRect, direction: 'up' | 'left' | 'right', tone: SpeechBubbleTone): void {
  const [outline, light, paper] = TAIL_COLORS[tone];
  context.save();
  // The upper edge of the drawing lies half a pixel below the top of its picture.
  if (direction === 'up') context.translate(rect.x + rect.width / 2, rect.y + .5 - TAIL_REACH);
  else if (direction === 'left') context.transform(0, 1, 1, 0, rect.x - TAIL_REACH, rect.y + rect.height / 2);
  else context.transform(0, 1, -1, 0, rect.x + rect.width + TAIL_REACH, rect.y + rect.height / 2);
  const row = (index: number, half: number, color: string): void => {
    if (half > 0) { context.fillStyle = color; context.fillRect(-half, index / 2, half * 2, .5); }
  };
  // The last three rows open the edge of the frame: outline and two rows of light.
  for (let index = 0; index < TAIL_REACH * 2 + 3; index += 1) {
    const half = (index + 1) / 2;
    if (index < TAIL_REACH * 2) row(index, half, outline);
    row(index, half - .5, light);
    row(index, half - 1, paper);
  }
  context.restore();
}

/** The authored speech frame stretched to `rect`, its tail 5px outside of the rect on the `direction` side. The frame itself
 * always stands upright, with its thick edge below. */
export function drawSpeechBubbleFrame(context: CanvasRenderingContext2D, asset: LoadedAsset, rect: UiRect, direction: SpeechBubbleDirection, tone: SpeechBubbleTone): void {
  drawAuthoredFrame(context, asset, rect, direction === 'down');
  if (direction !== 'down') drawThinTail(context, rect, direction, tone);
}
/** Light text on the saturated bubbles, dark ink on the white and beige ones. */
export function speechBubbleInk(kind: SpeechBubbleKind): string {
  return kind === 'shout' || kind === 'tell' || kind === 'guild' || kind === 'thought' ? '#fff1cf' : '#3f2d25';
}

export function drawSpeechBubble(
  context: CanvasRenderingContext2D,
  fonts: PixelUi,
  skin: UiSkin,
  rect: UiRect,
  layout: SpeechBubbleLayout,
  kind: SpeechBubbleKind,
  direction: SpeechBubbleDirection,
): void {
  drawSpeechBubbleFrame(context, bubbleAsset(skin, kind), rect, direction, speechBubbleTone(kind));
  drawSpeechBubbleWords(context, fonts, rect, layout, kind);
}
export function drawSpeechBubbleWords(context: CanvasRenderingContext2D, fonts: PixelUi, rect: UiRect, layout: SpeechBubbleLayout, kind: SpeechBubbleKind): void {
  layout.lines.forEach((line, index) => drawPixelText(context, fonts, line, rect.x + rect.width / 2, rect.y + TOP_PADDING + index * LINE_HEIGHT,
    { align: 'center', color: speechBubbleInk(kind) }));
}
