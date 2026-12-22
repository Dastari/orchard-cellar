import { drawArt } from '../../art-density.js';
import { paintUiSelector } from './window.js';
import { paintUiSkin } from './art.js';
import type { SkillNodeDefinition } from '@orchard/sim';
import { skillNodeIsImplemented } from '@orchard/sim/skill-trees';
import type { LoadedAsset } from '../../assets.js';
import { containsPoint, type UiPoint, type UiRect } from '../../geometry.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed, uiOffset, type UiStyle } from '../layout/box.js';
import { uiButton } from './button.js';
import { selectAtlasFrame } from '../../sprite.js';
import { drawPixelText, fitPixelText, measurePixelText } from '../../pixel-ui.js';
import { uiText } from './text.js';
export interface UiSkillGraphOptions {
 readonly nodes:readonly SkillNodeDefinition[];readonly ranks:Readonly<Record<string,number>>;readonly selected?:string|null;
 readonly onTabSelected?: () => boolean;
 readonly canLearn?:(id:string)=>boolean; readonly view?: UiSkillGraphView;
 readonly artwork?:Readonly<Record<string,LoadedAsset>>;readonly onSelect:(id:string)=>void;readonly layout?:UiStyle;
}
export interface UiSkillGraphView { readonly zoom: number; readonly pan: UiPoint; readonly fit: boolean }
export interface UiSkillGraphElement extends UiElement { readonly view: UiSkillGraphView; center():void; zoomBy(delta: number): void; updateRanks(ranks:Readonly<Record<string,number>>,selected:string|null):void }
/** Skills retain their authored graph coordinates. Arranged slot rectangles also
 * define the connector endpoints; hit testing never uses a second projection. */
/** Connector inks on parchment: learned paths green, open paths warm brown, unbuilt paths dotted and faint. */
export const SKILL_LINK_INKS = Object.freeze({ owned: '#3e8948', open: '#b86f50', planned: '#d9a47a' });

// Keep names clear of the actual connector segments. Using an entire
// diagonal's bounds would obscure the labels at a fork in the tree.
type SkillLink = { top: UiPoint; bottom: UiPoint };
export function skillCaptionRects(bounds: UiRect, slots: readonly UiRect[], links: readonly SkillLink[], widths: readonly number[], sideLabels = false, heights?: readonly number[]) {
 const occupied = [...slots];
 // In tall trees, a name between two columns can look like it belongs
 // to either icon. Prefer a centred caption when the tiers leave room.
 const tiers = [...new Set(slots.map(slot => slot.y))].sort((a, b) => a - b);
 const tierSpace = tiers.some((y, i) => i > 0 && y - tiers[i - 1]! >= 58);
 return slots.map((slot, index) => {
  const width = widths[index]!;
  const height = heights?.[index] ?? 8;
  const middle = Math.round(slot.y + (slot.height - height) / 2);
  // Move above a diagonal leaving the slot if the central caption would cross it.
  const positions = sideLabels ? [middle, middle - 6].map(y => ({ x: slot.x + slot.width + 4, y })) : [
   { x: slot.x + slot.width + 6, y: middle },
   { x: slot.x - width - 6, y: middle },
  ];
  const center = slot.x + slot.width / 2;
  if (!sideLabels && center < bounds.x + bounds.width / 2) positions.reverse();
  const fromSlot = (point: UiPoint) => point.x === center && point.y === slot.y + 15;
  const branches = links.filter(link => fromSlot(link.top) && link.bottom.y > link.top.y);
  if (tiers.length > 1 && branches.length <= 1) {
   const below = { x: Math.round(center - width / 2), y: slot.y + slot.height + 5 };
   if (tierSpace) positions.unshift(below);
   else positions.push(below);
  }
  if (tiers.length > 1 && !branches.length && links.some(link => fromSlot(link.bottom))) {
   // At the foot of a fork, keep the caption below the incoming diagonals.
   positions.push({ x: slot.x + slot.width + 6, y: middle + 6 });
  }
  for (const { x, y } of positions) {
   if (x < bounds.x + 4 || x + width > bounds.x + bounds.width - 4 ||
       y < bounds.y + 4 || y + height > bounds.y + bounds.height - 4) continue;
   if (occupied.some(r => x < r.x + r.width + 4 && x + width + 4 > r.x &&
       y < r.y + r.height + 4 && y + height + 4 > r.y)) continue;
   if (links.some(({ top, bottom }) => {
    // A short break in this slot's own stem lets the name sit directly
    // below its icon. Never mask an unrelated connector or a fork.
    if (y > slot.y + slot.height && fromSlot(top)) return false;
    if (bottom.y < y - 4 || top.y > y + height + 4) return false;
    const span = bottom.y - top.y;
    const at = (h: number) => top.x + (bottom.x - top.x) * (h - top.y) / span;
    const a = span ? at(Math.max(top.y, y - 4)) : top.x;
    const b = span ? at(Math.min(bottom.y, y + height + 4)) : bottom.x;
    return Math.min(a, b) <= x + width + 4 && Math.max(a, b) >= x - 4;
   })) continue;
   const caption = { x, y, width, height };
   occupied.push(caption);
   return caption;
  }
  return null;
 });
}

export function uiSkillGraph(options:UiSkillGraphOptions):UiSkillGraphElement {
 let ranks=options.ranks, selected=options.selected??null, zoom=options.view?.zoom??.65, pan:UiPoint=options.view?.pan??{x:0,y:0},fit=options.view?.fit??true;
 let drag:{start:UiPoint;pan:UiPoint;pointer: number}|null=null,layoutKey='';
 let nodeDrag: { start: UiPoint; pan: UiPoint } | null = null;
 const nodes=options.nodes,bounds=nodes.length?{minX:Math.min(...nodes.map(n=>n.position[0])),maxX:Math.max(...nodes.map(n=>n.position[0])),minY:Math.min(...nodes.map(n=>n.position[1])),maxY:Math.max(...nodes.map(n=>n.position[1]))}:{minX:0,maxX:0,minY:0,maxY:0};
 // Leave a gutter between selectable slots even on the densest branch.
 let minimumZoom = .35;
 for (const [index, node] of nodes.entries()) {
  for (const other of nodes.slice(index + 1)) {
   const dx = Math.abs(node.position[0] - other.position[0]);
   const dy = Math.abs(node.position[1] - other.position[1]);
   minimumZoom = Math.max(minimumZoom, Math.min(1.4, 32 / dx, 35 / dy));
  }
 }
 const root = nodes.find(node => node.root);
 const columns = [...new Set(nodes.map(node => node.position[0]))].sort((a,b) => a-b);
 // A compact branch needs a slot, two four-pixel gutters and its longest name.
 const names = nodes.map(node => [node.name]);
 const shortNames = nodes.map(node => {
  const words = node.name.split(' ');
  return !node.root && words.length === 2 ? words : [node.name];
 });
 const columnsFor = (labels: string[][]) => columns.map(x => 36 + Math.max(0,
  ...nodes.flatMap((node, i) => node.root || node.position[0] !== x ? [] : labels[i]!.map(word => measurePixelText(word)))));
 const singleLine = columnsFor(names), wrapped = columnsFor(shortNames);
 const requiredWidth = (sizes: number[]) => sizes.reduce((a, b) => a + b, 4);
 let lines = names;
 let sideLabels = false;
 let hoveredId: string | undefined, focusedId: string | undefined;
 const cells=new Map<string,UiElement>();
 let captionKey = '';
 let captions: ReturnType<typeof skillCaptionRects> = [];
 const graph=new UiElement({id:'skills.graph',kind:'skill-graph',label:'Skill graph',props:{singlePointer:true},focusable:true,pointerMode:'capture',style:{width:'grow',height:'grow',...options.layout},
  onArrange(element) {
   const { width, height } = element.contentRect;
   const spanX = Math.max(1, bounds.maxX - bounds.minX), spanY = Math.max(1, bounds.maxY - bounds.minY);
   const fitZoom = Math.max(minimumZoom, Math.min(1.2, (width - 48) / spanX, (height - 48) / spanY));
   if (fit) zoom = fitZoom;
   // When the tiers are too close for captions underneath, reserve a
   // text column beside each stack of icons. Keep authored column order.
   const wrap = width < requiredWidth(singleLine);
   const columnWidths = wrap ? wrapped : singleLine;
   const spare = (width - requiredWidth(columnWidths)) / columns.length;
   sideLabels = height < 230 && columns.length > 1 && spare >= 0 &&
    columnWidths.every(size => (size + spare) * minimumZoom / fitZoom >= 32);
   lines = sideLabels && wrap ? shortNames : names;
   const spread = Math.max(1, Math.min(2, (width - 48) / (spanX * fitZoom)));
   zoom = Math.max(zoom, minimumZoom);
   const key = `${width}:${height}:${zoom}:${pan.x}:${pan.y}`;
   if (layoutKey === key) return;
   layoutKey = key;
   // If a tree cannot fit, keep its starting node within reach at neutral pan.
   const origin = (mid: number, start: number, extent: number, scale: number) => {
    const limit = Math.max(0, extent / 2 - 22) / scale;
    return Math.max(start - limit, Math.min(start + limit, mid));
   };
   const cx = origin((bounds.minX + bounds.maxX) / 2, root?.position[0] ?? nodes[0]?.position[0] ?? 0, width, zoom * spread);
   const cy = origin((bounds.minY + bounds.maxY) / 2, root?.position[1] ?? nodes[0]?.position[1] ?? 0, height, zoom);
   let left = 4;
   const offsets = new Map<number, number>();
   if (sideLabels) columns.forEach((column, i) => {
    offsets.set(column, left + 14 + spare / 2 - width / 2);
    left += columnWidths[i]! + spare;
   });
   for (const node of nodes) {
    const dx = sideLabels ? offsets.get(node.position[0])! * zoom / fitZoom : (node.position[0] - cx) * zoom * spread;
    const x = width / 2 + pan.x + dx - 14;
    const y = height / 2 + pan.y + (node.position[1] - cy) * zoom - 15;
    cells.get(node.id)?.setStyle({ inset: { left: uiOffset(x), top: uiOffset(y) } });
   }
   element.setProps({ zoom, pan }, false);
  },
  onPointer(event){
   if(event.type==='down'&&event.button===0){drag={start:event.point,pan,pointer:event.pointerId};event.capture();return true;}
   if(drag?.pointer!==event.pointerId)return false;
   if(event.type==='move'){fit=false;pan={x:drag.pan.x+event.point.x-drag.start.x,y:drag.pan.y+event.point.y-drag.start.y};graph.invalidate();return true;}
   if(event.type==='up'||event.type==='cancel'){drag=null;event.release();return true;}return false;
  },
  onWheel(event){if(!event.deltaY)return false;zoomBy(event.deltaY<0?.1:-.1);return true;},
  onKey(event){
   if(event.key==='0'||event.key==='Home'){center();return true;}
   if(event.key==='+'||event.key==='='||event.key==='-'){zoomBy(event.key==='-'?-.1:.1);return true;}
   const delta=event.key==='ArrowLeft'?[-20,0]:event.key==='ArrowRight'?[20,0]:event.key==='ArrowUp'?[0,-20]:event.key==='ArrowDown'?[0,20]:null;
   if(!delta)return false;fit=false;pan={x:pan.x+delta[0]!,y:pan.y+delta[1]!};graph.invalidate();return true;
  },
  paint(element, { context, art }) {
   const r = element.rect;
   const key = `${layoutKey}:${r.x}:${r.y}`;
   const links: SkillLink[] | undefined = art && key !== captionKey ? [] : undefined;
   context.fillStyle = '#d99c70';
   context.fillRect(r.x, r.y, r.width, r.height);
   context.fillStyle = '#ffe1b5';
   context.fillRect(r.x + 1, r.y + 1, r.width - 2, r.height - 2);
   for (const node of nodes) {
    const from = cells.get(node.id)!;
    for (const id of node.connects) {
     const to = cells.get(id), other = nodes.find(n => n.id === id);
     if (!to || !other || (node.id > id && other.connects.includes(node.id))) continue;
     const live = skillNodeIsImplemented(node) && skillNodeIsImplemented(other);
     const owned = (node.root || (ranks[node.id] ?? 0) > 0) && (other.root || (ranks[id] ?? 0) > 0);
     const highlighted = selected === id || selected === node.id;
     context.strokeStyle = highlighted ? '#793f39' : live ? (owned ? SKILL_LINK_INKS.owned : SKILL_LINK_INKS.open) : SKILL_LINK_INKS.planned;
     context.lineWidth = highlighted ? 3 : 2;
     context.setLineDash(live ? [] : [3, 3]);
     context.beginPath();
     context.moveTo(from.rect.x + 14, from.rect.y + 15);
     context.lineTo(to.rect.x + 14, to.rect.y + 15);
     context.stroke();
     if (links) {
      const a = { x: from.rect.x + 14, y: from.rect.y + 15 };
      const b = { x: to.rect.x + 14, y: to.rect.y + 15 };
      links.push(a.y <= b.y ? { top: a, bottom: b } : { top: b, bottom: a });
     }
    }
   }
   context.setLineDash([]);
   if (!art) return;
   if (links) {
    captions = skillCaptionRects(r, nodes.map(node => cells.get(node.id)!.rect), links,
      lines.map(words => Math.max(...words.map(word => measurePixelText(word, 1, art.pixel.font)))),
      sideLabels, lines.map(words => words.length * 10 - 2));
    captionKey = key;
   }
   captions.forEach((caption, index) => {
    if (!caption) return;
    const node = nodes[index]!;
    const color = selected === node.id ? '#792d23' : skillNodeIsImplemented(node) ? '#3f2832' : '#835748';
    if (caption.y > cells.get(node.id)!.rect.y + 30) {
     context.fillStyle = '#ffe1b5';
     context.fillRect(caption.x - 2, caption.y - 2, caption.width + 4, caption.height + 4);
    }
    lines[index]!.forEach((line, i) => drawPixelText(context, art.pixel, line, caption.x, caption.y + 10 * i, { color }));
   });
  },
  paintOverlay(element, { context, art }) {
   const id = hoveredId ?? focusedId;
   const cell = id && cells.get(id);
   if (!art || !cell || id === selected || !cell.clip.width || !cell.clip.height || drag || nodeDrag) return;
   const r = element.rect;
   const label = fitPixelText(cell.label, r.width - 10, 1, art.pixel.font);
   const width = measurePixelText(label, 1, art.pixel.font) + 8;
   const x = Math.max(r.x, Math.min(r.x + r.width - width, cell.rect.x + 14 - Math.floor(width / 2)));
   const y = cell.rect.y >= r.y + 16 ? cell.rect.y - 16 : Math.min(r.y + r.height - 14, cell.rect.y + 33);
   context.fillStyle = '#3f2832';
   context.fillRect(x, y, width, 14);
   drawPixelText(context, art.pixel, label, x + 4, y + 3, { color: '#fff6e0' });
  },
 });
 for (const node of nodes) {
  const icon = new UiElement({ kind: 'skill-icon', style: { position: 'absolute', width: 'grow', height: 'grow' },
   paint(element, { context }) {
    const state = element.parent?.props['skillState'];
    const asset = options.artwork?.[node.id];
    const source = asset && (selectAtlasFrame(asset.metadata, 'base', 0) ?? selectAtlasFrame(asset.metadata, 'idle', 0));
    const r = element.rect;
    if (asset && source) {
     const factor = Math.min(16 / source.width, 16 / source.height);
     const width = Math.max(1, Math.round(source.width * factor)), height = Math.max(1, Math.round(source.height * factor));
     context.save();
     context.globalAlpha *= state === 'placeholder' ? .42 : state === 'locked' ? .55 : state === 'available' ? .9 : 1;
     drawArt(context, asset.image, source.x, source.y, source.width, source.height,
      Math.round(r.x + (r.width - width) / 2), r.y + 4, width, height);
     context.restore();
    }
   },
  });
  let offerLearn = false;
  const button = uiButton({ id: `skill:${node.id}`, label: '', ariaLabel: node.name,
   onPress: () => { offerLearn = true; selected = node.id; updateRanks(ranks, selected); options.onSelect(node.id); },
   drag: { threshold: 4, onMove(point, active) {
    if (!nodeDrag) nodeDrag = { start: point, pan };
    if (active) { fit = false; pan = { x: nodeDrag.pan.x + point.x - nodeDrag.start.x, y: nodeDrag.pan.y + point.y - nodeDrag.start.y }; graph.invalidate(); }
   }, onEnd() { nodeDrag = null; } },
   children: [icon], layout: { position: 'absolute', padding: 0, width: uiFixed(28), height: uiFixed(31) } });
  const slot = new UiElement({ ...button.hooks, children: [...button.children],
   onKeyCapture(event) {
    return event.key === 'Tab' && !event.shiftKey && offerLearn && selected === node.id && Boolean(options.onTabSelected?.());
   },
   onKey(event, element) { if (event.repeat && (event.key === 'Enter' || event.key === ' ')) return true; return button.hooks.onKey?.(event, element) ?? false; },
   onHover(hovered) { hoveredId = hovered ? node.id : hoveredId === node.id ? undefined : hoveredId; },
   onFocus(focused, element, source) {
    if (!focused) offerLearn = false;
    focusedId = focused && source === 'keyboard' ? node.id : undefined;
    if (!focused || source !== 'keyboard') return;
    const r = element.rect, clip = graph.contentRect;
    if (containsPoint(clip, { x: r.x, y: r.y }) && containsPoint(clip, { x: r.x + r.width - 1, y: r.y + r.height - 1 })) return;
    fit = false; pan = { x: pan.x + clip.x + clip.width / 2 - r.x - r.width / 2, y: pan.y + clip.y + clip.height / 2 - r.y - r.height / 2 }; graph.invalidate();
   },
   // Nodes are item slots: green once learned, gold when learnable, plain when locked, faded while unbuilt.
   paint(element, { context, art, hovered, focused }) {
    if (!art) return; const state = element.props['skillState'], r = element.rect;
    context.save(); if (state === 'placeholder') context.globalAlpha *= .45;
    paintUiSkin(context, art.skin.slot, state === 'owned' ? 'slot.uncommon.0' : state === 'available' ? 'slot.legendary.0' : 'slot.idle.0', r);
    context.restore();
    if (element.props['pressed'] || element.props['selected']) paintUiSelector(context, art.skin.selector, 'confirm', r);
    else if (hovered || focused) paintUiSelector(context, art.skin.selector, 'neutral', r);
   },
  });
  cells.set(node.id, slot);
  if (node.maxRank > 1) slot.append(uiText('', { id: `skill-rank:${node.id}`, align: 'center', outline: true,
   layout: { position: 'absolute', inset: { left: 0, right: 0, bottom: 0 }, height: uiFixed(10) } }));
  graph.append(slot);
 }

 const zoomBy=(delta:number)=>{fit=false;zoom=Math.max(minimumZoom,Math.min(1.4,zoom+delta));graph.invalidate();};
 const center=()=>{pan={x:0,y:0};fit=true;graph.invalidate();};
 const updateRanks = (next: Readonly<Record<string, number>>, selection: string | null) => {
  ranks = next; selected = selection;
  for (const node of nodes) {
   const rank = node.root ? 1 : ranks[node.id] ?? 0;
   const state = !skillNodeIsImplemented(node) ? 'placeholder' : rank > 0 ? 'owned' : options.canLearn?.(node.id) ? 'available' : 'locked';
   const tone = state === 'owned' ? 'success' : state === 'available' ? 'warning' : state === 'placeholder' ? 'muted' : 'neutral';
   const cell = cells.get(node.id)!;
   cell.setProps({ selected: node.id === selected, skillState: state, tone });
   cell.label = node.root ? `${node.name}: owned root` : `${node.name}: ${state}, rank ${rank}/${node.maxRank}`;
   cell.children.find(child => child.id === `skill-rank:${node.id}`)?.setProps({ text: `${rank}/${node.maxRank}` });
  }
  graph.invalidate();
 };
 updateRanks(ranks,selected);return Object.defineProperty(Object.assign(graph,{center,zoomBy,updateRanks}),'view',{get:():UiSkillGraphView=>({zoom,pan:{...pan},fit})}) as UiSkillGraphElement;
}
