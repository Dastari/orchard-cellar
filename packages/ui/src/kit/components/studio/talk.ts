import type { UiElement } from '../../runtime/element.js';
import { drawArt } from '../../../art-density.js';
import { uiDialogue, type UiDialogueModel } from '../dialogue.js';
import { studioPicture, type UiStudioPictureSource } from './picture.js';

/** The talk window of the game, with a picture of Studio for the face: trying a talk shows what players see. */
export function uiStudioTalk(options: { readonly model: UiDialogueModel; readonly face: UiStudioPictureSource; readonly onChoose: (id: string) => void; readonly onClose: () => void }): UiElement {
  return uiDialogue({ model: options.model, wrapChoices: true, choose: options.onChoose, onClose: options.onClose, portrait: (context, r) => {
    const picture = studioPicture(options.face); if (!picture || !('image' in picture)) return;
    // Head and shoulders, as large as the well lets them be.
    const { image, frame, density = 1 } = picture, scale = Math.max(1, Math.floor(Math.min(r.width / (frame.width / density), r.height / (frame.height / density)) * 2) / 2), width = frame.width / density * scale, height = frame.height / density * scale;
    drawArt(context, image, frame.x, frame.y, frame.width, frame.height, Math.round(r.x + (r.width - width) / 2), Math.round(r.y + (r.height - height) / 2), width, height);
  } });
}
