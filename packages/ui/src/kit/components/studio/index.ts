import { uiStudioDay, uiStudioSwatch } from './person.js';
import { uiStudioPicture } from './picture.js';
import { uiStudioStage } from './stage.js';
import { uiStudioBoard } from './board.js';
import { uiStudioSceneLine } from './scene-line.js';
import { uiStudioTalk, uiStudioTalkSheet } from './talk.js';
import { uiStudioBook, uiStudioGround, uiStudioPane } from './pane.js';
import { uiStudioBand, uiStudioCard, uiStudioChoice, uiStudioFind, uiStudioGap, uiStudioHand, uiStudioJob, uiStudioNote, uiStudioQuiet, uiStudioRow, uiStudioSlip, uiStudioTab, uiStudioWord } from './frame.js';
export type * from './picture.js';
export { readUiStudioLook, setUiStudioLook, uiStudioLook, type UiStudioLook } from './look.js';
export type { UiStudioLeaf } from './pane.js';
export type { UiStudioTalkAnswer } from './talk.js';
export type { UiStudioDayHours } from './person.js';
export type { UiStudioStageHand, UiStudioStageName, UiStudioStageSaid } from './stage.js';
export type { UiStudioBoardCard, UiStudioBoardInk, UiStudioBoardLine, UiStudioBoardTone, UiStudioBoardView } from './board.js';
export { studioSceneWidth, UI_STUDIO_SCENE_HEAD, UI_STUDIO_SCENE_ROW, type UiStudioSceneBlock, type UiStudioSceneMoment, type UiStudioSceneRow, type UiStudioSceneTone, type UiStudioSceneView } from './scene-line.js';
export { UI_STUDIO_CHOICE, UI_STUDIO_JOBS, UI_STUDIO_SHELF, UI_STUDIO_TOP, studioShelfRun, type UiStudioButtonOptions } from './frame.js';
export { UI_STUDIO_GLYPHS, type UiStudioGlyph } from './glyphs.js';
/** The pieces of the Studio frame. */
export const uiStudio = Object.freeze({ band: uiStudioBand, job: uiStudioJob, choice: uiStudioChoice, hand: uiStudioHand, word: uiStudioWord, find: uiStudioFind, note: uiStudioNote,
  slip: uiStudioSlip, row: uiStudioRow, card: uiStudioCard, gap: uiStudioGap, quiet: uiStudioQuiet, picture: uiStudioPicture, stage: uiStudioStage, board: uiStudioBoard, sceneLine: uiStudioSceneLine, talk: uiStudioTalk, talkSheet: uiStudioTalkSheet, pane: uiStudioPane, book: uiStudioBook, ground: uiStudioGround, tab: uiStudioTab, day: uiStudioDay, swatch: uiStudioSwatch });
