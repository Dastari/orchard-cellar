import { weatherModeName } from '@orchard/sim/weather';
import { DAY_MINUTES_LIMITS, eveningsAlike } from '@orchard/sim/calendar-pace';
import { sentenceCase } from '../../wording.js';
import type { UiElement } from '../runtime/element.js';
import type { UiStyle } from '../layout/box.js';
import { uiFrame } from './frame.js';
import { uiFlex, uiScrollArea } from './layout.js';
import { uiText } from './text.js';
import { uiButton } from './button.js';
import { uiSlider, uiSwitch } from './forms.js';
import { uiTabs } from './collections.js';

export const UI_DEVELOPER_TABS = ['world','player','quests','render'] as const;
export type UiDeveloperTab = (typeof UI_DEVELOPER_TABS)[number];
export type UiDeveloperAction = 'previous-day'|'next-day'|'weather'|'wind'|'lighting-effects'|'ore-preview'|'render-protocol';
export interface UiDeveloperModel {
  readonly canAdministerWorld: boolean;
  readonly timeFraction: number; readonly dateLabel: string; readonly timeLabel: string;
  readonly weatherMode: string; readonly raining: boolean;
  readonly windDirectionMode?: string; readonly windDirectionLabel?: string;
  readonly lightingEffectsDisabled?: boolean; readonly cellarOrePreview?: boolean;
  readonly dynamicLighting?: boolean; readonly renderProtocolLabel?: string;
  /** The day as this screen draws it; `minutes` is null while it is the day of the world. */
  readonly dayLook?: { readonly minutes: number | null; readonly sun: string; /** How long a day lasts for everybody. */ readonly world?: number };
}
/** A day of so many minutes, so many hours further on, or null: back to the day of the world. On this screen only. Only
 * `everybody` changes the world. */
export type UiDayLook = { readonly minutes: number } | { readonly hoursLater: number } | { readonly everybody: number } | null;
const DAY_LOOKS = [46, 200, 450] as const;
/** What the owner chose, offered for everybody while nobody looks at another length. */
const DAY_PROPOSED = 200;
export interface UiDeveloperOptions {
  readonly model: UiDeveloperModel; readonly tab?: UiDeveloperTab; readonly layout?: UiStyle;
  readonly availableTabs?: readonly UiDeveloperTab[];
  readonly onTab?: (tab: UiDeveloperTab) => void;
  readonly onAction: (action: UiDeveloperAction) => void;
  readonly onTime: (fraction: number) => void; readonly onBack: () => void;
  readonly onDayLook?: (look: UiDayLook) => void;
}
export interface UiDeveloperElement extends UiElement {
  updateDeveloper(model: UiDeveloperModel): void;
  selectDeveloperTab(tab: UiDeveloperTab): void;
  readonly selectedTab: UiDeveloperTab;
}
export function uiDeveloper(options: UiDeveloperOptions): UiDeveloperElement {
  const available = options.availableTabs ?? UI_DEVELOPER_TABS;
  let model=options.model,selected=options.tab && available.includes(options.tab) ? options.tab : available[0] ?? 'world';
  const invoke=(action:UiDeveloperAction)=>{if(model.canAdministerWorld)options.onAction(action);};
  const button=(action:UiDeveloperAction,label:string)=>uiButton({id:`developer.${action}`,label,layout:{width:'grow',shrink:0},onPress:()=>invoke(action)});
  const previous=button('previous-day','- Day'),next=button('next-day','+ Day');
  const time=uiSlider({id:'developer.time',label:'Time of day',min:0,max:1,step:.01,onChange:value=>{if(model.canAdministerWorld)options.onTime(value);}});
  const weather=button('weather',''),wind=button('wind',''),date=uiText('',{wrap:true});
  const lighting=uiSwitch({id:'developer.lighting-effects',label:'Lighting effects',layout:{width:'grow',shrink:0},onChange:()=>invoke('lighting-effects')});
  const ore=uiSwitch({id:'developer.ore-preview',label:'Cellar ore veins',layout:{width:'grow',shrink:0},onChange:()=>invoke('ore-preview')});
  const protocol=button('render-protocol', options.model.renderProtocolLabel ?? 'Render protocol');
  const lookAt=(look:UiDayLook)=>{if(model.canAdministerWorld)options.onDayLook?.(look);};
  const lookButton=(id:string,label:string,look:UiDayLook)=>uiButton({id:`developer.day-look-${id}`,label,layout:{width:'grow',shrink:0},onPress:()=>lookAt(look)});
  const looks=DAY_LOOKS.map(minutes=>lookButton(String(minutes),`${minutes} min`,{minutes}));
  const lookLength=uiSlider({id:'developer.day-look-minutes',label:'How long is a day, in minutes',min:10,max:600,step:5,value:DAY_LOOKS[0],valueLabel:true,onCommit:minutes=>lookAt({minutes})});
  const lookLater=lookButton('later','Sun + 1 hour',{hoursLater:1}),lookEnd=lookButton('end','End the look',null);
  const lookNote=uiText('',{wrap:true}),lookAct=uiFlex({direction:'row',wrap:true,width:'grow',gap:4},[lookLater,lookEnd]);
  // Two presses: the first says what will happen. Looking at another length asks anew.
  let sure:number|null=null;
  const everybody=uiButton({id:'developer.day-everybody',label:'',layout:{width:'grow',shrink:0},onPress:()=>{
    const minutes=model.dayLook?.minutes??DAY_PROPOSED;
    if(sure===minutes){sure=null;lookAt({everybody:minutes});}else sure=minutes;
    updateDeveloper(model);
  }}),everybodyNote=uiText('',{wrap:true});
  const dayLook=uiFlex({direction:'column',width:'grow',gap:8},[uiText('How long is a day? A look, on your screen only',{wrap:true}),uiFlex({direction:'row',wrap:true,width:'grow',gap:4},looks),lookLength,lookAct,lookNote,everybody,everybodyNote]);
  const page=(children:readonly UiElement[])=>uiScrollArea({gap:8},children);
  const pages:Record<UiDeveloperTab,UiElement>={
    world:page([uiFlex({direction:'row',wrap:true,width:'grow',gap:4},[previous,next]),uiText('Time of day'),time,weather,wind,date,dayLook]),
    player:page([uiText('Player administration has moved to Vespertine Studio.',{wrap:true})]),
    quests:page([uiText('Quest administration has moved to Vespertine Studio.',{wrap:true})]),
    render:page([lighting,ore,protocol,...['Collision bounds','Pathfinding overlay'].map(label=>uiSwitch({label,value:false,disabled:true,layout:{width:'grow',shrink:0}}))]),
  };
  const tabs=uiTabs({id:'developer.pages',label:'Developer pages',value:selected,tabs:available.map(id=>({id,label:sentenceCase(id),content:pages[id]})),onChange:id=>{selected=id as UiDeveloperTab;options.onTab?.(selected);}});
  const frame=uiFrame({id:'game.developer',header:{title:'Developer tools',closable:true,onClose:options.onBack},layout:{width:'grow',height:'grow',...options.layout},children:[tabs,uiButton({label:'Back',size:'sm',onPress:options.onBack,layout:{shrink:0}})]});
  const updateDeveloper=(nextModel:UiDeveloperModel)=>{
    model=nextModel;
    for(const control of [previous,next,time,weather,wind,lighting,ore,protocol,...looks,lookLength,lookLater,lookEnd,everybody])control.setDisabled(!model.canAdministerWorld);
    time.setProps({value:model.timeFraction},false);
    weather.setProps({label:`Weather ${weatherModeName(model.weatherMode)}`,tone:model.raining?'success':'primary'});
    const direction=model.windDirectionMode??'auto';
    wind.setProps({label:`Wind ${direction}${direction==='auto'&&model.windDirectionLabel?` (${model.windDirectionLabel})`:''}`});
    date.setProps({text:`${model.dateLabel} · ${model.timeLabel}`});
    const look=model.dayLook,minutes=look?.minutes??null; dayLook.setStyle({visible:look!==undefined}); lookAct.setStyle({visible:minutes!==null});
    looks.forEach((node,index)=>node.setProps({tone:DAY_LOOKS[index]===minutes?'success':'primary'}));
    if(!lookLength.props['held'])lookLength.setProps({value:minutes??DAY_LOOKS[0]},false);
    lookNote.setProps({text:minutes===null?'Nothing changes for the world or for others.'
      :`Only a look: a day of ${minutes} minutes. Your sun: ${look!.sun}. The world: ${model.timeLabel}, and shops, crops and people keep to it.${model.dynamicLighting===false?' Shadows turn only with Dynamic lighting.':''}`});
    const world=look?.world,wanted=minutes??DAY_PROPOSED,may=world!==undefined&&wanted!==world,alike=may?eveningsAlike(wanted):null;
    const wrong=may&&(wanted<DAY_MINUTES_LIMITS.least||wanted>DAY_MINUTES_LIMITS.most); if(!may||sure!==wanted)sure=null;
    everybody.setStyle({visible:may}); everybodyNote.setStyle({visible:world!==undefined});
    if(wrong)everybody.setDisabled(true);
    everybody.setProps({label:sure===null?`Make a day ${wanted} minutes for everybody`:`Press again: ${wanted} minutes for everybody`,tone:sure===null?'primary':'danger'});
    everybodyNote.setProps({text:`For everybody a day lasts ${world} minutes.${!may?'':wrong?` It can be ${DAY_MINUTES_LIMITS.least} to ${DAY_MINUTES_LIMITS.most}.`
      :`${alike==='hour'?` Good to know: with ${wanted}, whoever plays at the same time each evening always sees the same hour of the day.`
      :alike==='seasons'?` Good to know: with ${wanted}, whoever plays at the same time each evening meets the same few moments of the year again after some days.`:''} Not tuned yet for another length: farm animals, wages of farmhands and workshops, orders of the inn, winter, rain, night quests and night shops.`}${sure===null?'':' The date and the sun go on from where they are.'}`});
    protocol.setStyle({ visible: model.renderProtocolLabel !== undefined }); protocol.setProps({ label: model.renderProtocolLabel ?? '' });
    lighting.setProps({value:model.dynamicLighting ?? model.lightingEffectsDisabled!==true},false);ore.setProps({value:model.cellarOrePreview===true},false);
  };
  updateDeveloper(model);
  return Object.defineProperty(Object.assign(frame,{updateDeveloper,selectDeveloperTab(tab:UiDeveloperTab){if(available.includes(tab))tabs.selectTab(tab);}}),'selectedTab',{get:()=>selected}) as UiDeveloperElement;
}
