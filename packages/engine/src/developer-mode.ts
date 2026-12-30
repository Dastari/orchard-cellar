import type { ContentDefinitionRow, ContentRegistry, DialogueContentDefinition } from '@orchard/sim';
import type { loadUiKitArt } from '@orchard/ui/game';

/** The page that is open and what can be pressed on it, in pixels of the canvas. */
export interface DeveloperLook {
  readonly page: string; readonly settled: boolean;
  readonly parts: readonly { readonly id: string; readonly label: string; readonly x: number; readonly y: number; readonly width: number; readonly height: number }[];
}

/** Type-only contract between the game renderer and independently delivered tools. */
export interface EmbeddedTool {
  readonly input: HTMLTextAreaElement;
  back(): void;
  key(event: KeyboardEvent): boolean;
  keyUp?(event: KeyboardEvent): void;
  pointer(type: 'down' | 'up' | 'move' | 'cancel', event: PointerEvent): void;
  wheel(event: WheelEvent): void;
  /** False when the canvas already shows the exact frame for this size and timestamp. */
  needsDraw?(width: number, height: number, uiScale: number, now?: number): boolean;
  draw(context: CanvasRenderingContext2D, width: number, height: number, uiScale: number, now?: number): void;
  /** What stands on the page, for tests and for somebody who measures it. */
  look?(): DeveloperLook;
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
  /** Shows a draft on the screen of whoever wrote it, and lets them play on. False: it cannot be read. */
  tryContent?(draft: { readonly upserts: readonly ContentDefinitionRow[]; readonly deletes: readonly string[] }): boolean;
}
