import { opaquePortraitFrame } from '@orchard/engine';
import { selectAtlasFrame, ui, uiFixed, type AtlasFrame, type UiElement } from '@orchard/ui/studio';
import type { SupportedContentDefinition } from '@orchard/sim';
import type { StudioCanvasToolContext, StudioCanvasToolLifecycle } from './canvas-tool.js';
import { StudioAssetPreview } from './asset-preview.js';

/** Game art on the canvas; authored properties belong in the selection drawer. */
export function studioDefinitionPreview(context: StudioCanvasToolContext, definition: SupportedContentDefinition | null | undefined): UiElement {
  const art = previewArt(context);
  const requestedAsset = definition && ('icon' in definition && typeof definition.icon === 'object' && definition.icon !== null && 'asset' in definition.icon
    ? String(definition.icon.asset) : 'actorAsset' in definition ? String(definition.actorAsset)
      : 'asset' in definition ? String(definition.asset) : null);
  const assetName = requestedAsset === 'boat' ? 'vehicle_cf_boat' : requestedAsset === 'horse' ? 'horse_cf_bramble' : requestedAsset;
  const name = definition && ('displayName' in definition ? String(definition.displayName) : 'title' in definition ? String(definition.title) : definition.id);
  const loaded = assetName ? art.asset(assetName) : undefined;
  const frames = loaded && definition?.kind === 'crop'
    ? Object.values(loaded.metadata.variants ?? loaded.metadata.animations).flatMap(animation => animation) : [];
  let singleFrame: number | AtlasFrame = 0;
  if (loaded && definition?.kind === 'npc') {
    const pose = selectAtlasFrame(loaded.metadata, 'idle_down', 0)
      ?? selectAtlasFrame(loaded.metadata, 'idle', 0)
      ?? selectAtlasFrame(loaded.metadata, 'base', 0);
    if (pose !== null) singleFrame = opaquePortraitFrame(loaded, pose);
  }
  return ui.stack({width:'grow',height:'grow'},[
    ui.viewport({label:'Game preview canvas',background:'checkerboard',render:()=>{}}),
    ui.flex({width:'grow',height:'grow',align:'center',justify:'center',gap:4,padding:4},[
      ...(assetName ? [frames.length > 1
        ? ui.flex({direction:'row',wrap:true,align:'center',justify:'center',width:'grow',gap:4},frames.map((frame,index)=>ui.flex({width:uiFixed(48),height:uiFixed(72),gap:4,shrink:0},[art.image(assetName,frame,2),ui.text(String(index+1),{align:'center',layout:{width:'grow'}})])))
        : ui.flex({width:'grow',height:'grow',minWidth:uiFixed(0),minHeight:uiFixed(0),maxWidth:uiFixed(96),maxHeight:uiFixed(96)},[art.image(assetName,singleFrame,3)])] : []),
      ui.text(name ?? 'Select a definition',{wrap:true,layout:{maxWidth:uiFixed(220),shrink:0}}),
    ]),
  ]);
}

function previewArt(context: StudioCanvasToolContext): StudioAssetPreview {
  return context.controller.toolState(`definition-preview-art:${context.route.path}`, () => new StudioAssetPreview(context.invalidate));
}

export function studioDefinitionPreviewLifecycle(context: StudioCanvasToolContext): StudioCanvasToolLifecycle {
  const key = `definition-preview-art:${context.route.path}`;
  const art = previewArt(context);
  return { key, dispose: () => { art.dispose(); context.controller.releaseToolState(key, art); } };
}
