import type { LoadedAsset } from '../../assets.js';
import type { UiRect } from '../../geometry.js';
import type { UiTextLinkTarget } from '../../design-system/rich-text.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import type { UiTone } from '../tokens.js';
import { uiWindow } from './window.js';
import { uiChoiceButton, uiChoiceFits, uiPortraitWell } from './social.js';
import { uiSlot } from './inventory.js';
import { uiFlex } from './layout.js';
import { uiRichText, uiText } from './text.js';
import { uiTooltip } from './tooltip.js';
export interface UiDialogueChoice {
    readonly id: string;
    readonly label: string;
    readonly tone?: UiTone;
    readonly marker?: LoadedAsset;
    readonly completed?: boolean;
    readonly tooltip?: string | null;
    /** Stands at its right end: why it cannot be given yet, or that it cannot be changed later. */
    readonly note?: string;
    readonly disabled?: boolean;
}
/** How much of the time to answer is left, from 0 to 1, and whether it is nearly over. */
export interface UiDialogueTime {
    readonly left: number;
    readonly hurry: boolean;
}
export interface UiDialogueModel {
    readonly id: string;
    readonly speaker: string;
    /** What the talk is about, when it is with nobody: this item stands in its slot where a face would be. */
    readonly item?: string;
    readonly standing?: string;
    readonly body: string;
    readonly choices: readonly UiDialogueChoice[];
    /** Absent: the question waits, and no line shows. */
    readonly time?: UiDialogueTime;
}
export interface UiDialogueOptions {
    readonly model: UiDialogueModel;
    /** Live NPCs reveal speech on frame updates. Static previews show the complete node. */
    readonly touch?: boolean;
    /** Show every reply in full in narrow previews and on touchscreens. */
    readonly wrapChoices?: boolean;
    readonly typewriter?: boolean;
    /** How wide the talk is, where it does not choose for itself. */
    readonly width?: number;
    readonly choose: (id: string) => void;
    readonly onClose: () => void;
    readonly onLink?: (target: UiTextLinkTarget) => void;
    readonly portrait?: (context: CanvasRenderingContext2D, bounds: UiRect) => void;
    readonly artwork?: Readonly<Record<string, LoadedAsset>>;
    readonly layout?: UiStyle;
}
export interface UiDialogueElement extends UiElement {
    updateDialogue(model: UiDialogueModel): void;
    handleDialogueKey(code: string): boolean;
    finishSpeech(): boolean;
}
const CHOICE_TONES: Partial<Record<UiTone, 'primary' | 'success' | 'danger'>> = { success: 'success', danger: 'danger' };
/** A cord of ink in a groove of the paper, that gets shorter towards the left (wiki `Decisions/Quest-D2 Silence Is Its Own
 * Answer`). It stands in the gap between the speech and the answers, so they do not move when there is one. */
const TIME_LINE = { groove: '#e2cba4', edge: '#c4a582', outline: '#38191f', calm: ['#a05e3e', '#7a3f2c'], hurry: ['#c9644f', '#a63d3c'] } as const;
export function dialogueTimeLine(): UiElement {
    return new UiElement({ id: 'dialogue.time', kind: 'meter', label: '', props: { width: 0, hurry: false }, style: { width: 'grow', height: uiFixed(4), shrink: 0 },
        paint(element, { context }) {
            const { x, y, width } = element.rect, full = Number(element.props['width']);
            if (element.label === '') return;
            const row = (top: number, from: number, length: number, height: number, colour: string) => { context.fillStyle = colour; context.fillRect(x + from, y + top, length, height); };
            row(0, 0, width, 1, TIME_LINE.edge); row(1, 0, width, 2, TIME_LINE.groove);
            if (full < 2) return;
            const [light, dark] = element.props['hurry'] === true ? TIME_LINE.hurry : TIME_LINE.calm;
            row(0, 0, full, 4, TIME_LINE.outline); row(1, 1, full - 2, 1, light); row(2, 1, full - 2, 1, dark);
        } });
}
export function updateDialogueTime(clock: UiElement, time?: UiDialogueTime): void {
    const width = time === undefined ? 0 : Math.round(clock.rect.width * Math.max(0, Math.min(1, time.left))), hurry = time?.hurry === true, label = time === undefined ? '' : 'Time to answer';
    // It is painted again only when it is a pixel shorter.
    if (clock.label !== label || clock.props['width'] !== width || clock.props['hurry'] !== hurry) clock.setProps({ label, width, hurry }, false);
}
/** Approved dialogue window: the speaker's name on the ribbon, their portrait in a framed well beside the
 * speech, and numbered choice buttons below. The current node owns choice identity; ordinary snapshots
 * retain the window's scroll and controls. */
export function uiDialogue(options: UiDialogueOptions): UiDialogueElement {
    let model = options.model, choiceKey = '', speechKey = '';
    let started = 0, glyphCount = 0, visible = 0;
    const mark = uiText('', { id: 'dialogue.standing', role: 'header', wrap: true, layout: { width: 'grow' } });
    const speech = uiFlex({ width: 'grow' });
    const words = uiFlex({ direction: 'column', gap: 4, width: 'grow', grow: 1, basis: uiFixed(160) }, [mark, speech]);
    const height = uiFixed(options.touch ? 32 : 20);
    const wrap = options.wrapChoices ?? options.touch ?? false;
    const rowLayout: UiStyle = { width: 'grow', shrink: 0, ...(wrap ? { minHeight: height } : { height }) };
    const choices = uiFlex({ width: 'grow', gap: options.touch ? 4 : 2, shrink: 0 });
    // Dialogue is a conversation, not a menu (owner item 10): the speech and the numbered replies keep their
    // authored case inside the caps window.
    const clock = dialogueTimeLine();
    const face = uiFlex({ shrink: 0 });
    let faceKey: string | undefined;
    const updateFace = () => {
        const key = model.item ?? '';
        if (key === faceKey) return;
        faceKey = key;
        for (const child of [...face.children]) child.dispose();
        if (model.item !== undefined) {
            const slot = uiSlot({ label: model.speaker, stack: { itemKind: model.item, quantity: 1 }, ...(options.artwork ? { artwork: options.artwork } : {}) });
            slot.focusable = false; slot.pointerMode = 'passthrough';
            face.append(slot);
        } else if (options.portrait) face.append(uiPortraitWell({ label: model.speaker, paint: options.portrait }));
        face.setStyle({ display: face.children.length > 0 ? 'flex' : 'none' });
    };
    const body = uiFlex({ direction: 'column', gap: 2, width: uiFixed(options.width ?? (options.typewriter ? 424 : 320)), maxWidth: { mode: 'percent', fraction: 1 } }, [
        uiFlex({ direction: 'row', width: 'grow', gap: 8, align: 'start', shrink: 0 }, [
            face, words,
        ]), clock, choices,
    ]);
    const frame = uiWindow({ id: 'game.dialogue', title: model.speaker, frame: 'letter', onClose: options.onClose, layout: { direction: 'column', ...options.layout }, children: [body] });
    const scroll = frame.children[0]!;
    const choose = (id: string) => { if (model.choices.some(choice => choice.id === id && !choice.disabled))
        options.choose(id); };
    const finishSpeech = () => {
        if (visible >= glyphCount) return false;
        visible = glyphCount;
        speech.children[0]?.setProps({ visibleGlyphs: undefined }, false);
        updateDialogue(model);
        return true;
    };
    const updateDialogue = (next: UiDialogueModel) => {
        const scopeChanged = next.id !== model.id;
        model = next;
        frame.setWindowTitle(model.speaker);
        updateFace();
        const standing = model.standing ?? '';
        if (mark.label !== standing || mark.style.display === undefined) {
            mark.label = standing;
            mark.setProps({ text: standing });
            mark.setStyle({ display: standing ? 'flex' : 'none' });
        }
        if (scopeChanged) {
            scroll.scroll.y = 0; scroll.scroll.x = 0;
        }
        if (scopeChanged || speechKey !== next.body || !speech.children.length) {
            speechKey = next.body;
            for (const child of [...speech.children])
                child.dispose();
            const line = uiRichText(next.body, { id: 'dialogue.speech', wrap: true, onLink: options.onLink, linkPadding: options.touch ? 8 : 0, layout: { width: 'grow' } });
            speech.append(line);
            started = performance.now();
            glyphCount = options.typewriter ? Array.from(line.label.replace(/\s/gu, '')).length : 0;
            visible = 0;
        }
        if (visible < glyphCount) {
            const count = Math.min(glyphCount, 1 + Math.floor((performance.now() - started) / 28));
            if (count !== visible) {
                visible = count;
                speech.children[0]!.setProps({ visibleGlyphs: visible < glyphCount ? visible : undefined }, false);
            }
        }
        updateDialogueTime(clock, next.time);
        const typing = visible < glyphCount;
        const nextKey = typing ? 'typing:' + next.id : JSON.stringify([next.id, next.choices.map(choice => [choice.id, choice.label, choice.tone, choice.marker?.name, choice.completed, choice.tooltip, choice.note, choice.disabled])]);
        if (nextKey === choiceKey)
            return;
        choiceKey = nextKey;
        // Retire old choice captures together with their old identity/conditions.
        for (const child of [...choices.children])
            child.dispose();
        if (typing || !next.choices.length) {
            choices.append(uiChoiceButton({
                id: typing ? 'dialogue.reveal' : 'dialogue.end',
                label: typing ? (options.touch ? 'Show full text' : 'Show full text  [Enter]') : 'End conversation',
                onPress: typing ? finishSpeech : options.onClose, wrap, layout: rowLayout,
            }));
            return;
        }
        for (const [index, choice] of next.choices.entries()) {
            // A choice with a note may need a second line for it.
            const tall = wrap || choice.note !== undefined, layout: UiStyle = tall ? { width: 'grow', shrink: 0, minHeight: height } : rowLayout;
            const mark = choice.completed ? 'check' as const : choice.marker;
            const button = uiChoiceButton({ id: `dialogue:${choice.id}`, index: index + 1, mark, label: choice.label, disabled: choice.disabled, tone: CHOICE_TONES[choice.tone ?? 'primary'] ?? 'primary', onPress: () => choose(choice.id), wrap: tall, layout, ...(choice.note === undefined ? {} : { note: choice.note }) });
            if (choice.note === undefined) button.label = choice.label;
            if (options.touch) {
                choices.append(button);
                if (choice.tooltip)
                    choices.append(uiText(choice.tooltip, { wrap: true, layout: { width: 'grow', shrink: 0 } }));
                continue;
            }
            // The hint lies over the next answer, so it only says what the row itself does not.
            const said = (): boolean => tall || button.rect.width === 0 || uiChoiceFits(choice.label, button.rect.width, mark !== undefined);
            choices.append(uiTooltip(() => [said() ? null : choice.label, choice.tooltip].filter(Boolean).join('\n'), button, layout));
        }
    };
    const handleDialogueKey = (code: string) => {
        if (code === 'Escape') {
            options.onClose();
            return true;
        }
        if (code === 'Enter' || code === ' ' || code === 'Space') {
            if (finishSpeech()) return true;
            if (!model.choices.length) options.onClose();
            else if (model.choices.length === 1) choose(model.choices[0]!.id);
            else return false;
            return true;
        }
        const match = /^(?:Digit|Numpad)?([1-9])$/.exec(code);
        if (!match) return false;
        if (visible < glyphCount) return true;
        const choice = model.choices[Number(match[1]) - 1];
        if (choice) choose(choice.id);
        return true;
    };
    updateDialogue(model);
    return Object.assign(frame, { updateDialogue, handleDialogueKey, finishSpeech });
}
