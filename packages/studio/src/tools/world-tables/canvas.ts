import { changeRows, definitionReview } from '../items/definition-review.js';
import { contentDraftPublisher } from '../content-draft.js';
import { consumeStudioDefinition } from '../../shell/content-navigation.js';
import { studioActionBar, studioIconAction, studioLibraryDrawer } from '../../shell/workspace-controls.js';
import { studioSelectionEditor } from '../../shell/selection-editor.js';
import { studioDefinitionPreview, studioDefinitionPreviewLifecycle } from '../../shell/definition-preview.js';
import { hasPendingFields, studioDefinitionFields } from '../../shell/definition-fields.js';
import { parseSpellTrailSecret, type SupportedContentDefinition } from '@orchard/sim';
import { CanvasTextEditor, ui as kit, type UiElement, type UiTone, type UiTableState } from '@orchard/ui/studio';
import type { StudioCanvasToolContext, StudioCanvasToolSurface } from '../../shell/canvas-tool.js';
import { studioLiveContentSnapshot, studioLiveContentStatusSurface } from '../../shell/live-content-readiness.js';
import {
  itemsAccessForConnection,
  itemsHeadFromConnection,
  itemsHistoryFromConnection,
  itemsPublishAdapterFromConnection,
} from '../items/connection.js';
import bootstrapManifest from './fixtures/bootstrap-pack-manifest.json';
import {
  WORLD_TABLE_KINDS,
  createWorldAuthoringModel,
  diffWorldPackManifest,
  planBoundedPackImport,
  serializeWorldPack,
  worldPackManifest,
  type WorldAuthoringModel,
  type WorldPlaytestRequest,
  type WorldTableKind,
} from './model.js';

interface WorldCanvasState {
  readonly model: WorldAuthoringModel;
  readonly query: CanvasTextEditor;
  readonly note: CanvasTextEditor;
  definition: CanvasTextEditor;
  readonly secretDraft: CanvasTextEditor;
  readonly pack: CanvasTextEditor;
  readonly targetPlayer: CanvasTextEditor;
  readonly spaceId: CanvasTextEditor;
  readonly tileX: CanvasTextEditor;
  readonly tileY: CanvasTextEditor;
  readonly rank: CanvasTextEditor;
  kind: WorldTableKind | undefined;
  includeRetired: boolean;
  selectedId: string | null;
  syncedId: string | null;
  syncedJson: string;
  syncedSecretId: string | null;
  syncedSecretJson: string;
  browserTable?: UiTableState;
  tab: string;
  mutationSequence: number;
  batchSummary: string;
}

function labelFor(definition: SupportedContentDefinition): string {
  if ('displayName' in definition && typeof definition.displayName === 'string') return definition.displayName;
  if ('name' in definition && typeof definition.name === 'string') return definition.name;
  if ('title' in definition && typeof definition.title === 'string') return definition.title;
  return definition.id;
}


function report(context: StudioCanvasToolContext, title: string, error: unknown): void {
  context.controller.notifications.push('error', title, error instanceof Error ? error.message : String(error));
  context.invalidate();
}

function createState(context: StudioCanvasToolContext): WorldCanvasState {
  const live = context.controller.liveAdapter();
  const view = live?.view();
  const access = itemsAccessForConnection(context.route.access, live);
  const head = view === undefined ? null : itemsHeadFromConnection(view);
  const model = createWorldAuthoringModel({
    access,
    ...(head === null ? {} : { head }),
    history: view === undefined ? [] : itemsHistoryFromConnection(view),
    ...(access === 'write' && live !== null ? {
      createPublishAdapter: () => {
        const adapter = itemsPublishAdapterFromConnection(live);
        if (adapter === null) throw new Error('world_content_publish_unavailable');
        return contentDraftPublisher(context);
      },
    } : {}),
    ...(access === 'write' && (view?.role === 'owner' || view?.role === 'admin')
      && live?.worldPlaytest?.source === 'live' ? { createPlaytestAdapter: () => live.worldPlaytest! } : {}),
  });
  const kind = context.route.tool.id === 'pack-studio' ? undefined : 'crop';
  const spaceId = new CanvasTextEditor({ maxLength: 5 }); spaceId.setValue('0');
  const rank = new CanvasTextEditor({ maxLength: 3 }); rank.setValue('1');
  return {
    model,
    query: new CanvasTextEditor({ maxLength: 120 }),
    note: new CanvasTextEditor({ maxLength: 500 }),
    definition: new CanvasTextEditor({ maxLength: 64_000, multiline: true }),
    secretDraft: new CanvasTextEditor({ maxLength: 64_000, multiline: true }),
    pack: new CanvasTextEditor({ maxLength: 8_000_000, multiline: true }),
    targetPlayer: new CanvasTextEditor({ maxLength: 128 }),
    spaceId,
    tileX: new CanvasTextEditor({ maxLength: 7 }),
    tileY: new CanvasTextEditor({ maxLength: 7 }),
    rank,
    kind,
    includeRetired: false,
    selectedId: model.browser(kind)[0]?.id ?? null,
    syncedId: null,
    syncedJson: '',
    syncedSecretId: null,
    syncedSecretJson: '',
    tab: 'fields',
    mutationSequence: 0,
    batchSummary: '',
  };
}

export function buildWorldAuthoringCanvasTool(context: StudioCanvasToolContext): StudioCanvasToolSurface {
  const live = context.controller.liveAdapter();
  const content = studioLiveContentSnapshot(live);
  if (content.mode === 'loading' || content.mode === 'unavailable') {
    return studioLiveContentStatusSurface(content);
  }
  const view = live?.view();
  const access = itemsAccessForConnection(context.route.access, live);
  const identity = view?.identity ?? 'anonymous';
  const state = context.controller.toolState(
    `world-authoring-canvas:${context.controller.session.snapshot().environment}:${identity}:${access}:${content.mode}:${context.route.tool.id}`,
    () => createState(context),
  );
  const head = view === undefined ? null : itemsHeadFromConnection(view);
  const pending = state.definition.snapshot().value !== state.syncedJson || hasPendingFields(state.definition)
    || state.pack.snapshot().value.length > 0;
  if (head !== null) state.model.receiveHead(head, pending);
  state.model.receiveHistory(view === undefined ? [] : itemsHistoryFromConnection(view));

  const snapshot = state.model.snapshot();
  const review = definitionReview(context, state, () => state.syncedJson, `${context.route.tool.id}:discard-edits`);
  const requested = consumeStudioDefinition(context.controller, kind => (WORLD_TABLE_KINDS as readonly string[]).includes(kind));
  if (requested && review.canLeave()) { state.kind = requested.split(':')[0] as WorldTableKind; state.includeRetired = true; state.selectedId = requested; state.syncedId = null; state.query.setValue(''); }
  const entries = state.model.browser(state.kind, state.query.snapshot().value, state.includeRetired);
  if (!review.pending() && (state.selectedId === null || !entries.some(({ id }) => id === state.selectedId))) {
    state.selectedId = entries[0]?.id ?? null;
    state.syncedId = null;
  }
  const selected = state.selectedId === null ? null : state.model.definition(state.selectedId);
  const json = selected == null ? '' : JSON.stringify(selected, null, 2);
  if (state.syncedId !== selected?.id || (!pending && state.syncedJson !== json)) {
    state.definition.setValue(json);
    state.syncedJson = json;
    state.syncedId = selected?.id ?? null;
  }

  const applyDefinition = () => {
    const value = state.definition.snapshot().value;
    state.model.upsert(JSON.parse(value));
    state.syncedJson = value;
  };
  const id=(name:string)=>`${context.route.tool.id}-world:${name}`;
  const text=(name:string,value:string)=>kit.text(value,{id:id(name),wrap:true,layout:{width:'grow'}});
  const button=(name:string,label:string,onPress:()=>void,disabled=false,tone:UiTone='primary')=>kit.button({id:id(name),label,disabled,tone,layout:{width:'grow',shrink:0},onPress:()=>{
    try{onPress();}catch(error){report(context,`${label} failed`,error);}
  }});
  const input=(name:string,label:string,editor:CanvasTextEditor)=>kit.input({id:id(name),label,placeholder:name==='query'?'Search':name==='note'?'Publish note':label,editor,onChange:()=>{if(name==='query')state.browserTable=undefined;context.invalidate();}});
  const packMode=context.route.tool.id==='pack-studio';
  const kinds=packMode?([undefined,...WORLD_TABLE_KINDS] as const):WORLD_TABLE_KINDS;
  const controls=kit.flex({width:'grow',gap:4},[
    kit.select({id:id('kind'),label:'Definition kind',value:state.kind??'all',options:kinds.map(kind=>({value:kind??'all',label:(kind??'all').replaceAll('_',' ').replace(/^./u,value=>value.toUpperCase())})),onChange:kind=>{
      if (!review.canLeave()) return;
      state.kind=kind==='all'?undefined:kind as WorldTableKind;state.selectedId=state.model.browser(state.kind,state.query.snapshot().value,state.includeRetired)[0]?.id??null;
      state.syncedId=null;state.browserTable=undefined;context.invalidate();
    }}),input('query','Search definitions',state.query),input('note','Publish / playtest reason',state.note),
    button('undo','Undo',()=>{if (!review.canLeave()) return;state.model.undo();context.invalidate();},!snapshot.canUndo),
    button('redo','Redo',()=>{if (!review.canLeave()) return;state.model.redo();context.invalidate();},!snapshot.canRedo),
    button('rebase','Rebase',()=>{
    try { if (pending) throw new Error('Apply or clear pending edits before rebasing.'); state.model.rebase(); context.invalidate(); } catch (error) { report(context, 'World rebase blocked', error); }
    },!snapshot.conflict,'primary'),
    button('publish','Publish',()=>{
      if (!review.canLeave()) return;
    state.mutationSequence += 1;
    void state.model.publish(`world.canvas.${state.mutationSequence}`, state.note.snapshot().value)
      .then(() => context.controller.notifications.publishSubmitted('World content'))
      .catch((error: unknown) => report(context, 'World publish failed', error)).finally(context.invalidate);
    },review.pending() || !snapshot.canPublish,'success'),
  ]);
  const browser=kit.table({id:id('browser-table'),label:state.kind?.toUpperCase()??'PACK',rows:entries,key:entry=>entry.id,
    columns:[{id:'name',label:'Name',value:entry=>entry.retired ? `${entry.label} · Retired` : entry.label}],
    selected:state.selectedId?[state.selectedId]:[],state:state.browserTable,onStateChange:next=>{state.browserTable=next;},onSelect:keys=>{
      if (!review.canLeave()) return;
      const entry=entries.find(entry=>entry.id===keys[0]);if(!entry)return;state.selectedId=entry.id;state.syncedId=null;
      context.controller.selection.select({kind:'definition',definitionKind:entry.kind,id:entry.id});context.invalidate();
    },layout:{width:'grow',height:'grow'},
  });
  const editor=kit.scrollArea({width:'grow',height:'grow',gap:4},[
    text('editor-title',selected?labelFor(selected):'NO SELECTION'),
    ...(selected?[
      kit.textArea({onChange:()=>context.invalidate(),id:id('definition-json'),label:'Definition JSON',editor:state.definition,readOnly:access==='read_only',rows:20,lineCount:true,resizable:true}),
      button('apply-json','Apply JSON',()=>{applyDefinition();context.invalidate();},access==='read_only','success'),
      button('delete','Delete definition',()=>{if (!review.canLeave()) return;state.model.delete(selected.id);state.syncedId=null;context.invalidate();},access==='read_only','danger'),
    ]:[]),
  ]);
  const packControls:UiElement[]=[kit.textArea({id:id('pack-json'),label:'Pack JSON',editor:state.pack,readOnly:access==='read_only',rows:20,lineCount:true,resizable:true}),
    button('stage-pack','Stage pack',()=>{
      if (!review.canLeave()) return;
      const batches=planBoundedPackImport(state.pack.snapshot().value,50);state.model.replaceWithPack(state.pack.snapshot().value);
      state.pack.setValue('');
      state.batchSummary=`${batches.length} BATCHES · ≤50 DEFINITIONS`;context.invalidate();
    },access==='read_only','success'),
    button('export-pack','Export pack',()=>{state.pack.setValue(serializeWorldPack(state.model.snapshot().definitions));state.batchSummary='CURRENT DRAFT SERIALIZED';context.invalidate();}),
  ];
  const manifest=worldPackManifest(snapshot.definitions),fixture=diffWorldPackManifest(snapshot.definitions,bootstrapManifest);
  const preview:UiElement[]=[
    ...[`PACK ${manifest.contentHash}`,state.batchSummary,
      `ENGINE ${snapshot.engineGate.toUpperCase()}`,fixture.matches?'GIT FIXTURE: EXACT HASH MATCH':`FIXTURE DRIFT ${fixture.expectedHash} → ${fixture.actualHash}`,
      `${snapshot.validation.errors.length} ERRORS · ${snapshot.validation.warnings.length} WARNINGS`,`${snapshot.diffs.length} DRAFT CHANGES`]
      .filter(Boolean).map((line,index)=>text(`preview:${index}`,line)),
    ...changeRows(id('changes'), snapshot.diffs, target => {
      if (!review.canLeave()) return;
      state.kind = packMode ? undefined : target.split(':')[0] as WorldTableKind;
      state.query.setValue('');
      state.browserTable = undefined;
      state.includeRetired = true;
      state.selectedId = target;
      context.controller.selection.select({kind:'definition', definitionKind:target.split(':')[0]!, id:target});
      state.tab = 'fields';
      context.invalidate();
    }, change => WORLD_TABLE_KINDS.some(kind => kind === change.definitionKind)),
    ...state.model.history().map((revision,index)=>text(`history:${index}`,`R${revision.revision} · ${revision.note||'UNTITLED'} · ${revision.actor}`)),
  ];
  const playtestKind=selected?.kind==='creature'||selected?.kind==='spawn'?'spawn':selected?.kind==='effect'?'apply_effect':selected?.kind==='upgrade'?'grant_upgrade':null;
  const playtestControls:UiElement[]=[];
  if(playtestKind==='spawn')playtestControls.push(input('playtest-space','Space',state.spaceId),input('playtest-x','Tile X',state.tileX),input('playtest-y','Tile Y',state.tileY),text('playtest-help','SPAWN USES EXACT SPACE + TILE'));
  else if(playtestKind==='apply_effect'||playtestKind==='grant_upgrade'){
    playtestControls.push(input('playtest-target','Player identity',state.targetPlayer));
    if(playtestKind==='grant_upgrade')playtestControls.push(input('playtest-rank','Rank',state.rank));
    playtestControls.push(text('playtest-help',playtestKind==='apply_effect'?'TARGET IDENTITY REQUIRED':'TARGET IDENTITY + EXACT RANK'));
  }else playtestControls.push(text('playtest-help','SELECT CREATURE, SPAWN, EFFECT OR UPGRADE'));
  const playtestReason = state.note.snapshot().value.trim();
  const integer = (editor: CanvasTextEditor): number => Number(editor.snapshot().value.trim());
  const target = state.targetPlayer.snapshot().value.trim();
  const playtestInputValid = playtestKind === 'spawn'
    ? [state.spaceId, state.tileX, state.tileY].every((editor) => Number.isSafeInteger(integer(editor)))
    : playtestKind === 'apply_effect' ? target.length > 0
      : playtestKind === 'grant_upgrade' ? target.length > 0 && Number.isSafeInteger(integer(state.rank)) && integer(state.rank) > 0
        : false;
  playtestControls.push(button('playtest','Playtest',()=>{
    if (selected === null || playtestKind === null) return;
    state.mutationSequence += 1;
    const base = { definitionId: selected.id, reason: playtestReason,
      clientMutationId: `world.playtest.${state.mutationSequence}` };
    const request: WorldPlaytestRequest = playtestKind === 'spawn'
      ? { ...base, kind: 'spawn', spaceId: integer(state.spaceId), tileX: integer(state.tileX), tileY: integer(state.tileY) }
      : playtestKind === 'apply_effect'
        ? { ...base, kind: 'apply_effect', targetPlayer: target }
        : { ...base, kind: 'grant_upgrade', targetPlayer: target, rank: integer(state.rank) };
    void state.model.playtest(request)
      .then(() => context.controller.notifications.push('success', 'World playtest committed', selected.id))
      .catch((error: unknown) => report(context, 'World playtest failed', error)).finally(context.invalidate);
  },!snapshot.playtestAvailable||selected===null||!playtestInputValid||playtestReason.length<8,'success'));
  context.controller.validation.setIssues([
    ...snapshot.validation.errors.map((issue, index) => ({ id: `world:error:${index}`, severity: 'error' as const, message: issue.message })),
    ...snapshot.validation.warnings.map((issue, index) => ({ id: `world:warning:${index}`, severity: 'warning' as const, message: issue.message })),
  ]);
  const hasWorldRules = view?.scopes?.includes('world_rules') === true;
  const secretRow = selected?.kind === 'spell_trail'
    ? view?.spellTrailSecrets?.find((row) => row.trailId === selected.id) ?? null
    : null;
  const defaultSecretJson = selected?.kind === 'spell_trail'
    ? JSON.stringify(secretRow === null
      ? { trailId: selected.id, minSelfFound: 0, pageHints: [], spots: [] }
      : {
        trailId: secretRow.trailId,
        minSelfFound: secretRow.minSelfFound,
        pageHints: JSON.parse(secretRow.pageHintsJson),
        spots: JSON.parse(secretRow.spotsJson),
      }, null, 2)
    : '';
  if (selected?.kind === 'spell_trail' && (state.syncedSecretId !== selected.id || state.secretDraft.snapshot().value === state.syncedSecretJson)) {
    state.syncedSecretId = selected.id;
    state.syncedSecretJson = defaultSecretJson;
    state.secretDraft.setValue(defaultSecretJson);
  }
  const secretControls: UiElement[] = selected?.kind !== 'spell_trail'
    ? [text('secret-help', 'Select a spell_trail row to edit private places and hints.')]
    : !hasWorldRules
      ? [text('secret-scope', 'Requires world_rules Studio scope to view or edit private places and hints.')]
      : [
        text('secret-note', 'Stored in private world tables only — never exported to public packs or client caches.'),
        kit.textArea({ id: id('secret-json'), label: 'Private places, drops, hints & minSelfFound', editor: state.secretDraft, readOnly: access === 'read_only', rows: 16, lineCount: true, resizable: true }),
        button('save-secret', 'Save private places', () => {
          if (live?.upsertSpellTrailSecret === undefined) return;
          try {
            const parsed = parseSpellTrailSecret(JSON.parse(state.secretDraft.snapshot().value));
            if (parsed.trailId !== selected.id) throw new Error(`trailId must match ${selected.id}`);
            const normalized = JSON.stringify(parsed, null, 2);
            void live.upsertSpellTrailSecret({ trailId: selected.id, secretJson: normalized })
              .then(() => {
                state.syncedSecretJson = normalized;
                context.controller.notifications.push('success', 'Private trail places saved', selected.id);
              })
              .catch((error: unknown) => report(context, 'Save private places failed', error))
              .finally(context.invalidate);
          } catch (error) { report(context, 'Invalid private trail secret', error); }
        }, access === 'read_only' || live?.upsertSpellTrailSecret === undefined, 'success'),
        ...(secretRow === null ? [] : [button('delete-secret', 'Clear private places', () => {
          if (live?.deleteSpellTrailSecret === undefined) return;
          void live.deleteSpellTrailSecret({ trailId: selected.id })
            .then(() => context.controller.notifications.push('success', 'Private trail places cleared', selected.id))
            .catch((error: unknown) => report(context, 'Clear private places failed', error))
            .finally(context.invalidate);
        }, access === 'read_only' || live?.deleteSpellTrailSecret === undefined, 'danger')]),
      ];
  const inspector=studioSelectionEditor({id:id('tabs'),label:'World content editor',value:state.tab,onChange:tab=>{state.tab=tab;context.invalidate();},tabs:[
    {id:'fields',label:'Details',content:studioDefinitionFields(context,{id:id('field'),onChange:review.onFieldsChanged,draft:state.definition,definitions:snapshot.definitions,readOnly:access==='read_only',apply:applyDefinition})},
    {id:'editor',label:'JSON',content:editor},
    ...(selected?.kind === 'spell_trail' ? [{id:'secrets',label:'Places & Hints',content:kit.scrollArea({width:'grow',height:'grow',gap:6},secretControls)}] : []),
    ...(packMode?[{id:'pack',label:'Pack',content:kit.text('Import or export the content pack in the workspace.',{wrap:true})}]:[]),
    {id:'preview',label:'Changes',content:kit.text('Review draft changes in the workspace.',{wrap:true})},
    {id:'playtest',label:'Playtest',content:kit.scrollArea({width:'grow',height:'grow',gap:4},playtestControls)},
  ]});
  const [kindPicker, queryInput, noteInput, undo, redo, rebase, publish] = controls.children;
  const drawer = studioLibraryDrawer([kindPicker!, queryInput!,
    kit.checkbox({id:id('retired'), label:'Retired', value:state.includeRetired, onChange:value=>{
      state.includeRetired=value;
      state.browserTable=undefined;
      context.invalidate();
    }}),
  ], browser, [
    studioActionBar([studioIconAction(undo!, {lucide:'undo'}), studioIconAction(redo!, {lucide:'redo'}), studioIconAction(rebase!, {lucide:'cloudConnect'})]),
    ...(snapshot.conflict ? [text('conflict', `Conflict · live revision ${snapshot.headRevision}`)] : []),
    noteInput!, publish!,
  ]);
  return {lifecycle:studioDefinitionPreviewLifecycle(context),kit:{controls:drawer,workspace:state.tab === 'pack' ? kit.scrollArea({width:'grow',height:'grow',gap:8,padding:8},packControls) : state.tab === 'preview' ? kit.scrollArea({width:'grow',height:'grow',gap:8,padding:8},preview) : studioDefinitionPreview(context,selected),inspector:review.inspector(inspector)}};
}
