import { contentDraftPublisher } from '../content-draft.js';
import { StudioAssetPreview } from '../../shell/asset-preview.js';
import {
  bootstrapContentDefinitions,
  MAX_CONTENT_DEFINITION_BYTES,
  type SupportedContentDefinition,
  type TilesetContentDefinition,
} from '@orchard/sim';
import { CanvasTextEditor, ui, uiFixed, type UiTone } from '@orchard/ui/studio';
import type { StudioCanvasToolContext, StudioCanvasToolSurface } from '../../shell/canvas-tool.js';
import { studioLiveContentSnapshot, studioLiveContentStatusSurface } from '../../shell/live-content-readiness.js';

import { createTileEditorModel, type TileEditorAccess, type TileEditorModel } from './model.js';

interface TilesCanvasState {
  model: TileEditorModel;
  syncedJson: string;
  definitions: readonly SupportedContentDefinition[];
  tilesets: readonly TilesetContentDefinition[];
  readonly json: CanvasTextEditor;
  selectedAudition: string | null;
  selectedFixture: string | null;
  mutationSequence: number;
  tab: string;
  confirmDiscard: boolean;
  art: StudioAssetPreview;
}

function definitionsFrom(context: StudioCanvasToolContext): readonly SupportedContentDefinition[] {
  const snapshot = studioLiveContentSnapshot(context.controller.liveAdapter());
  return snapshot.mode === 'offline' ? bootstrapContentDefinitions() : snapshot.definitions ?? [];
}

function accessFrom(context: StudioCanvasToolContext): TileEditorAccess {
  const live = context.controller.liveAdapter();
  if (live === null || !live.view().connected) return 'anonymous';
  return context.route.access === 'write' ? 'write' : 'read_only';
}

function modelFor(
  context: StudioCanvasToolContext,
  definition: TilesetContentDefinition,
  definitions: readonly SupportedContentDefinition[],
): TileEditorModel {
  const live = context.controller.liveAdapter();
  const access = accessFrom(context);
  return createTileEditorModel({ definition, definitions, access,
    baseRevision: live?.view().contentHead?.revision ?? 0n,
    ...(access === 'write' && live?.publishContentChangeSet !== undefined ? {
      createPublishAdapter: () => contentDraftPublisher(context),
    } : {}),
  });
}

function createState(context: StudioCanvasToolContext): TilesCanvasState {
  const definitions = definitionsFrom(context);
  const tilesets = definitions.filter((entry): entry is TilesetContentDefinition => entry.kind === 'tileset');
  if (tilesets.length === 0) throw new Error('tile_editor_no_tilesets');
  const model = modelFor(context, tilesets[0]!, definitions);
  return { model, definitions, tilesets, syncedJson: '', json: new CanvasTextEditor({
      // The wire limit applies to compact JSON; the editor shows indented JSON.
      // Always retain complete existing definitions, with room for author edits.
      maxLength: Math.max(MAX_CONTENT_DEFINITION_BYTES * 4, ...tilesets.map(definition => JSON.stringify(definition, null, 2).length)),
      multiline: true,
    }),
    selectedAudition: null, selectedFixture: null, mutationSequence: 0, tab: 'fixtures', confirmDiscard:false, art:new StudioAssetPreview(context.invalidate) };
}

export function buildTilesCanvasTool(context: StudioCanvasToolContext): StudioCanvasToolSurface {
  const content = studioLiveContentSnapshot(context.controller.liveAdapter());
  if (content.mode === 'loading' || content.mode === 'unavailable') {
    return studioLiveContentStatusSurface(content);
  }
  const view = context.controller.liveAdapter()?.view();
  const key = `tiles-canvas:${context.controller.session.snapshot().environment}:${view?.identity ?? 'anonymous'}:${accessFrom(context)}:${content.mode}`;
  const state = context.controller.toolState(key, () => createState(context));
  if (state.art.disposed) state.art = new StudioAssetPreview(context.invalidate);
  const pending = state.json.snapshot().value !== state.syncedJson;
  if (content.definitions && view?.contentHead) {
    state.definitions = content.definitions;
    state.tilesets = content.definitions.filter(entry => entry.kind === 'tileset');
    state.model.receiveHead(content.definitions, view.contentHead.revision, pending);
  }
  const snapshot = state.model.snapshot();
  const json = JSON.stringify(snapshot.definition, null, 2);
  if (!pending && state.syncedJson !== json) {
    state.json.setValue(json);
    state.syncedJson = json;
  }
  const report=(title:string,error:unknown)=>{context.controller.notifications.push('error',title,error instanceof Error?error.message:String(error));context.invalidate();};
  const button=(id:string,label:string,onPress:()=>void,disabled=false,tone:UiTone='primary')=>ui.button({id:`tiles-${id}`,label,disabled,tone,layout:{width:'grow'},onPress:()=>{try{onPress();}catch(error){report(label,error);}}});
  const choose=(offset:number)=>{
    if (state.tilesets.length === 0 || pending || snapshot.dirty) return;
    const index=state.tilesets.findIndex(({id})=>id===state.model.snapshot().definition.id),next=state.tilesets[(index+offset+state.tilesets.length)%state.tilesets.length]!;
    state.model=modelFor(context,next,state.definitions);state.syncedJson=JSON.stringify(next,null,2);state.json.setValue(state.syncedJson);state.selectedAudition=null;state.selectedFixture=null;context.invalidate();
  };
  const readOnly=snapshot.access==='read_only';
  const locked = readOnly || pending;
  const controls=ui.flex({width:'grow',gap:8},[
    ui.select({id:'tiles-family',label:'Tile family',disabled:pending || snapshot.dirty,value:snapshot.definition.id,
      options:state.tilesets.map(entry=>({value:entry.id,label:entry.familyId.replaceAll('_',' ').replace(/^./u,char=>char.toUpperCase())})),
      onChange:value=>choose(state.tilesets.findIndex(entry=>entry.id===value)-state.tilesets.findIndex(entry=>entry.id===snapshot.definition.id))}),
    ...(pending ? [button('review','Review JSON',()=>{state.tab='json';context.invalidate();})] : []),
    ...(pending || snapshot.dirty ? [
      button('discard',state.confirmDiscard?'Confirm discard':'Discard edits',()=>{
        if (!state.confirmDiscard) { state.confirmDiscard=true; context.invalidate(); return; }
        const source = state.tilesets.find(entry=>entry.id===snapshot.definition.id);
        if (!source) throw new Error('Original family unavailable');
        state.model=modelFor(context,source,state.definitions);
        state.syncedJson=JSON.stringify(source,null,2);
        state.json.setValue(state.syncedJson);
        state.confirmDiscard=false;
        context.invalidate();
      },false,'danger'),
      ...(state.confirmDiscard?[button('keep','Keep edits',()=>{state.confirmDiscard=false;context.invalidate();})]:[]),
    ] : []),
    ...(snapshot.conflict ? [
      ui.text(`Conflict · live revision ${snapshot.headRevision}`),
      button('rebase','Rebase',()=>{state.model.rebase();context.invalidate();},readOnly),
    ] : []),
    button('publish','Publish',()=>{
      state.mutationSequence++;void state.model.publish(`tiles.canvas.${state.mutationSequence}`,'Tileset edit')
        .then(()=>context.controller.notifications.publishSubmitted('Tileset', snapshot.definition.id))
        .catch((error:unknown)=>report('Tileset publish failed',error)).finally(context.invalidate);
    },pending || !snapshot.canPublish,'success'),
    ui.tooltip(`${snapshot.validation.errors.length} errors · ${snapshot.validation.warnings.length} warnings`,
      ui.text(snapshot.validation.errors.length ? `${snapshot.validation.errors.length} errors` : snapshot.validation.warnings.length ? `${snapshot.validation.warnings.length} warnings` : 'Ready',{id:'tiles-validation'})),
  ]);
  const audition=ui.list({id:'tiles-auditions',label:'Frame auditions',items:snapshot.auditions,key:entry=>entry.key,rowHeight:uiFixed(48),layout:{width:'grow',height:'grow'},
    render:entry=>ui.flex({direction:'row',width:'grow',height:'grow',gap:8},[
      ui.flex({width:uiFixed(48),height:'grow',shrink:0},[state.art.image(entry.assetId,entry.frames[0]??0)]),
      button(`audition-${entry.key}`,entry.key.replaceAll('_',' '),()=>{state.selectedFixture=null;state.selectedAudition=entry.key;context.invalidate();},false,state.selectedAudition===entry.key?'success':'primary'),
    ]),
  });
  const fixtureColumns=Math.max(1,Math.min(4,Math.floor((context.workspaceBounds?.width??context.bounds.width)/480)));
  const fixtures=ui.scrollArea({id:'tiles-fixtures',width:'grow',height:'grow',padding:8},[
    ui.grid({columns:fixtureColumns,gap:8,rowHeight:uiFixed(84),width:'grow'},snapshot.fixtures.map(fixture=>{
      const label=fixture.id.replaceAll('_',' ');
      const card=ui.button({
        id:`tiles-fixture-${fixture.id}`,
        label:'',
        ariaLabel:label,
        tone:state.selectedFixture===fixture.id?'success':'neutral',
        layout:{width:'grow',height:'grow',padding:6},
        onPress:()=>{try{state.selectedFixture=fixture.id;state.selectedAudition=null;context.invalidate();}catch(error){report(label,error);}},
        children:[ui.flex({width:'grow',height:'grow',gap:4,align:'center'},[
          ui.stack({width:'grow',height:'grow',minHeight:uiFixed(0)},fixture.layers.filter(layer=>layer.assetId).map(layer=>state.art.image(layer.assetId!,layer.frame??0,2))),
          ui.text(label,{wrap:true,align:'center',layout:{width:'grow',shrink:0}}),
        ])],
      });
      return ui.tooltip(`${label} · ${fixture.layers.length} layers · ${fixture.tileX}, ${fixture.tileY}`,card,{width:'grow',height:'grow'});
    })),
  ]);
  const workspace=ui.tabs({id:'tiles-tabs',label:'Tileset editor',value:state.tab,onChange:tab=>{state.tab=tab;context.invalidate();},tabs:[
    {id:'fixtures',label:'Topology',content:fixtures},
    {id:'auditions',label:'Frames',content:audition},
    {id:'json',label:'JSON',content:ui.scrollArea({width:'grow',height:'grow',gap:4},[
      ui.textArea({id:'tiles-json',label:'Tileset JSON',editor:state.json,rows:24,lineCount:true,resizable:true,readOnly}),
      button('apply','Apply JSON',()=>{state.model.replaceDefinition(state.json.snapshot().value);state.syncedJson=state.json.snapshot().value;context.invalidate();},readOnly,'success'),
    ])},
  ]});
  context.controller.validation.setIssues([
    ...snapshot.validation.errors.map((issue,index)=>({id:`tiles:error:${index}`,severity:'error' as const,message:issue.message})),
    ...snapshot.validation.warnings.map((issue,index)=>({id:`tiles:warning:${index}`,severity:'warning' as const,message:issue.message})),
  ]);
  const selected=snapshot.auditions.find(entry=>entry.key===state.selectedAudition);
  const fixture=snapshot.fixtures.find(entry=>entry.id===state.selectedFixture);
  const role=snapshot.definition.roleFrames.find(entry=>entry.group===selected?.group && entry.role===selected.role);
  // Keep the original bank available even after its last assignment changes.
  const frames = role ? [...new Set([
    ...snapshot.auditions.filter(entry=>entry.assetId===role.assetId).flatMap(entry=>entry.frames),
    ...state.tilesets.flatMap(family=>family.roleFrames.filter(entry=>entry.assetId===role.assetId).map(entry=>entry.frame)),
  ])].sort((a,b)=>a-b) : [];
  const inspector=ui.flex({width:'grow',height:'fit',shrink:0,gap:6},[
    ui.text('Projection'),
    ui.select({id:'tiles-projection',label:'Projection',layout:{shrink:0},disabled:locked,value:snapshot.definition.projectionStyle,options:['raised','interior'].map(value=>({value,label:value.replace(/^./u,char=>char.toUpperCase())})),onChange:value=>{if(!locked){state.model.setProjection(value as 'raised'|'interior',snapshot.definition.baseDatum,snapshot.definition.faceClearanceRows);context.invalidate();}}}),
    ui.text(`Datum ${snapshot.definition.baseDatum}`),
    ui.flex({direction:'row',width:'grow',gap:4,shrink:0},[
      button('datum-down','-',()=>{state.model.setProjection(snapshot.definition.projectionStyle,snapshot.definition.baseDatum-1,snapshot.definition.faceClearanceRows);context.invalidate();},locked),
      button('datum-up','+',()=>{state.model.setProjection(snapshot.definition.projectionStyle,snapshot.definition.baseDatum+1,snapshot.definition.faceClearanceRows);context.invalidate();},locked),
    ]),
    ...(selected ? [
      ui.separator(), ui.text(selected.key.replaceAll('_',' '),{wrap:true}),
      ...(role ? [ui.select({id:'tiles-role-frame',label:'Role frame',layout:{shrink:0},value:String(role.frame),disabled:locked,
        options:frames.map(frame=>({value:String(frame),label:`Frame ${frame}`})),
        onChange:value=>{
          if (locked || Number(value)===role.frame) return;
          try { state.model.setRoleFrame(role.group,role.role,role.assetId,Number(value)); context.invalidate(); }
          catch(error) { report('Change role frame',error); }
        },
      })] : []),
      ui.tooltip(selected.assetId,ui.grid({columns:Math.min(3,Math.max(1,selected.frames.length)),gap:4,
        width:'grow',rowHeight:uiFixed(72)},selected.frames.map(frame=>ui.flex({width:'grow',height:'grow'},[
          state.art.image(selected.assetId,frame,3), ...(role ? [] : [ui.text(String(frame),{align:'center'})]),
        ]))),{width:'grow',height:uiFixed(76*Math.ceil(selected.frames.length/3)),shrink:0}),
    ] : []),
    ...(fixture?[ui.separator(),ui.text(fixture.id.replaceAll('_',' ')),...fixture.layers.filter(layer=>layer.assetId).map(layer=>ui.tooltip(layer.assetId!,ui.flex({width:'grow',gap:4},[
      ui.text(layer.semanticRole,{wrap:true}),ui.flex({width:'grow',height:uiFixed(48)},[state.art.image(layer.assetId!,layer.frame??0,2)]),
    ])))]:[]),
  ]);

  return {kit:{controls,workspace,inspector},lifecycle:{key,dispose:()=>state.art.dispose()}};
}
