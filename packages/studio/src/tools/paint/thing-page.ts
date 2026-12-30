import { objectBounds, type FootBox, type MapPrefabDocumentV2, type ObjectBounds } from '@orchard/sim';
import { ui, uiFixed, UI_STUDIO_JOBS, UI_STUDIO_SHELF, type UiElement, type UiPoint, type UiRect } from '@orchard/ui/studio';
import { drawnFootprint, drawnHeight, heightTops, ThingWalk, type ThingPicture } from '../map/thing-walk.js';
import type { StudioFrameApp } from './app.js';
import { faultWords, Footprints, gripAt, objectBoundsFaults, openWay, pullBox, type BoxGrip } from './footprints.js';
import type { MapScreen } from './map-screen.js';
import { THING_KINDS, type Thing } from './things.js';

export type ThingJob = 'look' | 'feet' | 'line' | 'height' | 'under';
const JOBS = [
  ['look', 'Look', 'search', 'Left: people went as far as they can.', 'Right: red blocks, blue is free but covered.'], ['feet', 'Footprint', 'box', 'Pull at the red boxes.', 'Only the ground it stands on blocks.'],
  ['line', 'Foot line', 'minus', 'Pull the yellow line.', 'Whoever stands above it is behind the thing.'], ['height', 'Height', 'up', 'Pull the white line.', 'Height covers. It never blocks.'], ['under', 'Overhead', 'down', 'Pull at the green boxes.', 'An arch or a balcony: people walk below it.'],
] as const satisfies readonly (readonly [ThingJob, string, string, string, string])[];
const BOARD = 196, wide = { width: 'grow' } as const;

/** One thing by itself: what it blocks, what it covers, and what lies over people, to look at and to change by hand. */
export class ThingPage {
  job: ThingJob = 'look'; box = 0; copied = false; readonly footprints: Footprints; readonly #walk = new ThingWalk(); #plan: UiRect | null = null;
  #held: { readonly from: UiPoint; readonly shape: ObjectBounds; readonly grip: BoxGrip | null; readonly pull: number } | null = null; #pulls = 0;
  constructor(readonly map: MapScreen, public thing: Thing) { this.footprints = new Footprints(map.drafts, () => { this.copied = false; map.app.refresh(); }); }
  get app(): StudioFrameApp { return this.map.app; }
  get asset(): string { return this.thing.prefab.placements.at(-1)!.assetName; }
  get shape(): ObjectBounds { return this.footprints.of(this.asset); }
  open(thing: Thing): void { this.thing = thing; this.box = 0; this.app.refresh(); }
  picture(): ThingPicture | null { const { pictures } = this.app, prefab: MapPrefabDocumentV2 = { ...this.thing.prefab, placements: this.thing.prefab.placements.slice(-1) }, shown = pictures.prefab(prefab), asset = pictures.asset(this.asset); return shown && asset ? { image: shown.image, frame: shown.frame, anchor: asset.anchor } : null; }
  #boxes(): readonly FootBox[] { return (this.job === 'under' ? this.shape.under : this.shape.feet) ?? []; }
  #change(name: string, change: Partial<ObjectBounds>, pull: number | null = null): void { const next: Record<string, unknown> = { ...this.shape, ...change }; for (const key of Object.keys(next)) if (next[key] === undefined || key === 'under' && (next[key] as readonly unknown[]).length === 0) delete next[key]; this.footprints.change(this.asset, name, next as unknown as ObjectBounds, pull); }
  #setBoxes(boxes: readonly FootBox[], pull: number | null = null): void { this.#change(this.job === 'under' ? 'what is over people' : 'the footprint', this.job === 'under' ? { under: boxes } : { feet: boxes }, pull); }

  key(event: KeyboardEvent): boolean {
    const key = event.key.toLowerCase(); if (event.ctrlKey || event.metaKey) { if (key !== 'z' && key !== 'y') return false; if (key === 'y' || event.shiftKey) this.footprints.redo(); else this.footprints.undo(); return true; }
    if (event.key === 'Escape') { this.map.closeThing(); return true; } if (/^[1-5]$/u.test(key)) { this.#open(JOBS[Number(key) - 1]![0]); return true; }
    const step = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, readonly [number, number]>)[event.key]; if (!step || this.job === 'look') return false;
    const [dx, dy] = step, boxes = this.#boxes(); if (this.job === 'line') this.#line(this.shape.line + dy); else if (this.job === 'height') this.#height(this.#heights()[this.box]! - dy); else if (boxes[this.box]) this.#setBoxes(boxes.map((one, index) => index === this.box ? pullBox(one, { left: false, top: false, right: event.shiftKey, bottom: event.shiftKey }, dx, dy) : one)); return true;
  }
  #open(job: ThingJob): void { this.job = job; this.box = 0; this.app.refresh(); }
  #line(line: number, pull: number | null = null): void { this.#change('the foot line', { line }, pull); }
  /** One height for the whole thing, or one for each part of it. The chosen part takes the new number. */
  #height(height: number, pull: number | null = null): void { const all = this.#heights(), next = all.map((one, index) => index === this.box ? Math.max(0, height) : one); this.#change('the height', { height: next.length > 1 ? next : next[0]! }, pull); }
  #drawn(): number { const picture = this.picture(); return picture ? drawnHeight(picture, this.shape, this.#walk.alpha(picture)) : 0; }
  #heights(): readonly number[] { const { height } = this.shape; return height === undefined ? [this.#drawn()] : typeof height === 'number' ? [height] : height; }
  /** A height that is not the drawing's: whoever is hidden would be shown too late, or somebody in the open would be. */
  #heightFault(): { readonly title: string; readonly words: string; readonly mend: (bounds: ObjectBounds) => ObjectBounds } | null {
    const { shape } = this, drawn = this.#drawn(); if (shape.height === undefined || shape.flat || shape.feet.length === 0) return null; const back = Math.min(...shape.feet.map(box => box[1])), stated = back - Math.min(...heightTops(shape, drawn)); if (Math.abs(stated - drawn) <= 4) return null;
    return { title: 'The height is not that of the drawing', words: `It says ${stated}, and the drawing rises ${drawn}.`, mend: bounds => ({ ...bounds, height: typeof shape.height === 'number' ? drawn : (shape.height as readonly number[]).map(one => one + drawn - stated) }) };
  }

  // ---------- the hand ----------
  #at(point: UiPoint): { x: number; y: number; zoom: number } | null { const picture = this.picture(), plan = this.#plan; if (!picture || !plan) return null; const look = this.#walk.look(this.#walk.room(picture, this.#held?.shape ?? this.shape), plan); return { x: (point.x - look.x) / look.zoom, y: (point.y - look.y) / look.zoom, zoom: look.zoom }; }
  /** Where a pixel of the thing lies on the screen. */
  spot(x: number, y: number): UiPoint { const look = this.#walk.look(this.#walk.room(this.picture()!, this.shape), this.#plan!); return { x: look.x + x * look.zoom, y: look.y + y * look.zoom }; }
  #press(point: UiPoint): boolean {
    const at = this.#at(point); if (!at || this.job === 'look' || point.x < this.#plan!.x) return false; const boxed = this.job === 'feet' || this.job === 'under', found = boxed ? gripAt(this.#boxes(), at.x, at.y, 9 / at.zoom, this.box) : null; if (boxed && !found) return false;
    if (found) this.box = found.index; else if (this.job === 'height') { const tops = heightTops(this.shape, this.#drawn()); this.box = tops.reduce((best, top, index) => Math.abs(top - at.y) < Math.abs(tops[best]! - at.y) ? index : best, 0); }
    this.#held = { from: { x: at.x, y: at.y }, shape: this.shape, grip: found?.grip ?? null, pull: ++this.#pulls }; if (!found) this.#drag(point); this.app.root.invalidate(); return true;
  }
  #drag(point: UiPoint): void {
    const held = this.#held, at = this.#at(point); if (!held || !at) return; const dx = Math.round(at.x - held.from.x), dy = Math.round(at.y - held.from.y);
    if (this.job === 'line') this.#line(Math.round(at.y), held.pull); else if (this.job === 'height') { const backs = this.shape.feet.length > 0 ? this.shape.feet.map(box => box[1]) : [this.shape.line]; this.#height((this.#heights().length > 1 ? backs[this.box]! : Math.min(...backs)) - Math.round(at.y), held.pull); }
    else { const boxes = (this.job === 'under' ? held.shape.under : held.shape.feet) ?? []; this.#setBoxes(boxes.map((one, index) => index === this.box ? pullBox(one, held.grip!, dx, dy) : one), held.pull); }
    this.app.root.invalidate();
  }

  // ---------- the page ----------
  page(): UiElement {
    const { app } = this, { studio } = ui, { width } = app.root.viewport, room = width - UI_STUDIO_JOBS;
    const stage = studio.stage({ id: 'thing.stage', label: this.thing.name, coordinateScale: app.root.scale, hand: { press: point => this.#press(point), drag: point => this.#drag(point), release: () => { this.#held = null; app.refresh(); }, cancel: () => { if (this.#held) this.footprints.undo(); this.#held = null; app.refresh(); } },
      render: (context, bounds) => {
        const picture = this.picture(), left = bounds.width - (BOARD + 16) * app.root.scale, half = Math.floor(left / 2), split = half > 260; if (!picture || bounds.width < 1) return; this.#walk.ground(context, bounds); this.#plan = { ...bounds, x: bounds.x + (split ? half + 2 : 0), width: split ? left - half - 2 : left };
        // Beside a narrow page only one of the two pictures has room: the one that belongs to the job.
        if (split || this.job === 'look') this.#walk.scene(context, { ...bounds, width: split ? half - 2 : left }, picture, this.shape, app.art ? this.map.session.renderer.terrainArt(app.art) : null);
        if (split || this.job !== 'look') this.#walk.plan(context, this.#plan, picture, this.shape, this.job === 'look' ? null : this.job, this.box);
      } });
    return ui.flex({ direction: 'row', width: 'grow', height: 'grow' }, [
      studio.band({ id: 'thing.jobs', edge: 'left', layout: { width: uiFixed(UI_STUDIO_JOBS), height: 'grow', padding: { left: 2, right: 6, top: 4, bottom: 4 }, gap: 2 }, children: JOBS.map(([id, name, icon]) => studio.job({ id: `thing.job.${id}`, label: name, picture: { icon }, chosen: this.job === id, onPress: () => this.#open(id) })) }),
      ui.flex({ width: 'grow', height: 'grow' }, [ui.stack({ width: 'grow', height: 'grow' }, [stage, ui.flex({ position: 'absolute', inset: { right: uiFixed(4), top: uiFixed(4) } }, [this.#board()])]), this.#shelf(room)]),
    ]);
  }
  #number(id: string, name: string, value: number, set: (value: number) => void): UiElement {
    return ui.flex({ direction: 'row', width: 'grow', align: 'center', gap: 4, shrink: 0, height: uiFixed(20) }, [ui.text(name, { layout: wide }), ui.button({ id: `thing.${id}.less`, label: '', ariaLabel: `${name}: less`, icon: 'minus', size: 'sm', onPress: () => set(value - 1) }), ui.text(String(value), { role: 'header', align: 'center', layout: { width: uiFixed(26) } }), ui.button({ id: `thing.${id}.more`, label: '', ariaLabel: `${name}: more`, icon: 'plus', size: 'sm', onPress: () => set(value + 1) })]);
  }
  #board(): UiElement {
    const { shape, asset, footprints } = this, boxes = this.#boxes(), box = boxes[this.box], mine = footprints.assets.includes(asset), many = footprints.assets.length, put = (next: FootBox) => this.#setBoxes(boxes.map((one, index) => index === this.box ? next : one)), heights = this.#heights(), wrong = this.#heightFault(), open = shape.feet.length === 0 && !objectBounds(asset), faults = open ? [] : [...objectBoundsFaults(shape).map(faultWords), ...(wrong ? [wrong] : [])];
    const all = shape.feet.length === 0 ? 'None' : `${Math.max(...shape.feet.map(one => one[2])) - Math.min(...shape.feet.map(one => one[0]))} x ${Math.max(...shape.feet.map(one => one[3])) - Math.min(...shape.feet.map(one => one[1]))}`, picture = this.picture();
    const add = (): void => { const way = openWay(shape.feet) ?? [-8, 8], first = this.job === 'feet' ? picture && drawnFootprint(picture, this.#walk.alpha(picture)) : [way[0], shape.line - 48, way[1], shape.line - 24] as const, last = box ?? first ?? [-8, -10, 8, 0]; this.box = boxes.length; this.#setBoxes([...boxes, box ? [last[0] + 6, last[1], last[2] + 6, last[3]] : last]); };
    const hand: UiElement[] = this.job === 'feet' || this.job === 'under' ? [
      ...(box ? [this.#number('wide', 'Wide', box[2] - box[0], value => put([box[0], box[1], box[0] + Math.max(1, value), box[3]])), this.#number('deep', this.job === 'feet' ? 'Deep' : 'High', box[3] - box[1], value => put([box[0], box[3] - Math.max(1, value), box[2], box[3]]))] : [ui.text(this.job === 'feet' ? 'It blocks nothing.' : 'Nothing of it is over people.', { wrap: true, layout: wide })]),
      ui.flex({ direction: 'row', gap: 4, width: 'grow', shrink: 0 }, [ui.button({ id: 'thing.box.add', label: boxes.length > 0 ? 'One more part' : 'Give it one', icon: 'plus', size: 'sm', layout: wide, onPress: add }), ...(box ? [ui.button({ id: 'thing.box.away', label: 'Away', icon: 'cross', size: 'sm', onPress: () => { this.#setBoxes(boxes.filter((_one, index) => index !== this.box)); this.box = 0; } })] : [])]) ]
      : this.job === 'line' ? [this.#number('line', 'Foot line', shape.line, value => this.#line(value)), ui.checkbox({ id: 'thing.flat', label: 'Lies flat', value: shape.flat === true, onChange: flat => this.#change('that it lies flat', { flat: flat ? true : undefined } as Partial<ObjectBounds>) })]
        : this.job === 'height' ? heights.map((height, index) => this.#number(`height${index}`, heights.length > 1 ? `Part ${index + 1}` : 'Height', height, value => { this.box = index; this.#height(value); })) : [];
    return ui.studio.pane({ id: 'thing.board', title: this.thing.name, frame: 'glass', onClose: () => this.map.closeThing(), layout: { width: uiFixed(BOARD - 16), gap: 4 }, children: [
      ui.fact({ name: 'Footprint', value: all }), ui.fact({ name: 'Height', value: String(Math.max(...heights)) }), ui.fact({ name: 'On this map', value: String(this.thing.count) }), ...hand,
      ...(this.thing.joins ? [ui.text('It joins its neighbours: a whole row has one footprint, which is not changed here.', { wrap: true, layout: wide })] : faults.length === 0 ? [ui.studio.note({ id: 'thing.good', state: 'ready', width: BOARD - 16, title: open ? 'It blocks nothing' : 'It is right', words: open ? 'Give it a footprint if people should walk round it.' : 'People stop at its foot and are drawn in the right order.' })]
        : faults.slice(0, 2).map((fault, index) => ui.studio.note({ id: `thing.fault.${index}`, state: 'needs', width: BOARD - 16, title: fault.title, words: fault.words, ...(fault.mend ? { actions: [ui.button({ id: `thing.mend.${index}`, label: 'Mend it', size: 'sm', tone: 'success', onPress: () => this.#change('a fault', fault.mend!(shape)) })] } : {}) }))),
      ...(mine ? [ui.button({ id: 'thing.back', label: objectBounds(asset) ? 'As it is in the game' : 'Forget it', icon: 'turn', size: 'sm', layout: wide, onPress: () => footprints.forget(asset) })] : []),
      ...(many > 0 ? [ui.button({ id: 'thing.copy', label: this.copied ? 'Copied' : `Copy ${many} for the game`, icon: 'check', size: 'sm', tone: 'primary', layout: wide, onPress: () => { void navigator.clipboard.writeText(footprints.lines()).then(() => { this.copied = true; this.app.refresh(); }, () => undefined); } }), ui.studio.quiet('Comes with the next game update', { layout: { height: uiFixed(12) } })] : []),
    ] });
  }
  #shelf(room: number): UiElement {
    const { app, thing } = this, { studio } = ui, [, , , first, second] = JOBS.find(([id]) => id === this.job)!, all = this.map.things().filter(one => one.kind === thing.kind), kin = all.some(one => one.prefab.id === thing.prefab.id) ? all : [thing, ...all], fit = Math.max(3, Math.floor((room - 390) / 58)), at = Math.max(0, kin.findIndex(one => one.prefab.id === thing.prefab.id)), from = Math.max(0, Math.min(kin.length - fit, at - Math.floor(fit / 2)));
    return studio.band({ id: 'thing.shelf', edge: 'bottom', layout: { width: 'grow', height: uiFixed(UI_STUDIO_SHELF), padding: { left: 6, right: 6, top: 6, bottom: 2 }, gap: 4 }, children: [
      ui.flex({ width: uiFixed(112), gap: 4, shrink: 0 }, [ui.select({ id: 'thing.kind', label: 'Kind', value: thing.kind, options: THING_KINDS.filter(kind => this.map.things().some(one => one.kind === kind.id)).map(({ id, name }) => ({ value: id, label: name })), layout: wide, onChange: kind => { const next = this.map.things().find(one => one.kind === kind); if (next) this.open(next); } }), studio.quiet(`${all.length} on this map`, { layout: { height: uiFixed(12) } })]),
      ...kin.slice(from, from + fit).map(one => studio.choice({ id: `thing.choice.${one.prefab.id}`, label: one.name, fit: 'contain', layout: { width: uiFixed(56) }, picture: () => app.pictures.prefab(one.prefab), chosen: one.prefab.id === thing.prefab.id, onPress: () => this.open(one) })), ui.spacer(),
      ui.flex({ width: uiFixed(230), gap: 2, justify: 'center', shrink: 1 }, [ui.text(first, { role: 'header', layout: { height: uiFixed(12) } }), studio.quiet(second, { layout: { height: uiFixed(12) } })]) ] });
  }
}
