import type { QuestConditionContent } from './quest-definition.js';
import { questShownTexts, type QuestShownFigure } from './quest-shown.js';

/**
 * A scene that only its player sees. Design: wiki `Roadmap/Private Scenes`, "Behind a curtain".
 *
 * It plays in the shared world, step by step. The world says which step runs and when it began; the game draws what
 * happens in it. A scene leaves the world one step at a time, so nobody can read ahead.
 */
export type QuestSceneMove =
  | { readonly kind: 'show' | 'hide'; readonly who: string }
  /** They are there when the step ends. */
  | { readonly kind: 'walk'; readonly who: string; readonly tileX: number; readonly tileY: number }
  | { readonly kind: 'turn'; readonly who: string; readonly facing: 'up' | 'down' | 'left' | 'right' }
  /** A lamp goes out, a chest stands open. */
  | { readonly kind: 'set'; readonly who: string; readonly lit?: boolean; readonly open?: boolean }
  | { readonly kind: 'say'; readonly who: string; readonly body: string }
  /** How bright it is for this player, in parts of a hundred of the light the world has. It is reached when the step ends. */
  | { readonly kind: 'light'; readonly level: number }
  /** A door of light. It stands from the step that opens it to the step that shuts it. */
  | { readonly kind: 'door'; readonly id: string; readonly open: true; readonly tileX: number; readonly tileY: number }
  | { readonly kind: 'door'; readonly id: string; readonly open: false }
  | { readonly kind: 'sound'; readonly sound: string }
  /** The whole picture of this player goes away, and comes back with `on: false` the same way. Behind it a place, an hour or people can change. */
  | { readonly kind: 'cover'; readonly on: true; readonly way: QuestSceneCoverWay; readonly colour: 'black' | 'white'; /** Who an iris closes round. */ readonly round?: string }
  | { readonly kind: 'cover'; readonly on: false }
  /** Something that lies over the picture until its level is 0 again, in parts of a hundred. It is reached when the step ends. */
  | { readonly kind: 'look'; readonly look: QuestSceneLookKind; readonly level: number }
  /** One soft light over all. */
  | { readonly kind: 'flash' }
  /** Words in the middle of the picture for as long as the step lasts, such as how much time has passed. */
  | { readonly kind: 'words'; readonly body: string }
  /** The picture goes to somebody or to a place, and nearer: 100 is as near as it was, 200 twice as near. It comes back to the player with `back`. */
  | { readonly kind: 'camera'; readonly to: string; readonly near: number }
  | { readonly kind: 'camera'; readonly tileX: number; readonly tileY: number; readonly near: number }
  | { readonly kind: 'camera'; readonly back: true }
  /** The player stands still and nothing can hurt them. */
  | { readonly kind: 'hold'; readonly on: boolean };
export type QuestSceneCoverWay = 'fade' | 'iris' | 'wipe';
export const QUEST_SCENE_LOOKS = ['bars', 'edges', 'cold', 'sepia', 'faded', 'blur', 'shake'] as const;
export type QuestSceneLookKind = typeof QUEST_SCENE_LOOKS[number];
export interface QuestSceneAnswer {
  readonly id: string;
  readonly label: string;
  /** The step that follows. Left out: the next one. */
  readonly to?: string;
}
/**
 * A question. The length of its step is the time there is to answer. To say nothing is a way of its own (wiki
 * `Decisions/Quest-D2 Silence Is Its Own Answer`): no written answer is ever chosen for the player.
 */
export interface QuestSceneAsk {
  readonly who: string;
  readonly body: string;
  readonly answers: readonly QuestSceneAnswer[];
  /** Where silence leads. The check refuses a question without it. */
  readonly silence?: { readonly to: string };
}
export interface QuestSceneStep {
  /** Only a step that something leads to needs a name. */
  readonly id?: string;
  readonly ticks: number;
  readonly does: readonly QuestSceneMove[];
  readonly ask?: QuestSceneAsk;
  /** After a lost connection or a walk away the scene goes on from here. */
  readonly mark?: true;
  /** The step that follows. Left out: the next one. `null`: the scene is over. */
  readonly next?: string | null;
  /** For a step that ends the scene: what a way of the stage listens for (`scene` in its trigger). Everybody can read it, so it tells nothing. */
  readonly ends?: string;
}
export interface QuestScene {
  readonly spaceId: number;
  readonly tileX: number;
  readonly tileY: number;
  /** It begins when the player comes this near and is free. */
  readonly withinTiles: number;
  /** It only begins while all of this is so, such as at night. */
  readonly when?: readonly QuestConditionContent[];
  /** Everybody and everything that can appear. Nobody is there before a step shows them. */
  readonly cast: readonly QuestShownFigure[];
  readonly steps: readonly QuestSceneStep[];
}

/** While a quest is sealed a mark stands in the place of the whole scene. */
export type QuestSceneWritten = QuestScene | string;

/** Everything in a scene that is read by the player. */
export const questSceneTexts = ({ cast, steps }: QuestScene): readonly string[] => [...questShownTexts(cast), ...steps.flatMap(({ does, ask }) => [
  ...does.flatMap((move) => move.kind === 'say' || move.kind === 'words' ? [move.body] : []), ...(ask === undefined ? [] : [ask.body, ...ask.answers.map(({ label }) => label)]),
])];

/** First values, from the wiki page. */
export const QUEST_SCENE_LIMITS = Object.freeze({ steps: 60, cast: 12, ticksWithoutQuestion: 90 * 20, holdTicksWithoutQuestion: 30 * 20, awayTiles: 14, forgottenAfterTicks: 10 * 60 * 20 });
