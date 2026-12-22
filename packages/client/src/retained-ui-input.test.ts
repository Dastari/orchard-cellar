import { WorldTouchInput, WORLD_TOUCH_HOLD_MS } from './world-touch-input.js';
import { spellBar } from './overworld-magic.js';
import { createCanvas } from '@napi-rs/canvas';
import { fittedUiScale, insetCanvasViewport } from '@orchard/engine/display';
import { bootstrapContentRegistry, MAIN_HAND_SELECTED_SLOT, runtimePlayerAppearanceCatalog, SKILL_NODE_DEFINITIONS } from '@orchard/sim';
import { OverworldUi, type OverworldUiCallbacks, type OverworldUiModel } from '../../ui/src/overworld-ui.js';
import { uiTestArt } from '../../ui/src/kit/lab/testing/art.js';
import type { UiSkin } from '../../ui/src/skin.js';
import { TouchControls, touchControlLayout } from '../../ui/src/touch-controls.js';
import type { UiKitArt } from '../../ui/src/kit/components/art.js';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { GameUiRuntime, UiRoot, UiTextBridge } from '@orchard/ui/game';
import { UiElement } from '../../ui/src/kit/runtime/element.js';
import { CanvasTextEditor } from '../../ui/src/kit/runtime/text-editor.js';
import { ChatOverlay } from '../../ui/src/chat-overlay.js';
import { uiButton } from '../../ui/src/kit/components/button.js';
import { uiInput } from '../../ui/src/kit/components/input.js';
import { uiFixed } from '../../ui/src/kit/layout/box.js';
import { RetainedUiPointers, retainedUiClientRect } from './retained-ui-input.js';

// Execute the production listener itself: native blur during any scoped miss
// must not turn the opening dismissal gesture into a world command.
const mainSource=ts.createSourceFile('overworld-main.ts',readFileSync(new URL('./overworld-main.ts',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true);
let pointerDownBody='';
function findPointerDown(node:ts.Node):void {
 if(ts.isCallExpression(node)&&node.expression.getText(mainSource)==='canvas.addEventListener'&&node.arguments[0]?.getText(mainSource)==="'pointerdown'") {
  const callback=node.arguments[1];if(callback&&ts.isArrowFunction(callback))pointerDownBody=callback.body.getText(mainSource).slice(1,-1);
 }
 ts.forEachChild(node,findPointerDown);
}
findPointerDown(mainSource);
if(!pointerDownBody)throw Error('Missing actual canvas pointerdown listener');
const productionPointerDown=ts.transpileModule(pointerDownBody,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;

function pointer(type: string, id = 1, x = 10, y = 10, altKey = true): PointerEvent {
  return Object.assign(new Event(type, { cancelable: true }), {
    pointerId: id, clientX: x, clientY: y, pointerType: 'touch', isPrimary: true,
    button: 0, shiftKey: false, altKey, ctrlKey: false, metaKey: false,
  }) as PointerEvent;
}

it('resolves armed touch spells only after a completed world tap', () => {
  vi.useFakeTimers();
  const send = vi.fn(), world = vi.fn(), zoomTo = vi.fn(), aim = vi.fn();
  const buttons: { dataset: { spell?: string }; onclick(): void }[] = [];
  const bar = { setAttribute() {}, replaceChildren() { buttons.length = 0; },
    append(button: typeof buttons[number]) { buttons.push(button); }, querySelectorAll: () => buttons };
  vi.stubGlobal('document', { body: { append() {} }, createElement: (tag: string) => tag === 'div' ? bar
    : { append() {}, setAttribute() {}, getAttribute() {}, dataset: {} } });
  try {
    const magicBar = spellBar(send);
    const choose = (spell: string) => buttons.find(b => b.dataset.spell === spell)!.onclick();
    magicBar.update('aether_primer', false, null);
    choose('learn');
    magicBar.update('ash_wand', false, 'wand');
    choose('wisp');
    expect(send.mock.calls).toEqual([['learn'], ['wisp']]);
    send.mockClear();
    const worldTouchInput = new WorldTouchInput({ canAct: () => true, getZoom: () => 2, zoomTo,
      aim, tap: world, hold: world, releaseHold: world });
    const down = (pointerId: number, x = 100) => {
      const point = { pointerId, x, y: 150 };
      const deps = { event: pointer('pointerdown', pointerId, x, point.y), magicBar, worldTouchInput,
        retainedUi: { clearFocus() {} }, syncRetainedText() {}, chatOverlay: { isOpen: false }, audio: { unlock: async () => {} },
        touchControls: { notePointerType() {}, visible: true }, syncTouchControls() {}, touchControlsBlocked: () => false,
        pointerUiPosition: () => [x, point.y], pointerCanvasPosition: () => [x, point.y],
        interfaceHidden: false, overworldUi: { systemCursorDown() {}, pointerBuildControl: () => false, pointerDown: () => false, openWindow: null },
        retainedPointers: { dispatch: () => false }, terrainInspectorPointerDown: () => false,
        characterNamePrompt: { isActive: false }, npcInteractionUi: { active: false }, debugCollision: false,
        refreshHoveredInteractionTile() {}, canvas: { setPointerCapture() {} }, worldTouchActionAvailable: () => true,
        latestRenderedZoom: 2, industry: { pointer: () => false }, performWorldPointerAction: world };
      new Function(...Object.keys(deps), `let worldPointer=null;${productionPointerDown}`)(...Object.values(deps));
      return point;
    };
    choose('rain');
    const first = down(1), second = down(2, 200);
    expect(send).not.toHaveBeenCalled();
    worldTouchInput.pointerMove({ ...second, x: 250 });
    expect(zoomTo).toHaveBeenCalledWith(3);
    worldTouchInput.pointerUp(second);
    worldTouchInput.pointerUp(first);
    worldTouchInput.pointerUp(down(3), true);
    worldTouchInput.pointerUp({ ...down(4), x: 150 });
    const cancelled = down(5);
    magicBar.update('ash_wand', true, 'wand');
    expect(buttons).toHaveLength(0);
    magicBar.update('ash_wand', false, 'wand');
    choose('rain');
    worldTouchInput.pointerUp(cancelled);
    const hold = down(6);
    vi.advanceTimersByTime(WORLD_TOUCH_HOLD_MS);
    worldTouchInput.pointerUp(hold);
    const tap = down(7);
    expect(send).not.toHaveBeenCalled();
    const release = { ...tap, x: tap.x + 3 };
    worldTouchInput.pointerUp(release);
    expect(aim).toHaveBeenLastCalledWith(release);
    expect(aim.mock.invocationCallOrder.at(-1)!).toBeLessThan(send.mock.invocationCallOrder[0]!);
    expect(send).toHaveBeenCalledExactlyOnceWith('rain');
    expect(world).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});

function fixture() {
  const target = new EventTarget(), captures = new Set<number>(), calls: string[] = [];
  const delayedLoss: number[] = [];
  let active = true, delayLoss = false;
  const canvas = Object.assign(new EventTarget(), {
    focus: () => calls.push('focus'),
    setPointerCapture: (id: number) => captures.add(id),
    hasPointerCapture: (id: number) => captures.has(id),
    releasePointerCapture(id: number) {
      captures.delete(id); calls.push(`release:${id}`);
      if (delayLoss) delayedLoss.push(id);
      else canvas.dispatchEvent(pointer('lostpointercapture', id));
    },
  });
  const runtime = new GameUiRuntime(), root = new UiRoot({ scale: 1 });
  root.resize(100, 100);
  root.mount(new UiElement({ style: { width: uiFixed(50), height: uiFixed(50) }, onPointer: event => {
    calls.push(`${event.type}:${event.pointerId}`);
    if (event.type === 'down') event.capture();
    if (event.type === 'up') expect(captures.has(event.pointerId)).toBe(false);
    expect(event.pointerType).toBe('touch'); expect(event.altKey).toBe(true);
    return true;
  } }));
  runtime.register({ id: 'panel', priority: 1, root, active: () => active, blocking: () => false });
  const adapter = new RetainedUiPointers(canvas as unknown as HTMLCanvasElement, target as unknown as Window,
    runtime, event => ({ x: event.clientX, y: event.clientY }), () => calls.push('sync'), () => calls.push('observe'));
  return { adapter, canvas, runtime, target, calls, captures, hide: () => { active = false; },
    delayLoss: () => { delayLoss = true; }, flushLoss: () => {
      for (const id of delayedLoss.splice(0)) canvas.dispatchEvent(pointer('lostpointercapture', id));
    }, dispose() { adapter.dispose(); runtime.dispose(); root.dispose(); } };
}

describe('retained UI DOM boundary', () => {
  it('defers actual native editor focus during capture, including frame synchronization', () => {
    const target = new EventTarget(), trace: string[] = [];
    let captured = false;
    const documentStub = { activeElement: null as unknown, body: { append() {} }, createElement: () => new NativeInput() };
    class NativeInput extends EventTarget {
      style = {}; dataset = {}; value = '';
      setAttribute() {} setSelectionRange() {} remove() {}
      focus() { trace.push(`native-focus:${captured}`); documentStub.activeElement = this; }
    }
    const canvas = Object.assign(new EventTarget(), {
      focus() { documentStub.activeElement = canvas; },
      setPointerCapture() { captured = true; trace.push('capture'); },
      hasPointerCapture: () => captured,
      releasePointerCapture() { captured = false; trace.push('release'); canvas.dispatchEvent(pointer('lostpointercapture')); },
    });
    vi.stubGlobal('document', documentStub);
    const runtime = new GameUiRuntime(), root = new UiRoot({ scale: 1 }); root.resize(200, 100);
    root.mount(uiInput({ label: 'Name', editor: new CanvasTextEditor(), layout: { width: uiFixed(100) } }));
    runtime.register({ id: 'name', priority: 1, root, active: () => true, blocking: () => false });
    const bridge = new UiTextBridge(canvas as unknown as HTMLCanvasElement, () => runtime.focusedElement,
      event => runtime.key(event), element => element.rect, () => {});
    const sync = () => { if (!adapter.hasCapture) bridge.sync(); };
    const adapter = new RetainedUiPointers(canvas as unknown as HTMLCanvasElement, target as unknown as Window,
      runtime, event => ({ x: event.clientX, y: event.clientY }), sync, () => {});
    try {
      adapter.dispatch('down', pointer('pointerdown'), 'name'); sync(); sync();
      expect(trace).toEqual(['capture']);
      target.dispatchEvent(pointer('pointerup'));
      expect(trace).toEqual(['capture', 'release', 'native-focus:false']);
      expect(documentStub.activeElement).toBe(bridge.input);
    } finally { adapter.dispose(); bridge.dispose(); runtime.dispose(); root.dispose(); vi.unstubAllGlobals(); }
  });

  it('declares capture before synchronous native-editor blur during canvas focus', () => {
    const f = fixture(), observed: boolean[] = [];
    f.canvas.focus = () => observed.push(f.adapter.hasCapture);
    try {
      f.adapter.dispatch('down', pointer('pointerdown'), 'panel');
      expect(observed).toEqual([true]);
      f.target.dispatchEvent(pointer('pointerup'));
      expect(f.adapter.hasCapture).toBe(false);
    } finally { f.dispose(); }
  });

  it.each([false,true])('preserves a chat draft during another passive gesture, then applies desktop/touch dismissal policy (%s)', touch => {
    const target = new EventTarget(), captures = new Set<number>();
    const doc = { activeElement:null as unknown, body:{append(){}}, createElement:()=>new NativeInput() };
    class NativeInput extends EventTarget { style={};dataset={};value='';setAttribute(){}setSelectionRange(){}remove(){}focus(){doc.activeElement=this;} }
    const canvas = Object.assign(new EventTarget(), {
      focus() { const old=doc.activeElement; doc.activeElement=canvas; if(old instanceof EventTarget && old!==canvas) old.dispatchEvent(new Event('blur')); },
      setPointerCapture:(id:number)=>captures.add(id), hasPointerCapture:(id:number)=>captures.has(id), releasePointerCapture:(id:number)=>captures.delete(id),
    });
    vi.stubGlobal('document',doc);
    const chat = new ChatOverlay(undefined,async()=>{},()=>{},{read:()=>null,write(){}});
    chat.update({sessionKey:'same',width:800,height:600,connected:true,canAdministerWorld:false,onlinePlayerNames:[],replyPlayerName:null,messages:[],touchControls:touch});
    const runtime=new GameUiRuntime(), other=new UiRoot({scale:1}); other.resize(800,600);
    other.mount(uiButton({label:'Tracked quest',layout:{position:'absolute',inset:{left:uiFixed(500),top:0},width:uiFixed(100),height:uiFixed(40)},onPress(){}}));
    runtime.register({id:'chat',priority:150,root:chat.root,active:()=>chat.active,blocking:()=>false});
    runtime.register({id:'quest',priority:100,root:other,active:()=>true,blocking:()=>false});
    let owned=false;
    const bridge=new UiTextBridge(canvas as unknown as HTMLCanvasElement,()=>runtime.focusedElement,e=>runtime.key(e),e=>e.rect,()=>{});
    const sync=()=>{if(adapter.hasCapture)return;bridge.sync();owned=runtime.focusedElement?.props['editor']===chat.editor;};
    const adapter=new RetainedUiPointers(canvas as unknown as HTMLCanvasElement,target as unknown as Window,runtime,e=>({x:e.clientX,y:e.clientY}),sync,()=>{});
    bridge.input.addEventListener('blur',()=>{if(owned&&!adapter.hasCapture)chat.blurInput();owned=false;});
    try {
      chat.open('draft survives');runtime.focus('chat');sync();
      adapter.dispatch('down',pointer('pointerdown',1,510),'quest');target.dispatchEvent(pointer('pointerup',1,510));
      expect(chat.isOpen).toBe(true);expect(chat.editor.snapshot().value).toBe('draft survives');
      expect(doc.activeElement).toBe(canvas);expect(owned).toBe(false);
      runtime.clearFocus();sync();chat.blurInput();
      expect(chat.isOpen).toBe(touch);expect(chat.editor.snapshot().value).toBe('draft survives');
      if(touch){chat.open();runtime.focus('chat');sync();expect(doc.activeElement).toBe(bridge.input);}
      // BUG028: fresh direct world click while native editing is active.
      chat.open();chat.editor.setValue('direct outside draft');runtime.focus('chat');sync();
      const world=vi.fn(), event=Object.assign(new Event('pointerdown',{cancelable:true}),{
        pointerId:30,clientX:437,clientY:313,pointerType:'mouse',isPrimary:true,button:0,
        shiftKey:false,altKey:false,ctrlKey:false,metaKey:false,
      }) as PointerEvent;
      const deps={event,retainedUi:runtime,syncRetainedText:sync,chatOverlay:chat,
        audio:{unlock:async()=>{}},touchControls:{notePointerType(){}},syncTouchControls(){},
        pointerUiPosition:()=>[437,313],pointerCanvasPosition:()=>[437,313],worldTouchInput:{pinching:false},
        interfaceHidden:false,overworldUi:{systemCursorDown(){},pointerBuildControl:()=>false,pointerDown:()=>false,openWindow:null},
        retainedPointers:adapter,terrainInspectorPointerDown:()=>false,touchControlViewport:()=>[800,600],
        characterNamePrompt:{isActive:false},npcInteractionUi:{active:false},debugCollision:false,refreshHoveredInteractionTile(){},
        canvas,performWorldPointerAction:world};
      new Function(...Object.keys(deps),`let worldPointer=null;${productionPointerDown}`)(...Object.values(deps));
      expect(world).not.toHaveBeenCalled();expect(event.defaultPrevented).toBe(true);
      expect(chat.isOpen).toBe(touch);expect(chat.editor.snapshot().value).toBe('direct outside draft');
    } finally {adapter.dispose();bridge.dispose();runtime.dispose();chat.dispose();other.dispose();vi.unstubAllGlobals();}
  });

  it('keeps outside tails before legacy capture and releases before up activation', () => {
    const f = fixture(); let legacy = 0;
    try {
      f.target.addEventListener('pointerup', () => legacy++);
      expect(f.adapter.dispatch('down', pointer('pointerdown'), 'panel')).toBe(true);
      f.target.dispatchEvent(pointer('pointermove', 1, 300));
      f.target.dispatchEvent(pointer('pointerup', 1, 300));
      expect(f.calls.filter(call => /^(down|move|up|cancel):/.test(call))).toEqual(['down:1', 'move:1', 'up:1']);
      expect(f.calls.indexOf('release:1')).toBeLessThan(f.calls.indexOf('up:1'));
      expect(legacy).toBe(0); expect(f.runtime.tracksPointer(1)).toBe(false);
    } finally { f.dispose(); }
  });

  it('cancels on recovery and swallows the old tail before recovery listeners', () => {
    const f = fixture(); let legacy = 0;
    try {
      f.target.addEventListener('pointerup', () => legacy++);
      f.adapter.dispatch('down', pointer('pointerdown'), 'panel'); f.hide();
      f.target.dispatchEvent(pointer('pointerup'));
      expect(f.calls).toContain('cancel:1'); expect(f.calls).not.toContain('up:1');
      expect(legacy).toBe(0); expect(f.captures.size).toBe(0);
      // Unowned world releases still follow the normal host listeners.
      f.target.dispatchEvent(pointer('pointerup', 9)); expect(legacy).toBe(1);
    } finally { f.dispose(); }
  });

  it('unexpected capture loss cancels one pointer and suppresses its eventual release', () => {
    const f = fixture(); let legacy = 0;
    try {
      f.target.addEventListener('pointerup', () => legacy++);
      f.adapter.dispatch('down', pointer('pointerdown', 1), 'panel');
      f.adapter.dispatch('down', pointer('pointerdown', 2), 'panel');
      f.captures.delete(1); f.canvas.dispatchEvent(pointer('lostpointercapture', 1));
      expect(f.calls).toContain('cancel:1'); expect(f.calls).not.toContain('cancel:2');
      f.target.dispatchEvent(pointer('pointerup', 1));
      f.target.dispatchEvent(pointer('pointerup', 2));
      expect(f.calls).not.toContain('up:1'); expect(f.calls).toContain('up:2'); expect(legacy).toBe(0);
    } finally { f.dispose(); }
  });

  it('delayed capture loss after blur does not discard cancelled-tail suppression', () => {
    const f = fixture(); let legacy = 0;
    try {
      f.target.addEventListener('pointerup', () => legacy++);
      f.adapter.dispatch('down', pointer('pointerdown'), 'panel'); f.delayLoss();
      f.adapter.cancel(); f.flushLoss();
      expect(f.runtime.tracksPointer(1)).toBe(true);
      f.target.dispatchEvent(pointer('pointerup'));
      expect(f.calls.filter(call => call === 'cancel:1')).toHaveLength(1);
      expect(f.calls).not.toContain('up:1'); expect(legacy).toBe(0);
    } finally { f.dispose(); }
  });

  it('does not swallow a new native-control gesture after a lost release outside the window', () => {
    const f = fixture(); let nativeDown = 0, nativeUp = 0;
    try {
      f.target.addEventListener('pointerdown', () => nativeDown++);
      f.target.addEventListener('pointerup', () => nativeUp++);
      f.adapter.dispatch('down', pointer('pointerdown'), 'panel');
      f.adapter.cancel(); // Original up occurs off-window and never reaches us.
      expect(f.runtime.tracksPointer(1)).toBe(true);
      f.target.dispatchEvent(pointer('pointerdown'));
      const release = pointer('pointerup'); f.target.dispatchEvent(release);
      expect([nativeDown, nativeUp]).toEqual([1, 1]);
      expect(release.defaultPrevented).toBe(false);
      expect(f.runtime.tracksPointer(1)).toBe(false);
      expect(f.calls).not.toContain('up:1');
    } finally { f.dispose(); }
  });

  it('maps editor rectangles through safe area, fitted scale and CSS resizing without a second DPR factor', () => {
    for (const scale of [1, 2, 3]) for (const dpr of [1, 1.25, 1.5]) {
      const css = { width: 800, height: 600 }, bitmap = { width: css.width * dpr, height: css.height * dpr };
      const dom = { left: 13, top: 29, width: 640, height: 480 }, safe = { left: 21, top: 17 };
      const box = retainedUiClientRect({ x: 31, y: 43, width: 100, height: 20 }, dom, css, safe, scale);
      // Same conversion the game uses for a pointer, independent of bitmap size.
      expect(((box.x - dom.left) * css.width / dom.width - safe.left) / scale).toBeCloseTo(31);
      expect(((box.y - dom.top) * css.height / dom.height - safe.top) / scale).toBeCloseTo(43);
      expect(box.width).toBeCloseTo(100 * scale * dom.width / (bitmap.width / dpr));
      expect(box.height).toBeCloseTo(20 * scale * dom.height / (bitmap.height / dpr));
    }
  });
});

it.each([1,2,3])('keeps independent native captures for movement/action/block and cancels them on a modal at scale%s', scale => {
 const target=new EventTarget(),captures=new Set<number>(),actions=vi.fn(),legacy=vi.fn();
 const canvas=Object.assign(new EventTarget(),{focus(){},setPointerCapture:(id:number)=>captures.add(id),hasPointerCapture:(id:number)=>captures.has(id),releasePointerCapture:(id:number)=>captures.delete(id)});
 const runtime=new GameUiRuntime(),controls=new TouchControls({} as UiKitArt,actions,true);controls.setBounds(320,180);
 runtime.register({id:'touch',root:controls.root,priority:25,active:()=>controls.visible,blocking:()=>false});
 const modal=new UiRoot({scale:1});modal.resize(320,180);modal.mount(new UiElement({style:{width:'grow',height:'grow',zLayer:'modal'}}));let blocked=false;
 runtime.register({id:'modal',root:modal,priority:500,active:()=>blocked,blocking:()=>true});
 const adapter=new RetainedUiPointers(canvas as unknown as HTMLCanvasElement,target as unknown as Window,runtime,e=>({x:(e.clientX-13)/scale,y:(e.clientY-29)/scale}),()=>{},()=>{});
 const event=(type:string,id:number,p:{x:number;y:number})=>pointer(type,id,13+p.x*scale,29+p.y*scale);
 const layout=touchControlLayout(320,180),center=(r:{x:number;y:number;width:number;height:number})=>({x:r.x+r.width/2,y:r.y+r.height/2});
 try {
  adapter.dispatch('down',event('pointerdown',1,layout.joystickCenter),'touch');
  target.dispatchEvent(event('pointermove',1,{x:layout.joystickCenter.x+20,y:layout.joystickCenter.y}));expect(controls.direction).toBe('right');
  adapter.dispatch('down',event('pointerdown',2,center(layout.jumpButton)),'touch');expect(actions).toHaveBeenCalledExactlyOnceWith('jump');expect(captures.size).toBe(2);
  target.dispatchEvent(event('pointerup',2,{x:-20,y:250}));expect(captures.has(1)).toBe(true);expect(captures.has(2)).toBe(false);expect(controls.direction).toBe('right');
  adapter.dispatch('down',event('pointerdown',3,center(layout.blockButton)),'touch');expect(controls.blockHeld).toBe(true);
  blocked=true;runtime.reconcile();expect(controls.direction).toBe('idle');expect(controls.blockHeld).toBe(false);
  target.addEventListener('pointerup',legacy);
  target.dispatchEvent(event('pointerup',3,center(layout.interactButton)));target.dispatchEvent(event('pointerup',1,center(layout.dodgeButton)));
  expect(legacy).not.toHaveBeenCalled();expect(captures.size).toBe(0);expect(actions.mock.calls.map(c=>c[0])).toEqual(['jump','block']);
 }finally{adapter.dispose();runtime.dispose();controls.dispose();modal.dispose();}
});

// Synthetic passive targets isolate central routing. Real GameHud intentionally
// rejects secondary touch through its single-primary policy; this fixture does
// not claim that a second finger opens a HUD modal in production.
it.each(['quest-tracker','hud-hotbarVitals'])('gives %s the compact overlap before touch movement in the actual production listener', host => {
 const target=new EventTarget(),captures=new Set<number>(),actions=vi.fn(),world=vi.fn(),refresh=vi.fn(),commands=vi.fn();
 const canvas=Object.assign(new EventTarget(),{focus(){},setPointerCapture:(id:number)=>captures.add(id),hasPointerCapture:(id:number)=>captures.has(id),releasePointerCapture:(id:number)=>captures.delete(id)});
 const runtime=new GameUiRuntime(),controls=new TouchControls({} as UiKitArt,actions,true);controls.setBounds(320,180);
 let modal=false;
 runtime.register({id:'touch-controls',root:controls.root,priority:25,active:()=>controls.visible&&!modal,blocking:()=>false});
 const foreground=new UiRoot({scale:1});foreground.resize(320,180);
 foreground.mount(uiButton({label:'HUD action',layout:{position:'absolute',inset:{left:uiFixed(11),top:uiFixed(143)},width:uiFixed(298),height:uiFixed(31)},onPress(){commands();modal=true;runtime.reconcile();}}));
 runtime.register({id:host,root:foreground,priority:host==='quest-tracker'?100:50,active:()=>true,blocking:()=>false});
 const adapter=new RetainedUiPointers(canvas as unknown as HTMLCanvasElement,target as unknown as Window,runtime,e=>({x:e.clientX,y:e.clientY}),()=>{},()=>{});
 const down=(id:number,x:number,y:number)=>{
  const event=pointer('pointerdown',id,x,y);
  const deps={event,retainedUi:runtime,syncRetainedText(){},chatOverlay:{isOpen:false},audio:{unlock:async()=>{}},touchControls:controls,
   syncTouchControls(){controls.setBlocked(modal);},touchControlsBlocked:()=>modal,pointerUiPosition:()=>[x,y],pointerCanvasPosition:()=>[x,y],worldTouchInput:{pinching:false},
   interfaceHidden:false,overworldUi:{systemCursorDown(){},pointerBuildControl:()=>false,pointerDown:()=>false,openWindow:null},retainedPointers:adapter,
   terrainInspectorPointerDown:()=>false,characterNamePrompt:{isActive:false},npcInteractionUi:{active:false},debugCollision:false,
   refreshHoveredInteractionTile:refresh,canvas,performWorldPointerAction:world};
  new Function(...Object.keys(deps),`let worldPointer=null;${productionPointerDown}`)(...Object.values(deps));
 };
 try {
  down(1,42,150);expect(controls.direction).toBe('idle');expect(actions).not.toHaveBeenCalled();
  target.dispatchEvent(pointer('pointerup',1,42,150));expect(commands).toHaveBeenCalledTimes(1);
  modal=false;controls.setBlocked(false);
  const stick=touchControlLayout(320,180).joystickCenter;
  down(2,stick.x,stick.y-20);expect(controls.direction).toBe('up');expect(captures.has(2)).toBe(true);
  down(3,42,150);target.dispatchEvent(pointer('pointerup',3,42,150));expect(commands).toHaveBeenCalledTimes(2);
  expect(controls.direction).toBe('idle');target.dispatchEvent(pointer('pointerup',2,stick.x,stick.y-20));
  expect(captures.size).toBe(0);expect(world).not.toHaveBeenCalled();expect(refresh).not.toHaveBeenCalled();
 }finally{adapter.dispose();runtime.dispose();controls.dispose();foreground.dispose();}
});

function viewportFixture(width: number, height: number, touch: boolean) {
  const safeAreaInsets = width > height
    ? { top: 0, right: 47, bottom: 21, left: 47 }
    : { top: 47, right: 0, bottom: 34, left: 0 };
  const visualViewport = { offsetTop: 0, height };
  const scope = { renderer: { cssWidth: width, cssHeight: height }, safeAreaInsets, desiredUiScale: 2,
    touchControls: { available: touch }, fittedUiScale, insetCanvasViewport, chatOverlay: { isOpen: true },
    window: { visualViewport, innerHeight: height } };
  const handlers = mainSource.statements.filter(node => ts.isFunctionDeclaration(node)
    && ['hudBottomInset', 'hudViewportCss', 'touchControlViewport', 'softwareKeyboardInset'].includes(node.name?.text ?? ''))
    .map(node => node.getText(mainSource)).join('\n');
  const source = ts.transpileModule(handlers, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const api: { touchControlViewport(): [number, number]; softwareKeyboardInset(scale: number): number } =
    new Function(...Object.keys(scope), `${source}\nreturn { touchControlViewport, softwareKeyboardInset };`)(...Object.values(scope));
  return { ...api, ...scope };
}

it('keeps the touch HUD above the home indicator without adding a desktop gutter', () => {
  expect(viewportFixture(844, 390, true).touchControlViewport()).toEqual([750, 369]);
  expect(viewportFixture(844, 390, false).touchControlViewport()).toEqual([750, 390]);
  expect(viewportFixture(390, 844, true).touchControlViewport()).toEqual([390, 763]);
});

it('reserves only the keyboard height still covering the inset HUD while canvas resize is deferred', () => {
  const f = viewportFixture(390, 844, true);
  f.window.visualViewport.height = 800;
  expect(f.softwareKeyboardInset(1)).toBe(0);
  f.window.visualViewport.height = 500;
  expect(f.softwareKeyboardInset(1)).toBe(310);
  f.window.innerHeight = 500;
  expect(f.softwareKeyboardInset(2)).toBe(155);
  f.renderer.cssHeight = 500;
  expect(f.softwareKeyboardInset(1)).toBe(0);
});

it.each<[number, number, boolean]>([[320, 568, false], [568, 320, false], [390, 844, true]])(
  'navigates by touch at %ix%i and after rotation (notch=%s)', async (screenWidth, screenHeight, notch) => {
  const viewport = () => notch ? viewportFixture(screenWidth, screenHeight, true).touchControlViewport() : [screenWidth, screenHeight] as const;
  let [width, height] = viewport();
  const art = await uiTestArt(), registry = bootstrapContentRegistry();
  const purchaseSkillNode = vi.fn(), action = vi.fn(), world = vi.fn();
  const selectHotbar = vi.fn();
  const callbacks = new Proxy({ purchaseSkillNode, selectHotbar }, {
    get: (source, key) => Reflect.get(source, key) ?? (() => {}),
  }) as unknown as OverworldUiCallbacks;
  vi.stubGlobal('document', { createElement: () => createCanvas(1, 1), querySelector: () => null });
  const ui = new OverworldUi({} as UiSkin, art.pixel, { avatar: art.pixel.panel, missing: art.pixel.panel }, callbacks);
  const attributes = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
  const vitals = { playerId: 'self', health: 300, maxHealth: 1000, mana: 400, maxMana: 1000, vigour: 500, maxVigour: 1000 };
  const model: OverworldUiModel = {
    width, height, connected: true, playerCount: 1, selectedSlot: 0, touchControls: true, vitals,
    inventory: [{ container: 'hotbar', index: 2, itemKind: 'aether_primer', quantity: 1 },
      { container: 'equipment', index: 3, itemKind: 'ash_wand', quantity: 1 }],
    hasBackpack: true, audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
    dateLabel: 'SPRING 1', timeLabel: '06:00', timeFraction: 0, raining: false, weatherMode: 'auto', prompt: null, toast: null,
    quests: [{ id: 'first', title: 'First steps', summary: 'Meet the villagers', state: 'active', pinned: false, objectives: [], rewards: [] }],
    contentRegistry: registry, character: { ...vitals, displayName: 'Mara', appearanceCatalog: runtimePlayerAppearanceCatalog(registry)!,
      appearance: { hairKind: 'mop', shirtKind: 'farmer_green', pantsKind: 'farmer_white_brown', shoesKind: 'brown', hairColour: 'brown', skin: 'light', eyes: 'natural', beard: 'none' },
      baseAttributes: attributes, resolvedAttributes: attributes, tracks: [], effects: [], equipment: [] },
    skills: { nodes: SKILL_NODE_DEFINITIONS, tracks: [{ track: 'magic', experience: 10000n, spentPoints: 0, bonusPoints: 1, respecCount: 0 }], ranks: [], balanceBronze: 100n },
  };
  ui.update(model);
  const runtime = new GameUiRuntime(), controls = new TouchControls(art, action, true);
  const hud = ui.enableRetainedHud(art, surface => runtime.focus(`hud-${surface}`));
  for (const surface of ['zoneMinimap', 'hotbarVitals', 'targetEffects'] as const) {
    runtime.register({ id: `hud-${surface}`, root: hud[surface], priority: 50, blocking: () => false,
      active: () => ui.openWindow === null && ui.retainedHudVisible(surface) });
  }
  const blocked = () => ui.openWindow !== null;
  runtime.register({ id: 'touch-controls', root: controls.root, priority: 25, blocking: () => false, active: () => controls.visible && !blocked() });
  const system = ui.enableRetainedSystem(art), inventory = ui.enableRetainedInventory(art);
  const { skills, character } = ui.enableRetainedCharacter(art), { quests } = ui.enableRetainedReading(art);
  const modal = (id: string, root: UiRoot, active: () => boolean) => runtime.register({ id, root, priority: 500, active, blocking: () => true });
  modal('system-menus', system, () => ui.retainedSystemActive);
  modal('inventory-menus', inventory, () => ui.retainedInventoryActive);
  modal('character-skills', skills, () => ui.openWindow === 'skills' && ui.retainedCharacterActive);
  modal('character-character', character, () => ui.openWindow === 'character' && ui.retainedCharacterActive);
  modal('reading-quests', quests, () => ui.openWindow === 'quests');
  const target = new EventTarget(), captures = new Set<number>();
  const canvas = Object.assign(new EventTarget(), {
    focus() {}, setPointerCapture: (id: number) => captures.add(id), hasPointerCapture: (id: number) => captures.has(id),
    releasePointerCapture: (id: number) => captures.delete(id),
  });
  const adapter = new RetainedUiPointers(canvas as unknown as HTMLCanvasElement, target as unknown as Window,
    runtime, e => ({ x: e.clientX, y: e.clientY }), () => {}, () => {});
  const syncTouchControls = () => { controls.setBounds(width, height); controls.setBlocked(blocked()); };
  const rotate = () => {
    [screenWidth, screenHeight] = [screenHeight, screenWidth];
    [width, height] = viewport();
    ui.update({ ...model, width, height });
    syncTouchControls();
    runtime.reconcile();
  };
  let id = 0;
  // Only use visible coordinates. Focusing a node would scroll it into view without a touch.
  const gesture = (root: UiRoot, name: string, dy = 0) => {
    root.arrange();
    root.drawInContext(createCanvas(width, height).getContext('2d') as unknown as CanvasRenderingContext2D);
    const node = root.entries().find(e => e.element.id === name || e.element.label === name)?.element;
    expect(node, name).toBeDefined();
    const { clip } = node!;
    expect(clip.width * clip.height, name).toBeGreaterThan(0);
    const x = clip.x + clip.width / 2, y = clip.y + clip.height / 2;
    const event = pointer('pointerdown', ++id, x, y, false);
    const refresh = vi.fn();
    target.dispatchEvent(event);
    const deps = { event, retainedUi: runtime, syncRetainedText() {}, chatOverlay: { isOpen: false }, audio: { unlock: async () => {} },
      touchControls: controls, syncTouchControls, touchControlsBlocked: blocked, pointerUiPosition: () => [x, y], pointerCanvasPosition: () => [x, y],
      worldTouchInput: { pinching: false, pointerDown: world }, interfaceHidden: false, overworldUi: ui, retainedPointers: adapter,
      terrainInspectorPointerDown: () => false, characterNamePrompt: { isActive: false }, npcInteractionUi: { active: false },
      debugCollision: false, refreshHoveredInteractionTile: refresh, canvas, performWorldPointerAction: world };
    new Function(...Object.keys(deps), `let worldPointer=null;${productionPointerDown}`)(...Object.values(deps));
    if (root === hud.hotbarVitals) expect(refresh, name).not.toHaveBeenCalled();
    expect(event.defaultPrevented, name).toBe(true);
    expect(captures.has(id), name).toBe(true);
    if (dy) target.dispatchEvent(pointer('pointermove', id, x, y + dy, false));
    target.dispatchEvent(pointer('pointerup', id, x, y + dy, false));
    expect(captures.size).toBe(0);
    expect(action).not.toHaveBeenCalled();
    expect(world).not.toHaveBeenCalled();
  };
  try {
    gesture(hud.hotbarVitals, 'game.hud.hotbar.slot.2');
    gesture(hud.hotbarVitals, 'game.hud.weapon');
    expect(selectHotbar.mock.calls).toEqual([[2], [MAIN_HAND_SELECTED_SLOT]]);
    gesture(hud.hotbarVitals, 'game.hud.system');
    gesture(system, 'game-menu.skills');
    expect(ui.openWindow).toBe('skills');
    if (width < 480) { gesture(skills, 'skills.next'); gesture(skills, 'skills.next'); }
    else gesture(skills, 'skills.track.magic');
    gesture(skills, 'skills.view');
    skills.arrange();
    const row = skills.entries().find(e => e.element.id === 'skill-row:magic_wisp_mastery')!.element;
    for (let i = 0; i < 12 && row.clip.height < row.rect.height; i++) { gesture(skills, 'skills.list', -60); skills.arrange(); }
    gesture(skills, 'skill-row:magic_wisp_mastery');
    expect(purchaseSkillNode).not.toHaveBeenCalled();
    gesture(skills, 'skills.learn');
    expect(purchaseSkillNode).toHaveBeenCalledExactlyOnceWith('magic_wisp_mastery');
    rotate();
    gesture(skills, 'game.skills.close');
    expect(ui.openWindow).toBeNull();
    gesture(hud.hotbarVitals, 'game.hud.system');
    gesture(system, 'game-menu.quests');
    expect(ui.openWindow).toBe('quests');
    rotate();
    gesture(quests, 'Close book');
    expect(ui.openWindow).toBeNull();
    gesture(hud.hotbarVitals, 'game.hud.character');
    expect(ui.openWindow).toBe('character');
    rotate();
    gesture(character, 'Close book');
    expect(ui.openWindow).toBeNull();
    gesture(hud.hotbarVitals, 'game.hud.purse');
    expect(ui.openWindow).toBe('inventory');
    rotate();
    gesture(inventory, 'frame:pack.close');
    expect(ui.openWindow).toBeNull();
    gesture(hud.hotbarVitals, 'game.hud.system');
    gesture(system, 'game-menu.settings');
    rotate();
    gesture(system, 'settings.back');
    expect(ui.openWindow).toBe('system');
    gesture(system, 'game-menu.resume');
    expect(ui.openWindow).toBeNull();
  } finally {
    adapter.dispose(); runtime.dispose(); controls.dispose();
    ui.disposeRetainedSystem(); ui.disposeRetainedReading(); ui.disposeRetainedCharacter(); ui.disposeRetainedInventory(); ui.disposeRetainedHud();
    vi.unstubAllGlobals();
  }
});

it.each(['input', 'textarea'])('fits rotation with a focused %s, defers keyboard resizes and catches up on blur (BUG-110)', kind => {
  const handlers = mainSource.statements.filter(node => ts.isFunctionDeclaration(node)
    && ['resizeForViewportChange', 'handleRetainedTextBlur'].includes(node.name?.text ?? ''))
    .map(node => node.getText(mainSource)).join('\n');
  class Input { value = 'draft message'; }
  class TextArea { value = 'draft message'; }
  const field = kind === 'textarea' ? new TextArea() : new Input();
  const document = { activeElement: field as TextArea | null };
  const host = { width: 390, height: 844 };
  const renderer = { cssWidth: host.width, cssHeight: host.height };
  const resize = vi.fn(() => { renderer.cssWidth = host.width; renderer.cssHeight = host.height; });
  const worldTouchInput = { reset: vi.fn() };
  const scope = { document, HTMLInputElement: Input, HTMLTextAreaElement: TextArea, canvas: {},
    canvasHostViewport: () => host, renderer, resize, worldTouchInput };
  const source = ts.transpileModule(handlers, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const events: { change(): void; blur(): void } = new Function(...Object.keys(scope), `let nativeChatOwner = false;
    ${source}
    return { change: resizeForViewportChange, blur: handleRetainedTextBlur };`)(...Object.values(scope));

  events.change(); // Only the visual viewport shrinks as the keyboard opens.
  expect(resize).not.toHaveBeenCalled();
  expect(worldTouchInput.reset).not.toHaveBeenCalled();
  Object.assign(host, { width: 844, height: 390 });
  events.change();
  expect(renderer).toEqual({ cssWidth: 844, cssHeight: 390 });
  expect(document.activeElement).toBe(field);
  expect(field.value).toBe('draft message');
  expect(worldTouchInput.reset).toHaveBeenCalledOnce();

  host.height = 320; // A keyboard may also shrink the layout viewport.
  events.change();
  expect(resize).toHaveBeenCalledOnce();
  document.activeElement = null;
  events.blur();
  expect(renderer.cssHeight).toBe(320);
  expect(resize).toHaveBeenCalledTimes(2);
  events.blur();
  expect(resize).toHaveBeenCalledTimes(2);
});
