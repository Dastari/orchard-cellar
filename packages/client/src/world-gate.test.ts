import { readFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CampStage } from '@orchard/ui/camp';
import * as campModule from '@orchard/ui/camp';
import { changeCampSize, changeInterfaceSize } from '@orchard/ui/interface-size';
import { campTestStage } from '../../ui/src/kit/lab/testing/camp.js';
import { RECONNECT_GRACE_MS, WORLD_GAP_GRACE_MS, worldGapPresentation } from './world-gap.js';
import { WorldGate } from './world-gate.js';
import { groundSpaceOf } from './spawn-readiness.js';

const opened = vi.hoisted(() => ({ stage: null as unknown }));
vi.mock('@orchard/engine/loading-screen', async original => ({ ...await original<typeof import('@orchard/engine/loading-screen')>(),
  openedCamp: () => opened.stage === null ? null : { camp: campModule, stage: opened.stage as CampStage } }));
afterEach(() => { opened.stage = null; changeCampSize(null); changeInterfaceSize(null); vi.unstubAllGlobals(); });

// ---------- which of them stands before the world ----------
const source = ts.createSourceFile('overworld-main.ts', readFileSync(new URL('./overworld-main.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
function declaration(name: string) {
  const node = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
  if (!node || !ts.isFunctionDeclaration(node)) throw new Error(`missing ${name}`);
  return node;
}
const branch = declaration('renderFrame').body!.statements.find(node => ts.isIfStatement(node) && node.expression.getText(source).includes('loadingStage.ready'))!;
const transpile = (code: string) => ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const code = transpile(`${declaration('connectionRecoveryState').getText(source)}\n${branch.getText(source)}`);
function fixture() {
  const deps = {
    industry: { clear: vi.fn() }, worldWholeSince: 1 as number | null,
    loadingStage: { title: 'Growing your island', detail: '', progress: 78, ready: false, error: false },
    latestSnapshot: { error: null as string | null },
    network: { gameplayReady: false, recoveryState: 'connecting', recoveryWait: null, retryChunkRuntimeEvery: vi.fn() },
    hasRenderedWorldFrame: false, worldArtSettled: false,
    hudViewportCss: () => ({ width: 800, height: 600 }), currentUiScale: () => 2,
    overworldUi: { setPwaUpdateStatus: vi.fn(), blockingUpdatePromptVisible: false }, pwaClient: { status: {} },
    canvas: { classList: { add: vi.fn() } }, dismissLoadingScreen: vi.fn(),
    safeAreaInsets: { left: 0, top: 0, right: 0, bottom: 0 }, renderer: { compositeWorld: vi.fn(), beginUi: vi.fn(() => 'paper'), endUi: vi.fn(), cssWidth: 800, cssHeight: 600 },
    worldGapPresentation, worldGapStartedAt: null as number | null, lastFramePresentation: 'initial-loading',
    worldUpdateOverlay: { draw: vi.fn(), reset: vi.fn() }, worldGate: { loading: vi.fn(), recovery: vi.fn(), note: vi.fn(), close: vi.fn() },
    renderStarted: performance.now(), renderMetrics: { record: vi.fn(), recordRenderSubmit: vi.fn() },
    spawnReadiness: { status: () => ({ ready: true }) as { ready: boolean; reason?: string } }, WORLD_GAP_GRACE_MS, TOPSIDE_SPACE_ID: 0, TILE_SIZE_FIXED: 256,
    activeSpaceDefinition: { spaceId: 0, generator: 'island' }, hasPublishedGround: () => true, groundSpaceOf, localAuthority: undefined as { spaceId: number; x: number; y: number } | undefined, worldSource: { setView: vi.fn(), advance: vi.fn(), window: vi.fn() },
    snapshot: { content: { registry: {} }, identityHex: 'me' }, travel: { crossing: vi.fn((): number | undefined => undefined) }, drawTravelVeil: vi.fn(),
    onFarmLand: () => false, drawEntryFade: vi.fn(), FARM_ENTRY_FADE_MS: 5_500, sceneStage: { update: vi.fn() },
  };
  return { deps, render: () => new Function(...Object.keys(deps), code)(...Object.values(deps)) };
}

describe('loading, a lost connection, or the last picture of the world', () => {
  it.each(['connecting', 'ready', 'reconnecting'])('keeps loading on the first way in while the connection is %s', state => {
    const { deps, render } = fixture(); deps.network.recoveryState = state; render();
    expect(deps.industry.clear).toHaveBeenCalledOnce();
    expect(deps.worldGate.loading).toHaveBeenCalledWith(deps.loadingStage); expect(deps.worldGate.recovery).not.toHaveBeenCalled();
  });
  it('shows a lost connection once a quick reconnect had its grace (BUG-062)', () => {
    const { deps, render } = fixture(); deps.hasRenderedWorldFrame = deps.worldArtSettled = true; deps.network.recoveryState = 'reconnecting';
    render(); expect(deps.renderer.compositeWorld).toHaveBeenCalledOnce(); expect(deps.worldGate.recovery).not.toHaveBeenCalled();
    deps.worldGapStartedAt = performance.now() - RECONNECT_GRACE_MS; render();
    expect(deps.worldGate.recovery).toHaveBeenCalledWith('reconnecting', null); expect(deps.worldGate.loading).not.toHaveBeenCalled();
  });
  it.each(['offline', 'sign-in-required', 'content-incompatible', 'update-required'])('shows %s at once, and loading again when it is over', state => {
    const { deps, render } = fixture();
    if (state === 'content-incompatible') deps.latestSnapshot.error = 'content_registry_invalid'; else deps.network.recoveryState = state;
    render(); expect(deps.worldGate.recovery).toHaveBeenCalledWith(state, null);
    deps.network.recoveryState = 'connecting'; deps.latestSnapshot.error = null; render(); expect(deps.worldGate.loading).toHaveBeenCalledOnce();
  });
  it('keeps the camp up until the first whole picture of the world, also when the land has to be waited for again', () => {
    const { deps, render } = fixture(); deps.hasRenderedWorldFrame = true; deps.network.recoveryState = 'ready'; deps.spawnReadiness = { status: () => ({ ready: false }) };
    deps.worldGapStartedAt = deps.renderStarted - 60_000; render();
    expect(deps.worldGate.loading).toHaveBeenCalledWith(deps.loadingStage); expect(deps.worldGate.note).not.toHaveBeenCalled(); expect(deps.worldGate.close).not.toHaveBeenCalled();
  });
  it('keeps the last picture while a returning tab catches up, then says so without a button (BUG-040)', () => {
    const { deps, render } = fixture(); deps.hasRenderedWorldFrame = deps.worldArtSettled = true; deps.network.recoveryState = 'ready';
    render(); expect(deps.renderer.compositeWorld).toHaveBeenCalledOnce(); expect(deps.worldGate.note).not.toHaveBeenCalled();
    deps.worldGapStartedAt = performance.now() - WORLD_GAP_GRACE_MS - 1; render(); expect(deps.worldGate.note).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(deps.worldGate.loading).not.toHaveBeenCalled(); expect(deps.worldGate.recovery).not.toHaveBeenCalled();
  });
  it('shows what went wrong in the middle of a session on the loading screen, which has its own words and button', () => {
    const { deps, render } = fixture(); deps.hasRenderedWorldFrame = deps.worldArtSettled = true; deps.network.recoveryState = 'ready'; deps.loadingStage = { ...deps.loadingStage, error: true };
    render(); expect(deps.worldGate.loading).toHaveBeenCalledWith(deps.loadingStage); expect(deps.worldGate.recovery).not.toHaveBeenCalled();
  });
  it('puts the question about a new version before everything else', () => {
    const { deps, render } = fixture(); deps.overworldUi.blockingUpdatePromptVisible = true; render();
    // the camp behind the question, as long as there is no world to show
    expect(deps.worldGate.loading).toHaveBeenCalledOnce(); expect(deps.worldUpdateOverlay.draw).toHaveBeenCalledOnce(); expect(deps.worldGate.recovery).not.toHaveBeenCalled();
    deps.hasRenderedWorldFrame = deps.worldArtSettled = true; render(); expect(deps.worldGate.loading).toHaveBeenCalledOnce(); expect(deps.worldGate.close).toHaveBeenCalledOnce();
  });
  it('keeps an arrival that waits for terrain behind a light note and pins the chunks around the player (static world S4f)', () => {
    const { deps, render } = fixture(); deps.hasRenderedWorldFrame = deps.worldArtSettled = true; deps.network.recoveryState = 'ready';
    deps.spawnReadiness = { status: () => ({ ready: false }) }; deps.localAuthority = { spaceId: 0, x: 300 * 256 + 5, y: 410 * 256 };
    render(); expect(deps.worldSource.setView).toHaveBeenCalledWith({ minX: 300, minY: 410, maxX: 300, maxY: 410 });
    // The served window keeps catching up with arrived chunks while nothing is drawn.
    expect(deps.worldSource.advance).toHaveBeenCalledWith(deps.snapshot.content.registry); expect(deps.worldSource.window).toHaveBeenCalledWith(deps.snapshot.content.registry);
    expect(deps.renderer.compositeWorld).toHaveBeenCalledOnce();
    deps.worldGapStartedAt = deps.renderStarted - 300; render(); expect(deps.worldGate.note).toHaveBeenCalledWith('terrain');
    deps.spawnReadiness = { status: () => ({ ready: false, reason: 'world_updating' }) }; render(); expect(deps.worldGate.note).toHaveBeenLastCalledWith('world-updating');
  });
  it('pins the island around who arrives there while the house they came from is still shown', () => {
    const { deps, render } = fixture(); deps.hasRenderedWorldFrame = deps.worldArtSettled = true; deps.network.recoveryState = 'ready';
    deps.activeSpaceDefinition = { spaceId: 65520, generator: 'interior' }; deps.hasPublishedGround = () => false;
    deps.spawnReadiness = { status: () => ({ ready: false, reason: 'awaiting_pin' }) }; deps.localAuthority = { spaceId: 0, x: 402 * 256, y: 320 * 256 };
    render(); expect(deps.worldSource.setView).toHaveBeenCalledWith({ minX: 402, minY: 320, maxX: 402, maxY: 320 });
  });
  it('covers a journey that waits for the far land with its light instead of a note', () => {
    const { deps, render } = fixture(); deps.hasRenderedWorldFrame = deps.worldArtSettled = true; deps.network.recoveryState = 'ready'; deps.localAuthority = { spaceId: 0, x: 256, y: 256 };
    deps.spawnReadiness = { status: () => ({ ready: false }) }; deps.travel.crossing.mockReturnValue(.8); deps.worldGapStartedAt = deps.renderStarted - 300; render();
    expect(deps.drawTravelVeil).toHaveBeenCalledWith('paper', 800, 600, .8); expect(deps.worldGate.note).not.toHaveBeenCalled(); expect(deps.renderer.endUi).toHaveBeenCalledOnce();
  });
  it('stays in the dark of the entry while the first view of a farm is painted, and says a word when that takes long', () => {
    const { deps, render } = fixture(); deps.hasRenderedWorldFrame = deps.worldArtSettled = true; deps.network.recoveryState = 'ready'; deps.localAuthority = { spaceId: 9, x: 256, y: 256 };
    deps.spawnReadiness = { status: () => ({ ready: false, reason: 'awaiting_space_pictures' }) }; deps.onFarmLand = () => true; deps.worldGapStartedAt = deps.renderStarted - 1_000; render();
    expect(deps.drawEntryFade).toHaveBeenCalledWith('paper', 800, 600, 1); expect(deps.worldGate.note).not.toHaveBeenCalled(); expect(deps.renderer.endUi).toHaveBeenCalledOnce();
    deps.worldGapStartedAt = deps.renderStarted - 6_000; render(); expect(deps.worldGate.note).toHaveBeenCalledWith('terrain');
  });
  it('does what the buttons say: load the page again, sign in, sign out or try again', () => {
    const run = new Function('location', 'network', 'rememberPlaying', `${transpile(declaration('activateConnectionRecovery').getText(source))}\nreturn activateConnectionRecovery;`);
    const location = { assign: vi.fn(), reload: vi.fn() }, network = { retryConnection: vi.fn() }, remember = vi.fn(), act = run(location, network, remember);
    act('reload'); expect(location.reload).toHaveBeenCalledOnce(); expect(location.assign).not.toHaveBeenCalled();
    act('retry'); expect(network.retryConnection).toHaveBeenCalledOnce();
    act('sign-in'); expect(location.assign).toHaveBeenLastCalledWith('/?menu=1');
    act('sign-out'); expect(location.assign).toHaveBeenLastCalledWith('/?logout=1'); expect(remember).toHaveBeenCalledExactlyOnceWith(false);
  });
});

// ---------- the gate itself ----------
async function gate(ready = true) {
  const { stage } = await campTestStage({ width: 1280, height: 720 }), context = createCanvas(1280, 720).getContext('2d'), events: string[] = [];
  if (ready) opened.stage = stage;
  const renderer = { cssWidth: 1280, cssHeight: 720, compositeWorld: vi.fn(() => { events.push('world'); }), beginUi: vi.fn(() => { events.push('begin'); return context as unknown as CanvasRenderingContext2D; }), endUi: vi.fn(() => { events.push('end'); }) };
  const act = vi.fn(), canvas = Object.assign(createCanvas(1280, 720), { getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }) as DOMRect });
  return { stage, events, renderer, act, context, world: new WorldGate({ canvas: canvas as unknown as HTMLCanvasElement, renderer, act, hero: () => undefined, version: '1' }) };
}
const press = (x: number, y: number) => ({ clientX: x, clientY: y, pointerId: 1, button: 0, pointerType: 'mouse', isPrimary: true, shiftKey: false }) as PointerEvent;

describe('the gate before the world', () => {
  it('takes keys and presses for the card, and none once the world is there', async () => {
    const at = await gate(); at.world.recovery('reconnecting', null);
    const { x, y, w, h } = at.stage.host.rectOf('go')!;
    at.world.pointer('down', press(x + w / 2, y + h / 2)); at.world.pointer('up', press(x + w / 2, y + h / 2)); expect(at.act).toHaveBeenLastCalledWith('retry');
    at.world.key({ key: 'Enter', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false }); expect(at.act).toHaveBeenCalledTimes(2);
    at.world.close(); expect(at.world.open).toBe(false); expect(at.world.key({ key: 'Enter', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false })).toBe(false);
    expect(at.act).toHaveBeenCalledTimes(2); at.stage.dispose();
  });
  it('makes its screen again only when something changed, and counts the seconds', async () => {
    const at = await gate(), show = vi.spyOn(at.stage, 'show'), wait = { from: 0, until: 4_000 };
    for (let frame = 0; frame < 3; frame += 1) at.world.recovery('reconnecting', wait, frame, 1_000);
    expect(show).toHaveBeenCalledOnce(); at.world.recovery('reconnecting', wait, 10, 2_000); expect(show).toHaveBeenCalledTimes(2);
    expect(at.renderer.compositeWorld).not.toHaveBeenCalled(); expect(at.renderer.beginUi).toHaveBeenCalledTimes(at.renderer.endUi.mock.calls.length);
    at.stage.dispose();
  });
  it('never lets the bar go back while the last steps take turns, and starts anew after the world was there', async () => {
    const at = await gate(), shown = () => (at.world as unknown as { shown: string }).shown;
    at.world.loading({ title: 'Unpacking', detail: '', progress: 96 }); at.world.loading({ title: 'Mapping', detail: '', progress: 92 }); expect(shown()).toBe('loading:Mapping:96:false');
    at.world.close(); at.world.loading({ title: 'Mapping', detail: '', progress: 92 }); expect(shown()).toBe('loading:Mapping:92:false'); at.stage.dispose();
  });
  it('lays the sign-in card over the world as it was last seen, and at the camp before that', async () => {
    const at = await gate(), again = { key: 'form', open: vi.fn(), close: vi.fn(), screen: vi.fn((back: Parameters<typeof campModule.signInScreen>[0]) => campModule.signInScreen(back, { name: 'sign-in', title: 'Sign in again', wait: 'One moment…' })) };
    const world = new WorldGate({ canvas: createCanvas(1280, 720) as unknown as HTMLCanvasElement, renderer: at.renderer, act: at.act, hero: () => undefined, version: '1', signIn: () => again as never });
    world.recovery('sign-in-required', null); expect(again.open).toHaveBeenLastCalledWith({ at: 'camp' }); expect(at.renderer.compositeWorld).not.toHaveBeenCalled();
    world.close(); expect(again.close).toHaveBeenCalled(); world.recovery('sign-in-required', null); expect(again.open).toHaveBeenLastCalledWith({ at: 'world' }); expect(at.renderer.compositeWorld).toHaveBeenCalledOnce();
    // another state takes the card away
    again.close.mockClear(); world.recovery('reconnecting', null); expect(again.close).toHaveBeenCalled(); at.stage.dispose();
  });
  it('is as large as the camp on the way in, and as large as the game over the world', async () => {
    const at = await gate(), loading = { title: 'Mapping', detail: '', progress: 92 }, density = () => at.stage.host.design.density;
    vi.stubGlobal('devicePixelRatio', 1); Object.assign(at.renderer, { cssWidth: 2560, cssHeight: 1440 });
    at.world.loading(loading); expect(density()).toBe(2); changeCampSize(2); at.world.loading(loading); expect(density()).toBe(1); changeInterfaceSize(4); at.world.recovery('reconnecting', null); expect(density()).toBe(1);
    at.world.close(); at.world.recovery('reconnecting', null); expect(density()).toBe(2); at.world.note('terrain'); expect(density()).toBe(2);
    changeInterfaceSize(2); at.world.note('terrain'); expect(density()).toBe(1); at.world.loading(loading); expect(density()).toBe(1); changeCampSize(4); at.world.loading(loading); expect(density()).toBe(2); at.stage.dispose();
  });
  it('draws a note over the world\'s last picture, each time anew', async () => {
    const at = await gate(); at.world.note('terrain'); at.world.note('terrain'); expect(at.events).toEqual(['world', 'begin', 'end', 'world', 'begin', 'end']); at.stage.dispose();
  });
  it('shows a plain night until the camp has arrived, and always closes the drawing it began', async () => {
    const at = await gate(false); at.world.loading({ title: 'Growing your island', detail: '', progress: 78 });
    expect([...at.context.getImageData(5, 5, 1, 1).data]).toEqual([11, 10, 24, 255]); expect(at.renderer.endUi).toHaveBeenCalledOnce();
    opened.stage = at.stage; const draw = vi.spyOn(at.stage.host, 'draw').mockImplementation(() => { throw new Error('paint'); });
    expect(() => at.world.loading({ title: 'x', detail: '', progress: 80 })).toThrow('paint'); expect(at.renderer.endUi).toHaveBeenCalledTimes(2); draw.mockRestore(); at.stage.dispose();
  });
});
