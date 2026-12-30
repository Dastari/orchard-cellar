import { drawArt } from '../../../art-density.js';
import type { UiRect } from '../../../geometry.js';
import type { LoadedAsset } from '../../../assets.js';
import { uiFixed } from '../../layout/box.js';
import type { UiElement } from '../../runtime/element.js';
import { uiDialogue, type UiDialogueElement, type UiDialogueModel } from '../dialogue.js';
import { uiFlex, uiScrollArea } from '../layout.js';
import { uiChoiceButton, uiPortraitWell } from '../social.js';
import { uiWindow } from '../window.js';
import { studioPicture, type UiStudioPictureSource } from './picture.js';

/** Head and shoulders, as large as the well lets them be. */
const portrait = (face: UiStudioPictureSource) => (context: CanvasRenderingContext2D, r: UiRect): void => {
  const picture = studioPicture(face); if (!picture || !('image' in picture)) return;
  const { image, frame, density = 1 } = picture, scale = Math.max(1, Math.floor(Math.min(r.width / (frame.width / density), r.height / (frame.height / density)) * 2) / 2), width = frame.width / density * scale, height = frame.height / density * scale;
  drawArt(context, image, frame.x, frame.y, frame.width, frame.height, Math.round(r.x + (r.width - width) / 2), Math.round(r.y + (r.height - height) / 2), width, height);
};
/** The talk window of the game, with a picture of Studio for the face: trying a talk shows what players see. */
export function uiStudioTalk(options: { readonly model: UiDialogueModel; readonly face: UiStudioPictureSource; readonly onChoose: (id: string) => void; readonly onClose: () => void; readonly size?: { readonly width: number; readonly height: number } }): UiDialogueElement {
  return uiDialogue({ model: options.model, wrapChoices: true, choose: options.onChoose, onClose: options.onClose, portrait: portrait(options.face), ...(options.size ? { width: options.size.width, layout: { width: uiFixed(options.size.width), height: uiFixed(options.size.height) } } : {}) });
}

export interface UiStudioTalkAnswer { readonly id: string; readonly label: string; readonly tone?: 'success' | 'danger'; readonly mark?: LoadedAsset; /** Stands at its end: what one should know of it without opening it. */ readonly note?: string; readonly chosen?: boolean; readonly onPress: () => void }
/** The same window, to write in: the words are a field, and a press on an answer opens it beside the window. Everything
 * stands where players see it. */
export function uiStudioTalkSheet(options: { readonly id: string; readonly speaker: string; readonly face: UiStudioPictureSource; readonly words: UiElement; readonly answers: readonly UiStudioTalkAnswer[]; readonly more?: UiElement; readonly width: number; readonly height: number }): UiElement {
  return uiWindow({ id: options.id, title: options.speaker, frame: 'letter', layout: { direction: 'column', gap: 8, width: uiFixed(options.width), height: uiFixed(options.height) }, children: [
    uiFlex({ direction: 'row', width: 'grow', gap: 8, align: 'start', shrink: 0 }, [uiPortraitWell({ label: options.speaker, paint: portrait(options.face) }), options.words]),
    uiScrollArea({ width: 'grow', height: 'grow', gap: 2 }, options.answers.map((answer, index) => uiChoiceButton({ id: `${options.id}.answer.${answer.id}`, index: index + 1, label: answer.label, ...(answer.tone ? { tone: answer.tone } : {}), ...(answer.mark ? { mark: answer.mark } : {}), ...(answer.note ? { note: answer.note } : {}), ...(answer.chosen ? { chosen: true } : {}), onPress: answer.onPress, layout: { width: 'grow', height: uiFixed(20) } }))),
    ...(options.more ? [options.more] : [])] });
}
