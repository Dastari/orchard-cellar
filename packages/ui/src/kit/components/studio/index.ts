import { uiStudioDay, uiStudioSwatch } from './person.js';
import { uiStudioPicture } from './picture.js';
import { uiStudioStage } from './stage.js';
import { uiStudioBoard } from './board.js';
import { uiStudioTalk } from './talk.js';
import { uiStudioBand, uiStudioCard, uiStudioChoice, uiStudioFind, uiStudioGap, uiStudioHand, uiStudioJob, uiStudioNote, uiStudioQuiet, uiStudioRow, uiStudioSlip, uiStudioWord } from './frame.js';
export type * from './picture.js';
export type { UiStudioDayHours } from './person.js';
export type { UiStudioStageHand, UiStudioStageName } from './stage.js';
export type { UiStudioBoardCard, UiStudioBoardInk, UiStudioBoardLine, UiStudioBoardTone, UiStudioBoardView } from './board.js';
export { UI_STUDIO_CHOICE, UI_STUDIO_JOBS, UI_STUDIO_SHELF, UI_STUDIO_TOP, type UiStudioButtonOptions } from './frame.js';
export { UI_STUDIO_GLYPHS, type UiStudioGlyph } from './glyphs.js';
/** The pieces of the Studio frame. */
export const uiStudio = Object.freeze({ band: uiStudioBand, job: uiStudioJob, choice: uiStudioChoice, hand: uiStudioHand, word: uiStudioWord, find: uiStudioFind, note: uiStudioNote,
  slip: uiStudioSlip, row: uiStudioRow, card: uiStudioCard, gap: uiStudioGap, quiet: uiStudioQuiet, picture: uiStudioPicture, stage: uiStudioStage, board: uiStudioBoard, talk: uiStudioTalk, day: uiStudioDay, swatch: uiStudioSwatch });
