import { CanvasTextEditor } from '@orchard/ui/studio';

/** Fields over a draft. A field keeps what is being typed in it; when nobody types it says what the draft says. */
export class DraftFields {
  readonly #editors = new Map<string, CanvasTextEditor>(); readonly #takes = new Map<string, (value: string) => void>();
  field(key: string, value: string, take: (value: string) => void, options: { readonly most?: number; readonly lines?: boolean } = {}): CanvasTextEditor {
    let made = this.#editors.get(key);
    if (!made) { let ready = false; made = new CanvasTextEditor({ value, maxLength: options.most ?? 48, ...(options.lines ? { multiline: true } : {}), onChange: ({ value: next, focused }) => { if (ready && focused) this.#takes.get(key)?.(next); } }); ready = true; this.#editors.set(key, made); }
    if (!made.snapshot().focused && made.snapshot().value !== value) made.setValue(value); this.#takes.set(key, take); return made;
  }
}
