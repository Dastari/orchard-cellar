import { CanvasTextEditor } from '@orchard/ui/studio';

/** The draft is read and checked as a whole, so it hears of typing when the hand rests. */
const REST = 300;
interface Field { readonly editor: CanvasTextEditor; take: (value: string) => void; timer: ReturnType<typeof setTimeout> | null }
/** Fields over a draft. A field keeps what is being typed in it; when nobody types it says what the draft says. */
export class DraftFields {
  readonly #fields = new Map<string, Field>();
  field(key: string, value: string, take: (value: string) => void, options: { readonly most?: number; readonly lines?: boolean } = {}): CanvasTextEditor {
    const known = this.#fields.get(key);
    if (known) { known.take = take; const { focused, value: typed } = known.editor.snapshot(); if (!focused && known.timer === null && typed !== value) known.editor.setValue(value); return known.editor; }
    let ready = false; const made: Field = { take, timer: null, editor: new CanvasTextEditor({ value, maxLength: options.most ?? 48, ...(options.lines ? { multiline: true } : {}), onChange: ({ focused }) => {
      if (!ready || !focused) return; if (made.timer !== null) clearTimeout(made.timer); made.timer = setTimeout(() => { this.#tell(made); }, REST);
    } }) };
    ready = true; this.#fields.set(key, made); return made.editor;
  }
  /** Before anything else is done with the draft it hears what was typed last. */
  settle(): void { for (const field of this.#fields.values()) if (field.timer !== null) this.#tell(field); }
  #tell(field: Field): void { if (field.timer !== null) clearTimeout(field.timer); field.timer = null; field.take(field.editor.snapshot().value); }
}
