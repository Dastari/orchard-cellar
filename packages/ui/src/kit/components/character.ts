import { paintUiHeadingRule, uiHeading } from './parts.js';
import { paintUiSkin } from './art.js';
import { BOOTSTRAP_PROGRESSION } from '@orchard/sim/progression';
import { paintUiCharacterPortrait } from './character-portrait.js';
import type { LoadedAsset } from '../../assets.js';
import type { ContentRegistry, Direction, PlayerAppearanceSelection } from '@orchard/sim';
import { skillLevelForExperience, skillExperienceForLevel } from '@orchard/sim/skill-trees';
import { ATTRIBUTE_IDS } from '@orchard/sim/stats';
import { characterUnspentSkillPoints, type CharacterEquipmentItem, type CharacterScreenModel } from '../../character-screen.js';
import type { UiRect } from '../../geometry.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import { uiButton } from './button.js';
import { uiFlex, uiScrollArea } from './layout.js';
import { uiGlyphButton } from './window.js';
import { drawPixelText, fitPixelText, measurePixelText } from '../../pixel-ui.js';
import { uiBookBar, uiGameBook, uiGameBookPage, uiLedgerRow, uiPageLabel, type UiGameBookChapter } from './character-book.js';
import { uiText } from './text.js';
import { uiPaperDoll, type UiSlotOptions } from './inventory.js';
import { uiViewport } from './viewport.js';
import type { UiBookMark, UiBookPage } from './book-window.js';
export interface UiCharacterOptions {
  readonly onKey?: (key: string, repeat: boolean) => boolean;
  readonly model: CharacterScreenModel; readonly asset?: (name:string)=>LoadedAsset|undefined; readonly artwork?: UiSlotOptions['artwork'];
  /** The look to show while the player is choosing one on the Looks page; without it the one of the model. */
  readonly shown?: () => PlayerAppearanceSelection;
  /** The player's own face, on the tab of the Looks page. */
  readonly face?: UiBookMark;
  readonly onNavigate?: (chapter: UiGameBookChapter)=>void; readonly onOpenSkills?: () => void; readonly onClose?:()=>void;
  /** Leaf size of the book spread (see uiGameBookPage). */
  readonly page?: UiBookPage;
  readonly renderPortrait?: (context:CanvasRenderingContext2D,appearance:PlayerAppearanceSelection,facing:Direction,bounds:UiRect)=>void;
  /** Icon only, in the slot's icon well: the kit slot draws the count and wear bar. */
  readonly renderEquipment?: (context: CanvasRenderingContext2D, bounds: UiRect, item: CharacterEquipmentItem) => void;
  /** The live content registry, so equipment wear bars read authored (published or Studio) durability. */
  readonly contentRegistry?: () => ContentRegistry | undefined;
  readonly layout?:UiStyle;
}
export interface UiCharacterElement extends UiElement { updateCharacter(model:CharacterScreenModel):void; focusCharacter(): void; setPage(page: UiBookPage): void;
  /** The look being chosen has changed. */
  refreshAppearance(): void }
const TRACKS = [['farming', 'Farming', 'Farmer'], ['explorer', 'Journeyman', 'Explorer'], ['combat', 'Combat', 'Fighter'], ['magic', 'Magic', 'Mage'], ['industry', 'Industry', 'Engineer']] as const;
const ATTRIBUTE_NAMES = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intellect', wis: 'Wisdom', cha: 'Charisma' } as const;
const INK = '#3f2832', MUTED = '#7a4632';
/** Character chapter of the player's book: name, level and paper doll that turns on the left leaf;
 * attributes, vitals, professions and effects on the right. */
export function uiCharacter(options:UiCharacterOptions):UiCharacterElement {
  let model=options.model, facing=0, detailsKey='', skillsPoints = -1;
  const shown = (): PlayerAppearanceSelection => options.shown?.() ?? model.appearance;
  let professionsHead: UiElement | null = null;
  const makeProfessionsHead = (unspent: number): UiElement => {
    const star = new UiElement({ kind: 'skills-star', style: { width: 'grow', height: 'grow' },
      paint(element, { context, art }) {
        if (!art || art.missingArt) return;
        const r = element.rect, top = r.y + Math.floor((r.height - 12) / 2);
        paintUiSkin(context, art.skin.icon, 'chapter.skills', { x: r.x + 5, y: top, width: 12, height: 12 });
      } });
    const countText = unspent > 99 ? '99+' : String(unspent);
    const badge = unspent > 0 ? new UiElement({ id: 'character.skills.points', kind: 'skills-points-mark', label: `${unspent} ${unspent === 1 ? 'point' : 'points'} to spend`,
      props: { points: unspent }, style: { width: 'grow', height: 'grow' },
      paint(element, { context, art }) {
        if (!art) return;
        const r = element.rect, tw = measurePixelText(countText, 1, art.pixel.font);
        const bw = Math.max(10, tw + 4), bh = 10, bx = r.x + r.width - bw - 4, by = r.y + Math.floor((r.height - bh) / 2);
        context.fillStyle = '#0a2028'; context.fillRect(bx, by, bw, bh);
        context.fillStyle = '#1f7a45'; context.fillRect(bx + 1, by + 1, bw - 2, bh - 2);
        context.fillStyle = '#a8e56c'; context.fillRect(bx + 1, by + 1, bw - 2, 1);
        drawPixelText(context, art.pixel, countText, bx + Math.floor((bw - tw) / 2), by + 2, { color: '#ffffff' });
      } }) : undefined;
    const button = uiButton({
      id: 'character.skills',
      label: 'Skills',
      ariaLabel: unspent > 0 ? `Skills (${unspent} ${unspent === 1 ? 'point' : 'points'} to spend)` : 'Skills',
      size: 'sm',
      tone: 'primary',
      leading: star,
      ...(badge ? { trailing: badge } : {}),
      layout: { shrink: 0 },
      onPress: () => options.onOpenSkills?.(),
    });
    return uiFlex({ id: 'character.professions.header', direction: 'row', gap: 4, align: 'center', alignSelf: 'stretch', shrink: 0 }, [
      uiHeading('Professions', { icon: 'tools', layout: { width: 'grow', alignSelf: 'center' } }),
      button,
    ]);
  };
  const facings:readonly Direction[]=['down','right','up','left'];
  const topTrack = (next: CharacterScreenModel) => TRACKS.map(([track, , title]) => ({ title, level: skillLevelForExperience(next.tracks.find(entry => entry.track === track)?.experience ?? 0n, next.progression) }))
    .reduce((best, entry) => entry.level > best.level ? entry : best);
  const heading = new UiElement({ kind: 'page-heading', label: model.displayName, style: { height: uiFixed(30), shrink: 0, alignSelf: 'stretch' },
    paint(element, { context, art }) {
      if (!art) return; const r = element.rect, top = topTrack(model);
      const name = fitPixelText(model.displayName, r.width - 4, 1, art.pixel.headerFont), caption = `Level ${top.level} ${top.title}`;
      drawPixelText(context, art.pixel, name, r.x + Math.floor((r.width - measurePixelText(name, 1, art.pixel.headerFont)) / 2), r.y, { font: 'header', color: INK });
      drawPixelText(context, art.pixel, caption, r.x + Math.floor((r.width - measurePixelText(caption, 1, art.pixel.font)) / 2), r.y + 17, { color: MUTED });
      paintUiHeadingRule(context, r.x + 8, r.y + r.height - 3, r.width - 16);
    } });
  const details=uiFlex({direction:'column',gap:4,alignSelf:'stretch'});
  const portrait=uiViewport({label:'Character preview',render:(context,bounds)=>{if(options.renderPortrait)options.renderPortrait(context,shown(),facings[facing]!,bounds);else if(options.asset)paintUiCharacterPortrait(context,shown(),facings[facing]!,bounds,options.asset,`character:${model.playerId}`);}});
  // The wearer stands in the paper doll's own well, between the armour and accessory columns.
  const equipment=uiPaperDoll({id:'character.equipment',container:'equipment',slotSize:'sm',artwork:options.artwork,portrait,contentRegistry:options.contentRegistry,
    stack:index=>model.equipment.find(item=>item.slot===index)??null,
    renderContent: options.renderEquipment ? (context, bounds, _stack, index) => {
      const item = model.equipment.find(item => item.slot === index);
      if (item) options.renderEquipment!(context, bounds, item);
    } : undefined,
  });
  // Equipment remains read-only, including slots with no authored insertion kinds.
  const slots = (node: UiElement): UiElement[] => node.kind === 'slot' ? [node] : node.children.flatMap(slots);
  if (options.renderEquipment) for (const slot of slots(equipment)) slot.setDisabled(false);
  const turn=(step:number)=>{facing=(facing+step+4)%4;portrait.invalidate();};
  const left=uiScrollArea({id:'character.figure',width:'grow',height:'grow',scrollStyle:'wood',gap:4,align:'center'},[heading,equipment,
    uiFlex({direction:'row',gap:4,align:'center'},[characterGlyph('character.turn.left','glyph.previous','Turn left',()=>turn(-1)),uiText('Turn',{role:'caption'}),characterGlyph('character.turn.right','glyph.next','Turn right',()=>turn(1))])]);
  const right=uiScrollArea({id:'character.content',width:'grow',height:'grow',scrollStyle:'wood'},[details]);
  const book=uiGameBook({id:'game.character',active:'character',left,right,page:options.page??uiGameBookPage(640,400),first:()=>212,face:options.face,onNavigate:options.onNavigate,onClose:options.onClose});
  // The leaf keeps 18 px for its scroll bar.
  const setPage = (page: UiBookPage) => { book.setBookPage(page); equipment.fitWidth(page.width - 18); };
  equipment.fitWidth((options.page ?? uiGameBookPage(640, 400)).width - 18);
  const frame = new UiElement({ id: 'game.character.host', kind: 'character-screen', children: [book],
    style: { display: 'flex', justify: 'center', align: 'center', width: 'grow', height: 'grow', zLayer: 'modal' }, props: { touchScroll: true, singlePointer: true },
    onKeyCapture(event) { if (options.onKey?.(event.key, event.repeat === true)) return true; if (event.key !== 'Escape') return false; if (!event.repeat) options.onClose?.(); return true; } });
  const updateCharacter=(next:CharacterScreenModel):void=>{
    if (next.playerId !== model.playerId) facing = 0;
    model=next;heading.label=next.displayName;heading.invalidate();portrait.invalidate();equipment.invalidate();
    const key=JSON.stringify(next,(_key,value)=>typeof value==='bigint'?value.toString():value);if(key===detailsKey)return;detailsKey=key;
    const unspent = characterUnspentSkillPoints(next);
    const keepHead = professionsHead !== null && skillsPoints === unspent;
    for (const child of [...details.children]) {
      if (keepHead && child === professionsHead) details.remove(child);
      else child.dispose();
    }
    if (!keepHead) { professionsHead = makeProfessionsHead(unspent); skillsPoints = unspent; }
    details.append(uiPageLabel('Attributes', 'list'));
    for(const id of ATTRIBUTE_IDS){
      const base=next.baseAttributes[id],resolved=next.resolvedAttributes[id],delta=resolved-base;
      details.append(uiLedgerRow(ATTRIBUTE_NAMES[id],String(resolved),delta?{delta,tooltip:`${ATTRIBUTE_NAMES[id]} ${base} base, ${delta>0?'+':''}${delta} from equipment`}:{}));
    }
    details.append(uiPageLabel('Vitals', 'drop'));
    for(const [label,current,max,colour] of [['Health',next.health,next.maxHealth,'red'],['Mana',next.mana,next.maxMana,'blue'],['Vigour',next.vigour,next.maxVigour,'green']]as const)
      details.append(uiBookBar(label,Math.max(0,Math.ceil(current/100)),Math.max(1,Math.ceil(max/100)),colour));
    details.append(professionsHead!);
    for(const [track,label] of TRACKS){
      const xp=next.tracks.find(entry=>entry.track===track)?.experience??0n,level=skillLevelForExperience(xp, next.progression),start=skillExperienceForLevel(level, next.progression),end=skillExperienceForLevel(level + 1, next.progression);
      const capped=level>=(next.progression??BOOTSTRAP_PROGRESSION).levelCap;
      details.append(uiBookBar(label,capped?1:Number(xp-start),capped?1:Math.max(1,Number(end-start)),'gold',capped?`Lv ${level} Max`:`Lv ${level}`));
    }
    details.append(uiPageLabel('Effects', 'clock')).append(uiText(next.effects.length?next.effects.join(', '):'None',{wrap:true,layout:{alignSelf:'stretch'}}));
  };updateCharacter(model);return Object.assign(frame,{updateCharacter,setPage,refreshAppearance:()=>{portrait.invalidate();},focusCharacter:()=>{
    book.setStyle({ visible: true });
    const find = (node: UiElement): UiElement | undefined => node.id === 'character.turn.right' ? node : node.children.map(find).find(Boolean);
    find(frame)?.requestFocus();
  }});
}
/** Glyph stepper for the book pages; ignores key auto-repeat like the rest of the character controls. */
function characterGlyph(id: string, glyph: string, label: string, onPress: () => void): UiElement {
  const button = uiGlyphButton({ id, glyph, label, chrome: 'none', onPress });
  return new UiElement({ ...button.hooks, onKey(event, element) {
    if (event.repeat && (event.key === 'Enter' || event.key === ' ')) return true;
    return button.hooks.onKey?.(event, element) ?? false;
  } });
}
