import type { ContentDefinitionRow, DialogueContentDefinition } from '@orchard/sim';
import type { loadUiKitArt } from '@orchard/ui/game';

/** Type-only contract between the game renderer and independently delivered tools. */
export interface EmbeddedTool {
  readonly input: HTMLTextAreaElement;
  back(): void;
  key(event: KeyboardEvent): boolean;
  pointer(type: 'down' | 'up' | 'move' | 'cancel', event: PointerEvent): void;
  wheel(event: WheelEvent): void;
  draw(context: CanvasRenderingContext2D, width: number, height: number, uiScale: number): void;
  dispose(): void;
}

export interface TalkHost {
  readonly art: Awaited<ReturnType<typeof loadUiKitArt>>;
  readonly canvas: HTMLCanvasElement;
  readonly head: { revision: bigint; contentHash: string; engineVersion: number };
  readonly rows: readonly ContentDefinitionRow[];
  readonly people: readonly { name: string; dialogue: string }[];
  dialogueAt(event: PointerEvent): string | undefined;
  publish(request: {
    packId: 'live'; expectedRevision: bigint; clientMutationId: string; note: string; upserts: string; deletes: string;
  }): Promise<void>;
  live(): { revision: bigint; dialogues: ReadonlyMap<string, DialogueContentDefinition> } | null;
  back(): void;
}
