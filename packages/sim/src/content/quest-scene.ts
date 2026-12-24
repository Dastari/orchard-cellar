import type { QuestShownFigure } from './quest-shown.js';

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
  | { readonly kind: 'sound'; readonly sound: string };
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
}
export interface QuestScene {
  readonly spaceId: number;
  readonly tileX: number;
  readonly tileY: number;
  /** It begins when the player comes this near and is free. */
  readonly withinTiles: number;
  /** Everybody and everything that can appear. Nobody is there before a step shows them. */
  readonly cast: readonly QuestShownFigure[];
  readonly steps: readonly QuestSceneStep[];
}

/** First values, from the wiki page. */
export const QUEST_SCENE_LIMITS = Object.freeze({ steps: 60, cast: 12, ticksWithoutQuestion: 90 * 20, awayTiles: 14, forgottenAfterTicks: 10 * 60 * 20 });
