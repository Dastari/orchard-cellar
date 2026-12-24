import type { ContentDefinitionRow, ContentRegistry, DialogueContentDefinition } from '@orchard/sim';
import type { loadUiKitArt } from '@orchard/ui/game';

/** Type-only contract between the game renderer and independently delivered tools. */
export interface EmbeddedTool {
  readonly input: HTMLTextAreaElement;
  back(): void;
  key(event: KeyboardEvent): boolean;
  keyUp?(event: KeyboardEvent): void;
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

/** The game supplies its current socket. The engine never imports the bindings or opens one. */
export interface MapHost<Connection> extends Pick<TalkHost, 'canvas' | 'art' | 'back'> {
  readonly connection: Connection;
  readonly role: 'admin' | 'owner';
  readonly registry: ContentRegistry;
  readonly hash: string;
  readonly zoom: number;
  readonly at: { tileX: number; tileY: number };
  current(): boolean;
}
