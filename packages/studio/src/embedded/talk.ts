import type { DialogueContentDefinition } from '@orchard/sim';
import { CanvasTextEditor, UiRoot, UiTextBridge, ui, uiFixed, type UiElement } from '@orchard/ui/studio';
import { createItemsTool } from '../tools/items/model.js';
import type { TalkHost, EmbeddedTool } from '@orchard/engine/developer-mode';
import { letterOf, TalkSession, withLetter } from '../tools/paint/talk-session.js';

/** Only the greeting is editable in the private trial. It uses Studio's draft, whole-catalogue
 * validation, revision check and transport. No quest letters or browser draft storage. */
export function greetingSession(host: Pick<TalkHost, 'head' | 'rows' | 'publish'>): TalkSession {
  const model = createItemsTool({
    access: 'write', kinds: ['dialogue'],
    head: { ...host.head, packId: 'live', definitions: [], sourceRows: host.rows },
    createPublishAdapter: () => ({
      publishContentChangeSet: request => host.publish(request),
      restoreContentRevision: async () => { throw new Error('restore_unavailable'); },
    }),
  });
  return new TalkSession(model, () => undefined);
}

/** The reducer reply and the verified game catalogue may arrive in either order. */
export function greetingArrived(host: Pick<TalkHost, 'head' | 'live'>, talk: DialogueContentDefinition): boolean {
  const live = host.live();
  if (!live || live.revision <= host.head.revision) return false;
  const current = live.dialogues.get(talk.id);
  return current?.initialNodeId === talk.initialNodeId
    && letterOf(current, current.initialNodeId)?.body === letterOf(talk, talk.initialNodeId)?.body;
}

export function openTalk(host: TalkHost): EmbeddedTool {
  const session = greetingSession(host);
  const root = new UiRoot({ art: host.art, scale: 1 });
  const bridge = new UiTextBridge(host.canvas, () => root.focus.current, event => root.key(event),
    element => {
      const box = host.canvas.getBoundingClientRect(), r = element.rect;
      return { x: box.x + r.x * scale, y: box.y + r.y * scale, width: r.width * scale, height: r.height * scale };
    }, () => root.invalidate());
  const people = host.people.filter(person => session.talk(person.dialogue));
  let scale = 1, page = 0, chosen = people[0], error = '', reviewing = false, sending = false;
  let waiting: DialogueContentDefinition | null = null, disposed = false, until = 0;
  const original = (id: string) => session.model.snapshot().diffs.find(diff => diff.id === id)?.before;
  const talk = () => session.talk(chosen?.dialogue);
  const greeting = () => { const current = talk(); return current ? letterOf(current, current.initialNodeId)?.body ?? '' : ''; };
  const words = new CanvasTextEditor({ value: greeting(), multiline: true, maxLength: 600 });
  const wide = { width: 'grow' } as const;
  const button = (label: string, onPress: () => void, disabled = false) =>
    ui.button({ label, onPress, disabled, size: 'md', layout: wide });
  function updateWords() { words.setValue(greeting()); reviewing = false; error = ''; refresh(); }
  function review() {
    const current = talk(), body = words.snapshot().value;
    if (!current || !body.trim()) { error = 'Write a greeting first.'; refresh(); return; }
    if (body !== greeting() && !session.change('greeting', [withLetter(current, current.initialNodeId, { body })])) {
      error = 'Check the greeting and try again.'; refresh(); return;
    }
    const state = session.model.snapshot();
    reviewing = state.canPublish;
    error = reviewing ? '' : state.dirty ? 'The draft did not pass the checks.' : 'The greeting has not changed.';
    refresh();
  }
  async function publish() {
    const current = talk();
    if (!current || sending || !reviewing) return;
    sending = true; error = ''; refresh();
    try {
      await session.model.publish('talk.' + crypto.randomUUID(), 'Change a greeting');
      if (disposed) return;
      waiting = current; until = performance.now() + 15000;
    } catch {
      sending = false;
      error = 'The world refused this change. Check access and the live version.';
      refresh();
    }
  }
  function panel(): UiElement {
    const current = talk(), before = current && original(current.id);
    const children = !current ? [ui.text('No one nearby has a talk.')] : sending
      ? [ui.heading('Publishing'), ui.text('Waiting for the game to receive the new words.', { wrap: true, layout: wide })]
      : reviewing && before?.kind === 'dialogue' ? [
        ui.heading('Before'), ui.text(letterOf(before, before.initialNodeId)?.body ?? '', { wrap: true, layout: wide }),
        ui.heading('After'), ui.text(greeting(), { wrap: true, layout: wide }),
        ui.fact({ name: 'Checks', value: 'Passed', icon: 'check', tone: 'good' }),
        ui.button({ id: 'embedded.publish', label: 'Publish and return', tone: 'success', size: 'lg', layout: wide, onPress: () => { void publish(); } }),
        button('Keep editing', () => { reviewing = false; refresh(); }),
      ] : [
        ui.heading('First words'),
        ui.textArea({ id: 'embedded.words', label: 'Greeting', editor: words, rows: 5, layout: wide }),
        button('Check and compare', review),
        ui.flex({ direction: 'row', gap: 4, width: 'grow' }, [
          button('Undo', () => { session.undo(); updateWords(); }, !session.undoName),
          button('Redo', () => { session.redo(); updateWords(); }, !session.redoName),
        ]),
      ];
    if (error) children.push(ui.text(error, { wrap: true, layout: wide }));
    return ui.window({ title: chosen?.name ?? 'Talk', frame: 'letter', layout: { width: uiFixed(196), gap: 6 },
      children: [ui.scrollArea({ width: 'grow', height: uiFixed(Math.max(96, Math.min(220, root.viewport.height - 110))) }, [
        ui.flex({ width: 'grow', gap: 6 }, children),
      ])] });
  }
  function choose(person: typeof chosen) {
    if (!person || chosen === person || sending) return;
    if (words.snapshot().value !== greeting() || session.changes.length) {
      error = 'Finish this greeting or undo the change first.'; refresh(); return;
    }
    chosen = person;
    page = Math.floor(people.indexOf(person) / 5) * 5;
    updateWords();
  }
  function refresh() {
    if (disposed) return;
    const { studio } = ui;
    const jobs = people.slice(page, page + 5).map(person => studio.job({
      label: person.name, chosen: chosen === person, picture: { icon: 'list' }, disabled: sending,
      onPress: () => choose(person),
    }));
    root.tree.replaceChildren([ui.flex({ width: 'grow', height: 'grow' }, [
      studio.band({ edge: 'top', layout: { width: 'grow', height: uiFixed(26), gap: 6, padding: 4 }, children: [
        studio.word({ label: 'Back to game   F4', picture: { glyph: 'home' }, disabled: sending, onPress: back }),
        studio.gap({ tall: 14 }), studio.word({ label: 'Talk', chosen: true }), ui.spacer(),
        studio.word({ label: 'Private trial' }),
      ] }),
      ui.flex({ direction: 'row', width: 'grow', height: 'grow', align: 'center' }, [
        studio.band({ edge: 'left', layout: { width: uiFixed(100), height: 'grow', padding: 6, gap: 4 }, children: [
          ui.heading('Nearby'), ...jobs,
          ...(people.length > 5 ? [button('More', () => { page = page + 5 < people.length ? page + 5 : 0; refresh(); })] : []),
        ] }),
        ui.spacer(), panel(), ui.flex({ width: uiFixed(8) }),
      ]),
    ])]);
    bridge.sync();
  }
  function back() { if (!sending) host.back(); }
  return {
    back,
    input: bridge.input,
    key: (event: KeyboardEvent) => root.key(event),
    pointer(type: 'down' | 'up' | 'move' | 'cancel', event: PointerEvent) {
      const box = host.canvas.getBoundingClientRect();
      const point = { x: (event.clientX - box.x) / scale, y: (event.clientY - box.y) / scale };
      const consumed = root.pointer({ type, point,
        pointerId: event.pointerId, pointerType: event.pointerType, button: event.button, isPrimary: event.isPrimary });
      if (!consumed && type === 'down' && event.button === 0) {
        const id = host.dialogueAt(event);
        choose(people.find(person => person.dialogue === id));
      }
      bridge.sync();
    },
    wheel(event) {
      const box = host.canvas.getBoundingClientRect();
      root.wheel({ point: { x: (event.clientX - box.x) / scale, y: (event.clientY - box.y) / scale },
        deltaX: event.deltaX / scale, deltaY: event.deltaY / scale });
    },
    draw(context: CanvasRenderingContext2D, width: number, height: number, uiScale: number) {
      if (waiting) {
        if (greetingArrived(host, waiting)) { waiting = null; host.back(); return; }
        if (performance.now() >= until) {
          waiting = null; sending = false; reviewing = false;
          error = 'Published, but the game has not confirmed the words. Check the live talk.'; refresh();
        }
      }
      if (scale !== uiScale || root.viewport.width !== Math.floor(width) || root.viewport.height !== Math.floor(height)) {
        scale = uiScale; root.resize(width, height); refresh();
      }
      root.drawInContext(context); bridge.sync();
    },
    dispose() { disposed = true; bridge.dispose(); root.dispose(); },
  };
}
