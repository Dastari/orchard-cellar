import {expect,it,vi}from'vitest';
import{UiRoot}from'../runtime/root.js';
import{uiTouchControls}from'./touch-controls.js';
import{touchControlLayout}from'../../touch-control-layout.js';
it('retains actual button IDs, accessible focus, all five actions and live joystick direction in the lab',()=>{
 const root=new UiRoot({scale:1});root.resize(480,270);const onAction=vi.fn(),onDirection=vi.fn();root.mount(uiTouchControls({id:'test.touch',placement:'hud',onAction,onDirection}));root.arrange();
 for(const action of['interact','secondary','jump','dodge','block']){const node=root.entries().find(entry=>entry.element.id===`test.touch:${action}`)!.element;expect(node.focusable).toBe(true);root.focus.set(node);root.key({key:'Enter'});expect(onAction).toHaveBeenLastCalledWith(action);}
 const joystick=root.entries().find(entry=>entry.element.id==='test.touch:movement')!.element;root.focus.set(joystick);root.key({key:'ArrowUp'});expect(onDirection).toHaveBeenLastCalledWith('up');root.key({key:'Escape'});expect(onDirection).toHaveBeenLastCalledWith('idle');root.dispose();
});
it('keeps simultaneous pointers on one action held until both release, and a second joystick finger cannot steal movement',()=>{
 const root=new UiRoot({scale:1});root.resize(480,270);const onAction=vi.fn(),view=uiTouchControls({id:'touch',placement:'hud',onAction});root.mount(view);root.arrange();const layout=touchControlLayout(480,270),point={x:layout.blockButton.x+3,y:layout.blockButton.y+3};
 const send=(type:'down'|'move'|'up'|'cancel',pointerId:number,p=point)=>root.pointer({type,point:p,pointerId,button:0,pointerType:'touch',isPrimary:pointerId===1});
 send('down',1);send('down',2);expect(view.isHeld('block')).toBe(true);expect(onAction).toHaveBeenCalledTimes(2);send('up',1);expect(view.isHeld('block')).toBe(true);send('cancel',2);expect(view.isHeld('block')).toBe(false);
 send('down',3,layout.joystickCenter);send('move',3,{x:layout.joystickCenter.x+20,y:layout.joystickCenter.y});expect(view.direction).toBe('right');send('down',4,layout.joystickCenter);send('move',4,{x:layout.joystickCenter.x-20,y:layout.joystickCenter.y});expect(view.direction).toBe('right');send('up',3,layout.joystickCenter);expect(view.direction).toBe('idle');root.dispose();
});

it('labels the dodge disc with the key the world actually binds', async () => {
  const { TOUCH_ACTION_KEY_CODES, touchActionKeyLabel } = await import('../../touch-control-layout.js');
  expect(TOUCH_ACTION_KEY_CODES.dodge).toBe('KeyR');
  expect(touchActionKeyLabel(TOUCH_ACTION_KEY_CODES.dodge)).toBe('R');
  const { uiTouchControls } = await import('./touch-controls.js');
  const controls = uiTouchControls({ placement: 'hud', keyboard: false });
  const dodge = controls.children.find(child => child.props['touchAction'] === 'dodge')!;
  expect(dodge.props['label']).toBe('R');
});

it('leaves only the stick and one button while the others would do nothing, and lets go of what was held', () => {
  const root = new UiRoot({ scale: 1 }); root.resize(480, 270);
  const onAction = vi.fn(), view = uiTouchControls({ id: 'touch', placement: 'hud', onAction }); root.mount(view); root.arrange();
  const layout = touchControlLayout(480, 270), at = (rect: { x: number; y: number }) => ({ x: rect.x + 3, y: rect.y + 3 });
  const down = (pointerId: number, point: { x: number; y: number }) => root.pointer({ type: 'down', point, pointerId, button: 0, pointerType: 'touch', isPrimary: true });
  down(1, at(layout.blockButton)); expect(view.isHeld('block')).toBe(true);
  expect(view.showOnly('interact')).toBe(true); expect(view.showOnly('interact')).toBe(false); root.arrange();
  expect(view.isHeld('block')).toBe(false); onAction.mockClear();
  down(2, at(layout.secondaryButton)); expect(onAction).not.toHaveBeenCalled();
  down(3, at(layout.interactButton)); expect(onAction).toHaveBeenLastCalledWith('interact');
  down(4, layout.joystickCenter); root.pointer({ type: 'move', point: { x: layout.joystickCenter.x, y: layout.joystickCenter.y - 20 }, pointerId: 4, button: 0, pointerType: 'touch', isPrimary: true });
  expect(view.direction).toBe('up');
  view.showOnly(null); root.arrange(); down(5, at(layout.jumpButton)); expect(onAction).toHaveBeenLastCalledWith('jump'); root.dispose();
});
