import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deskRefusal, editorShortcut } from './developer-gate.js';
import type { Game } from './developer-mode.js';

function fixture(role = 'admin') {
  const keyboard = new EventTarget();
  vi.stubGlobal('window', keyboard);
  let enabled = true, settled = true;
  const callReducer = vi.fn<(name: string, input: Uint8Array) => Promise<void>>().mockResolvedValue(undefined);
  const connection = { callReducer, db: { spaceAdminFlag: { spaceId: { find: () => ({ flagsJson: JSON.stringify({ developerMode: enabled }) }) } } } };
  const member = { role, blocked: false };
  const here = { x: 50, y: 90, spaceId: 0 };
  const notice = vi.fn(), suspend = vi.fn(), tryContent = vi.fn(() => true);
  const game = {
    view: () => ({ membership: member, identityHex: 'a', players: new Map([['a', here]]) }),
    ready: () => settled, connection: () => connection, suspend, notice, tryContent,
  } as unknown as Game;
  const start = vi.fn(() => ({ active: true, covers: true, look: () => null, needsDraw: vi.fn(() => true), draw: vi.fn(), dispose: vi.fn() }));
  const load = vi.fn(async () => ({ start }));
  const frame = editorShortcut(game, load);
  const press = (code = 'F4') => keyboard.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { code }));
  return { tryContent, connection, callReducer, load, start, game, frame, notice, suspend, press, disable: () => { enabled = false; }, unsettle: () => { settled = false; } };
}

afterEach(() => vi.unstubAllGlobals());

describe('game shortcut', () => {
  it.each(['friend', 'moderator', 'support', 'content_editor'])('leaves %s completely alone', role => {
    const test = fixture(role);
    expect(test.press()).toBe(true);
    for (const fn of [test.load, test.callReducer, test.notice, test.suspend]) expect(fn).not.toHaveBeenCalled();
  });
  it('ignores unrelated keys and a disabled switch', () => {
    const test = fixture();
    expect(test.press('Backquote')).toBe(true);
    test.disable();
    expect(test.press()).toBe(true);
    expect(test.callReducer).not.toHaveBeenCalled();
    expect(test.load).not.toHaveBeenCalled();
  });
  it('stays silent on a stale admin view and never downloads editor code after a refusal', async () => {
    const test = fixture();
    test.callReducer.mockRejectedValueOnce(new Error('studio_scope_required:map'));
    test.press();
    await vi.waitFor(() => expect(test.frame.active).toBe(false));
    for (const fn of [test.load, test.notice, test.suspend]) expect(fn).not.toHaveBeenCalled();
  });
  it('opens from the menu as from the key, and only when it is switched on', async () => {
    const test = fixture();
    expect(test.frame.ready()).toBe(true);
    test.frame.open(); expect(test.frame.ready()).toBe(false); test.frame.open();
    await vi.waitFor(() => expect(test.start).toHaveBeenCalledOnce()); expect(test.callReducer).toHaveBeenCalledOnce();
    const off = fixture(); off.disable(); expect(off.frame.ready()).toBe(false); off.frame.open(); expect(off.callReducer).not.toHaveBeenCalled();
    const friend = fixture('friend'); expect(friend.frame.ready()).toBe(false); friend.frame.open(); expect(friend.callReducer).not.toHaveBeenCalled();
  });
  it('says what to do when the land is still coming or a window is open', () => {
    const test = fixture(); test.unsettle(); expect(test.frame.ready()).toBe(true); expect(test.press()).toBe(false); expect(test.notice).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('try again'), 'info'); expect(test.callReducer).not.toHaveBeenCalled();
    const friend = fixture('friend'); friend.unsettle(); friend.press(); expect(friend.notice).not.toHaveBeenCalled();
  });
  it('says that the content is on its way, and opens by itself when it is here', async () => {
    const test = fixture();
    let arrive!: () => void, here = false;
    const arrival = new Promise<void>(resolve => { arrive = () => { here = true; resolve(); }; });
    Object.assign(test.game, { contentArrival: () => here ? null : arrival });
    test.press(); test.press();
    expect(test.notice.mock.calls).toEqual(Array.from({ length: 2 }, () => [expect.stringContaining('opens by itself'), 'info']));
    expect(test.callReducer).not.toHaveBeenCalled();
    arrive();
    await vi.waitFor(() => expect(test.start).toHaveBeenCalledOnce()); expect(test.callReducer).toHaveBeenCalledOnce();
    // The player lost the right meanwhile: nothing opens.
    const lost = fixture(); let done!: () => void;
    Object.assign(lost.game, { contentArrival: () => new Promise<void>(resolve => { done = resolve; }) });
    lost.press(); lost.disable(); done(); await Promise.resolve(); await Promise.resolve();
    expect(lost.callReducer).not.toHaveBeenCalled();
  });
  it('says why the world keeps the desk closed at this place, and downloads nothing', async () => {
    const test = fixture();
    test.callReducer.mockRejectedValueOnce(new Error('developer_mode_unsafe'));
    test.press();
    await vi.waitFor(() => expect(test.notice).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('outdoors on the main island'), 'info'));
    expect(test.load).not.toHaveBeenCalled(); expect(test.suspend).not.toHaveBeenCalled(); expect(test.callReducer).toHaveBeenCalledOnce();
    expect(deskRefusal(new Error('developer_mode_busy'))).toContain('trade'); expect(deskRefusal('studio_scope_required:map')).toBeNull(); expect(deskRefusal(new Error('developer_mode_disabled'))).toBeNull();
  });
  it('waits for world admission before the only download and reuses the game connection', async () => {
    const test = fixture();
    let admit!: () => void;
    test.callReducer.mockImplementationOnce(() => new Promise(resolve => { admit = resolve; }));
    test.press(); test.press();
    expect(test.load).not.toHaveBeenCalled();
    expect(test.callReducer).toHaveBeenCalledExactlyOnceWith('begin_developer_map', new Uint8Array());
    admit();
    await vi.waitFor(() => expect(test.start).toHaveBeenCalledExactlyOnceWith(test.game, test.connection, { x: 50, y: 90, spaceId: 0 }));
    expect(test.load).toHaveBeenCalledOnce(); expect(test.tryContent).toHaveBeenCalledExactlyOnceWith(null);
  });
  it('skips the download if activation expires during admission', async () => {
    const test = fixture();
    test.callReducer.mockImplementationOnce(async () => test.disable());
    test.press();
    await vi.waitFor(() => expect(test.frame.active).toBe(false));
    expect(test.callReducer.mock.calls.map(([name]) => name)).toEqual(['begin_developer_map', 'end_developer_mode']);
    expect(test.load).not.toHaveBeenCalled();
  });
  it.each(['disabled', 'unavailable'])('returns the character when the frame is %s during load', async problem => {
    const test = fixture();
    if (problem === 'disabled') test.load.mockImplementationOnce(async () => { test.disable(); return { start: test.start }; });
    else test.load.mockRejectedValueOnce(new Error('network'));
    test.press();
    await vi.waitFor(() => expect(test.frame.active).toBe(false));
    expect(test.callReducer.mock.calls.map(([name]) => name)).toEqual(['begin_developer_map', 'end_developer_mode']);
    expect(test.start).not.toHaveBeenCalled();
  });
  it('lets F4 stop a scene trial even during its question, and never records fog or region arrivals during a trial', () => {
    const overworld = readFileSync(new URL('./overworld-main.ts', import.meta.url), 'utf8');
    expect(overworld).toContain('(!npcInteractionUi.active || latestSnapshot.ownScene?.tries === true)');
    expect(overworld).toContain('if (!snapshot.ownScene?.tries && records && terrainWindow?.terrain === terrain');
    expect(overworld).toContain('const here = !snapshot.ownScene?.tries && localAuthority?.spaceId === activeSpaceDefinition.spaceId && island ?');
  });
});

describe('the screen at the desk', () => {
  const text = readFileSync(new URL('./overworld-main.ts', import.meta.url), 'utf8');
  const source = ts.createSourceFile('overworld-main.ts', text, ts.ScriptTarget.Latest, true);
  const body = source.statements.find((node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === 'renderFrame')!.body!.statements;
  // Everything up to the end of the branch of the desk, which leaves the function.
  const start = body.slice(0, body.findIndex(ts.isIfStatement) + 1).map(node => node.getText(source)).join('\n');
  const script = ts.transpileModule(start, { compilerOptions: { target: ts.ScriptTarget.ESNext } }).outputText;
  const run = new Function('developerMode', 'canvas', 'renderer', 'currentUiScale', `${script}\nreturn 'game';`);
  function frame(desk: { active: boolean; covers: boolean; needsDraw?: () => boolean } | null) {
    const did: string[] = [], context = { fillStyle: '', fillRect: (...box: number[]) => did.push(`cover ${box.join(' ')}`) };
    const result: unknown = run(desk && { ...desk, draw: () => did.push('desk') }, { classList: { toggle: (name: string, on: boolean) => did.push(`${name} ${on}`) } },
      { cssWidth: 801, cssHeight: 600, compositeWorld: () => did.push('world'), beginUi: () => context, endUi: () => did.push('end') }, () => 2);
    return { did, game: result === 'game' };
  }
  it('draws nothing of the world under a desk that fills the screen', () => {
    expect(frame({ active: true, covers: true })).toEqual({ did: ['developer-desk true', 'cover 0 0 401 300', 'desk', 'end'], game: false });
  });
  it('skips compositing and UI painting on idle Developer Mode frames', () => {
    expect(frame({ active: true, covers: true, needsDraw: () => false })).toEqual({ did: ['developer-desk true'], game: false });
    expect(frame({ active: true, covers: true, needsDraw: () => true })).toEqual({ did: ['developer-desk true', 'cover 0 0 401 300', 'desk', 'end'], game: false });
  });
  it('keeps the last picture of the world until the desk is there', () => {
    expect(frame({ active: true, covers: false })).toEqual({ did: ['developer-desk true', 'world', 'desk', 'end'], game: false });
  });
  it('gives the screen and its own pointer back to the game', () => {
    for (const desk of [null, { active: false, covers: false }]) expect(frame(desk)).toEqual({ did: ['developer-desk false'], game: true });
    const css = readFileSync(new URL('./style.css', import.meta.url), 'utf8');
    expect(css).toMatch(/#game\.custom-cursor\.developer-desk \{ cursor: default; \}/u);
  });
  it('is covered only once the desk is mounted', async () => {
    const test = fixture(); expect(test.frame.covers).toBe(false);
    test.press(); expect(test.frame.covers).toBe(false);
    await vi.waitFor(() => expect(test.start).toHaveBeenCalledOnce()); await vi.waitFor(() => expect(test.frame.covers).toBe(true));
  });
});
