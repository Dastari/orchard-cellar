import { contentAddressedFilename, semanticAtlasPack } from './assets/semantic-packs.js';
import { publishWardrobe } from './wardrobe/publish.js';
import { clearDeclaredPagePixels, pageShadowSelections, type DeclaredPageAsset } from './assets/omit-atlas-page.js';
import { buildBackdropPages } from './build-backdrop-pages.js';
import { compileEmissiveFrames } from './assets/emissive.js';
import {atlasSourceRevision,ATLAS_CATEGORY_SCHEMA_VERSION} from './assets/source-revision.js';
export {ATLAS_CATEGORY_SCHEMA_VERSION} from './assets/source-revision.js';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { compileBakedShadow } from './assets/baked-shadow.js';
import { packAtlasPages } from './assets/atlas-pages.js';
import { validateAtlasPages } from './assets/atlas-page-validation.js';
import { PagePainter } from './assets/page-painter.js';
import { framesForAsset } from './assets/pixels.js';
export { expandBlob47 } from './assets/pixels.js';
import { stableAssetId } from './assets/asset-id.js';
import { frameKind, variantTopology } from './assets/frame-kind.js';
import { loadAssets, loadPalette, readJson, workspaceRoot } from './assets/load.js';
import { pageMemory } from './assets/page-memory.js';
import { PngWriter } from './assets/png-writer.js';
import { composeDetailBand, detailBandPeers, detailBands, loadDetailArt, packDetailPages, type DetailArt, type DetailPlacement, type DetailTreatment } from './assets/detail-art.js';
import type { AssetSource, BuiltFrame, BuiltPageAsset, BuiltPageDescriptor, PixelGrid } from './assets/types.js';

interface SeasonSource {
  readonly required: readonly string[];
  readonly spring: Readonly<Record<string, string>>;
  readonly summer: Readonly<Record<string, string>>;
  readonly autumn: Readonly<Record<string, string>>;
  readonly winter: Readonly<Record<string, string>>;
}

type Season = 'spring' | 'summer' | 'autumn' | 'winter';
const seasons: readonly Season[] = ['spring', 'summer', 'autumn', 'winter'];
const outputRoot = new URL('packages/assets/generated/', workspaceRoot);
const MISSING_ASSET_NAME = 'system_missing_asset';
const MISSING_ASSET_ID = 0;
export const ASSET_REGISTRY_SCHEMA_VERSION = 4;

interface RegistrySourceRecord {
  readonly assetId: number;
  readonly category: string;
  readonly pageId: string;
  readonly tags: readonly string[];
  readonly placement: Readonly<Record<string, unknown>>;
  readonly animations: Readonly<Record<string, readonly BuiltFrame[]>>;
  readonly animationMeta: Readonly<Record<string, { readonly fps: number; readonly loop: boolean }>>;
  readonly variants: Readonly<Record<string, readonly BuiltFrame[]>>;
  readonly variantMeta: Readonly<Record<string, { readonly topology?: 'blob47' }>>;
  readonly states: Readonly<Record<string, BuiltFrame>>;
}

interface CompactRegistryAsset {
  readonly assetId: number;
  readonly name: string;
  readonly category: string;
  readonly pageId: string;
  readonly tags: readonly string[];
  readonly placement: Readonly<Record<string, unknown>>;
  readonly animations: Readonly<Record<string, unknown>>;
  readonly variants: Readonly<Record<string, unknown>>;
  readonly states: readonly string[];
}

export function compactRegistryAsset(name: string, record: RegistrySourceRecord): CompactRegistryAsset {
  return {
    assetId: record.assetId,
    name,
    category: record.category,
    pageId: record.pageId,
    tags: record.tags,
    placement: record.placement,
    animations: Object.fromEntries(Object.entries(record.animations).map(([animation, frames]) => [animation, {
      frameCount: frames.length,
      fps: record.animationMeta[animation]?.fps ?? 1,
      loop: record.animationMeta[animation]?.loop ?? true,
    }])),
    variants: Object.fromEntries(Object.entries(record.variants).map(([variant, frames]) => [variant, {
      frameCount: frames.length,
      ...(record.variantMeta[variant]?.topology ? { topology: record.variantMeta[variant].topology } : {}),
    }])),
    states: Object.keys(record.states).sort(),
  };
}

type PlacementLayer = 'ground' | 'object' | 'canopy' | 'ui';

function defaultLayer(category: string): PlacementLayer {
  if (category === 'tiles') return 'ground';
  if (category === 'trees') return 'canopy';
  if (category === 'ui') return 'ui';
  return 'object';
}

function assetTags(asset: AssetSource): string[] {
  const groups = Object.entries(framesForAsset(asset));
  return [...new Set([
    ...(asset.tags ?? []),
    `kind.${asset.category}`,
    ...groups.flatMap(([name, frames]) => {
      const kind = frameKind(asset, name, frames);
      const topology = kind === 'variant' ? variantTopology(asset, name, frames) : undefined;
      return [`${kind}.${name}`, ...(topology ? [`topology.${topology}`] : [])];
    }),
    ...(asset.collision?.length ? ['collision.solid'] : []),
    ...(asset.approved === true && asset.placement?.builderAvailable === true ? ['builder.available'] : []),
    ...(asset.approved === true ? ['review.approved'] : ['review.required']),
  ])].sort();
}

async function copyJsonAssets(folder: 'maps' | 'music' | 'sfx'): Promise<void> {
  const source = new URL(`packages/assets/${folder}/`, workspaceRoot);
  const target = new URL(`${folder}/`, outputRoot);
  await mkdir(target, { recursive: true });
  const entries = await readdir(source, { withFileTypes: true }).catch(() => []);
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    if (folder === 'music' && entry.isDirectory() && entry.name === 'guardians') {
      for (const path of ['', 'dungeon/', 'volcanic/', 'cave/']) {
        const dir = new URL('guardians/' + path, source);
        const dest = new URL('guardians/' + path, target);
        await mkdir(dest, { recursive: true });
        for (const file of await readdir(dir, { withFileTypes: true })) {
          if (!file.isFile() || !/^(?:(?:drums|band|orchestra|lead)_\d+\.mp3|(?:manifest|credits)\.json)$/u.test(file.name)) continue;
          await writeFile(new URL(file.name, dest), await readFile(new URL(file.name, dir)));
        }
      }
      continue;
    }
    if (folder === 'music' && entry.isDirectory() && entry.name === 'soundplan') {
      const dir = new URL('soundplan/', source);
      const dest = new URL('soundplan/', target);
      await mkdir(dest, { recursive: true });
      for (const file of await readdir(dir, { withFileTypes: true })) {
        if (!file.isFile() || !/^s[0-9]{3}(?:\.song\.json|-[a-z0-9-]+\.opus)$/u.test(file.name)) continue;
        await writeFile(new URL(file.name, dest), await readFile(new URL(file.name, dir)));
      }
      continue;
    }
    if (folder === 'music' && entry.isDirectory() && entry.name === 'recordings') {
      const dir = new URL('recordings/', source);
      const dest = new URL('recordings/', target);
      await mkdir(dest, { recursive: true });
      for (const file of await readdir(dir, { withFileTypes: true })) {
        if (!file.isFile() || !/^(?:[a-z0-9_]+\.mp3|manifest\.json)$/u.test(file.name)) continue;
        await writeFile(new URL(file.name, dest), await readFile(new URL(file.name, dir)));
      }
      continue;
    }
    if (folder === 'sfx' && entry.isDirectory() && entry.name === 'recordings') {
      const recordings = new URL('recordings/', target);
      await mkdir(recordings, { recursive: true });
      for (const take of await readdir(new URL('recordings/', source), { withFileTypes: true })) {
        if (!take.isFile() || !/^[a-z_]+_\d+\.mp3$/u.test(take.name)) continue;
        await writeFile(new URL(take.name, recordings), await readFile(new URL('recordings/' + take.name, source)));
      }
      continue;
    }
    const musicSample = folder === 'music' && /\.(mp3|wav)$/u.test(entry.name);
    if (!entry.isFile() || (!musicSample && !entry.name.endsWith('.json'))) continue;
    await writeFile(new URL(entry.name, target), await readFile(new URL(entry.name, source)));
  }
}

/** Detail bands of each 1x page file, by density: `[first native row, native rows, file, peers]`. */
type DetailPages = Record<string, Record<string, [number, number, string, number[]?][]>>;
async function buildAtlasMode(mode: 'legacy' | 'packs', detailArt: DetailArt, detailPages: DetailPages, writer: PngWriter): Promise<void> {
  const [assets, palette, seasonSource] = await Promise.all([
    loadAssets(),
    loadPalette(),
    readJson(new URL('packages/assets/seasons.json', workspaceRoot)) as Promise<SeasonSource>,
  ]);
  await mkdir(outputRoot, { recursive: true });

  const categories = [...new Set(assets.map((asset) => asset.category))].sort();
  const revision = atlasSourceRevision(assets,palette,seasonSource);
  const revisionId = stableAssetId(`atlas:${revision}`);
  const metadata: Record<string, unknown> = {
    schemaVersion: mode === 'packs' ? 5 : 4,
    revision,
    revisionId,
    placeholderAssetId: MISSING_ASSET_ID,
    atlases: {},
    omitAtlases: {},
    pages: {},
    assets: {},
    assetCategories: {},
    assetPacks: {},
    packs: {},
    assetsById: {},
  };
  const atlasRecords = metadata['atlases'] as Record<string, string>;
  const omitAtlasRecords = metadata['omitAtlases'] as Record<string, string>;
  const pageRecords = metadata['pages'] as Record<string, BuiltPageDescriptor>;
  const assetRecords = metadata['assets'] as Record<string, unknown>;
  const assetCategories = metadata['assetCategories'] as Record<string, string>;
  const assetsById = metadata['assetsById'] as Record<string, string>;
  const markerRecords: Record<string, Record<string, { x: number; y: number; marker: string; shade: number }[][]>> = {};
  const markerAssetPages: Record<string, string> = {};
  const idOwners = new Map<number, string>([[MISSING_ASSET_ID, MISSING_ASSET_NAME]]);

  const painter = new PagePainter(palette);
  const packIds = mode === 'packs' ? [...new Set(assets.map(semanticAtlasPack))].sort() : categories;
  const assetPacks = metadata['assetPacks'] as Record<string, string>;
  const packs = metadata['packs'] as Record<string, string>;
  for (const packId of packIds) {
    const categoryAssets = assets.filter((asset) => (mode === 'packs' ? semanticAtlasPack(asset) : asset.category) === packId).sort((a, b) => a.name.localeCompare(b.name));
    const category = categoryAssets[0]!.category;
    const pages = packAtlasPages(mode === 'packs' ? `${category}:${packId}` : category, categoryAssets.map((asset) => ({
      name: asset.name, width: asset.size[0], height: asset.size[1],
      frameCount: Object.values(framesForAsset(asset)).reduce((sum, grids) => sum + grids.length, 0),
    })));
    const packedAssets = new Map(pages.flatMap((page) => page.assets.map((asset) => [asset.name, { ...asset, pageId: page.pageId }] as const)));
    const placements = new Map<string, { asset: AssetSource; grid: PixelGrid; frame: BuiltFrame; sourceIndex: number }[]>();
    for (const page of pages) {
      pageRecords[page.pageId] = { width: page.width, height: page.height, decodedBytes: page.width * page.height * 4 };
      placements.set(page.pageId, []);
    }
    for (const asset of categoryAssets) {
      const packed = packedAssets.get(asset.name);
      if (!packed) throw new Error(`Missing packed asset: ${asset.name}`);
      let frameIndex = 0;
      const animations: Record<string, BuiltFrame[]> = {};
      const animationMeta: Record<string, { fps: number; loop: boolean }> = {};
      const variants: Record<string, BuiltFrame[]> = {};
      const variantMeta: Record<string, { topology?: 'blob47' }> = {};
      const states: Record<string, BuiltFrame> = {};
      const markerLayers: Record<string, { x: number; y: number; marker: string; shade: number }[][]> = {};
      for (const [groupName, grids] of Object.entries(framesForAsset(asset))) {
        const kind = frameKind(asset, groupName, grids);
        const builtFrames: BuiltFrame[] = [];
        markerLayers[groupName] = [];
        for (const grid of grids) {
          const sourceIndex = frameIndex++;
          const position = packed.frames[sourceIndex];
          if (!position) throw new Error(`Missing packed frame: ${asset.name}`);
          const frame = {
            x: position.x,
            y: position.y,
            width: asset.size[0],
            height: asset.size[1],
            durationTicks: kind === 'animation'
              ? Math.max(1, Math.round(60 / (asset.animationFps?.[groupName] ?? asset.fps ?? 1)))
              : 0,
          };
          placements.get(packed.pageId)!.push({ asset, grid, frame, sourceIndex });
          builtFrames.push(frame);
          const markerPixels: { x: number; y: number; marker: string; shade: number }[] = [];
          for (const [marker, ramp] of Object.entries(asset.markerRamps ?? {})) {
            ramp.forEach((character, shade) => {
              grid.forEach((row, pixelY) => {
                for (let pixelX = 0; pixelX < row.length; pixelX += 1) {
                  if (row[pixelX] === character) markerPixels.push({ x: frame.x + pixelX, y: frame.y + pixelY, marker, shade });
                }
              });
            });
          }
          markerLayers[groupName].push(markerPixels);
        }
        if (kind === 'animation') {
          animations[groupName] = builtFrames;
          animationMeta[groupName] = {
            fps: asset.animationFps?.[groupName] ?? asset.fps ?? 1,
            loop: asset.animationLoop?.[groupName] ?? true,
          };
        } else if (kind === 'variant') {
          variants[groupName] = builtFrames;
          const topology = variantTopology(asset, groupName, grids);
          variantMeta[groupName] = topology ? { topology } : {};
        } else {
          const state = builtFrames[0];
          if (!state) throw new Error(`${asset.name}.${groupName} state has no frame`);
          states[groupName] = state;
        }
      }
      const assetId = asset.name === MISSING_ASSET_NAME ? MISSING_ASSET_ID : stableAssetId(asset.name);
      const collisionOwner = idOwners.get(assetId);
      if (collisionOwner && collisionOwner !== asset.name) {
        throw new Error(`Stable asset id collision: ${collisionOwner} and ${asset.name} both resolve to ${assetId}`);
      }
      idOwners.set(assetId, asset.name);
      assetsById[String(assetId)] = asset.name;
      const footprint = asset.placement?.footprint ?? [
        Math.max(1, Math.ceil(asset.size[0] / 16)),
        Math.max(1, Math.ceil(asset.size[1] / 16)),
      ];
      assetRecords[asset.name] = {
        assetId,
        category,
        pageId: packed.pageId,
        ...(asset.emissiveColors === undefined ? {} : { emissiveFrames: compileEmissiveFrames(asset, palette) }),
        ...(asset.bakedShadowColor === undefined ? {} : { bakedShadow: compileBakedShadow(asset, palette, seasonSource) }),
        anchor: asset.anchor,
        collision: asset.collision ?? [],
        animations,
        animationMeta,
        variants,
        variantMeta,
        states,
        ...(asset.charset && asset.glyphSize && asset.cellSize && asset.columns ? {
          font: {
            charset: asset.charset,
            glyphSize: asset.glyphSize,
            cellSize: asset.cellSize,
            columns: asset.columns,
          },
        } : {}),
        ...(asset.slice ? { slice: asset.slice } : {}),
        ...(asset.uiSizing ? { uiSizing: asset.uiSizing } : {}),
        ...(asset.uiRequiredStates ? { uiRequiredStates: asset.uiRequiredStates } : {}),
        tags: assetTags(asset),
        placement: {
          layer: asset.placement?.layer ?? defaultLayer(category),
          footprint,
          blocksMovement: asset.placement?.blocksMovement ?? Boolean(asset.collision?.length),
          builderAvailable: asset.approved === true && asset.placement?.builderAvailable === true,
        },
      };
      assetCategories[asset.name] = category;
      assetPacks[asset.name] = packId;
      markerAssetPages[asset.name] = packed.pageId;
      if (Object.values(markerLayers).some((frames) => frames.some((pixels) => pixels.length > 0))) {
        markerRecords[asset.name] = markerLayers;
      }
    }
    for (const page of pages) {
      const shadowSelections = pageShadowSelections(Object.fromEntries(page.assets.map((asset) => [
        asset.name, assetRecords[asset.name] as DeclaredPageAsset,
      ])));
      const pagePlacements = placements.get(page.pageId) ?? [];
      const detailPlacements: DetailPlacement[] = pagePlacements.map(({ asset, frame, sourceIndex }) => ({
        name: asset.name, sourceIndex, x: frame.x, y: frame.y, width: frame.width, height: frame.height }));
      const writeDetail = async (filename: string, rgba: Uint8Array, treatment: DetailTreatment): Promise<void> => {
        if (detailPages[filename] !== undefined) return;
        const bands = detailBands(page.height, detailPlacements), steps: Record<string, [number, number, string, number[]?][]> = {};
        for (const density of [2, 4] as const) {
          const made: { index: number; entry: [number, number, string, number[]?] }[] = [];
          for (const [index, band] of bands.entries()) {
            const detail = composeDetailBand({ width: page.width, rgba }, band, detailPlacements, detailArt, density, treatment);
            if (detail === null) continue;
            const entry: [number, number, string, number[]?] = [band.y, band.height, ''];
            // The name follows when the thread pool has compressed the band; PngWriter.settle() waits for it.
            await writer.queue(page.width * density, band.height * density, detail, filename => { entry[2] = filename; });
            made.push({ index, entry });
          }
          if (made.length === 0) continue;
          const redrawn = new Set([...detailArt[density].keys()].filter(name => treatment.native?.(name) !== true));
          for (const { index, entry } of made) {
            const peers = detailBandPeers(bands, index, detailPlacements, redrawn).map(peer => made.findIndex(candidate => candidate.index === peer));
            if (peers.length > 0) entry.push(peers);
          }
          steps[density] = made.map(({ entry }) => entry);
        }
        if (Object.keys(steps).length > 0) detailPages[filename] = steps;
      };
      const summer = painter.paint(page.width, page.height, pagePlacements, seasonSource.summer);
      const painted = seasons.map((season) => {
        const rgba = season === 'summer' ? summer.slice()
          : painter.repaint(summer, page.width, pagePlacements, seasonSource.summer, seasonSource[season]);
        const file = writer.write(page.width, page.height, rgba);
        if (shadowSelections.length === 0) return { season, rgba, file };
        const omitRgba = rgba.slice();
        clearDeclaredPagePixels(omitRgba, page.width, page.height, shadowSelections);
        return { season, rgba, file, omit: { rgba: omitRgba, file: writer.write(page.width, page.height, omitRgba) } };
      });
      for (const { season, rgba, file, omit } of painted) {
        const filename = await file;
        atlasRecords[`${page.pageId}:${season}`] = filename;
        const recoloured = new Set(detailPlacements.filter(({ x, y, width, height }) => {
          for (let row = y; row < y + height; row += 1) {
            const from = (row * page.width + x) * 4, to = from + width * 4;
            if (Buffer.compare(rgba.subarray(from, to), summer.subarray(from, to)) !== 0) return true;
          }
          return false;
        }).map(({ name }) => name));
        const native = (name: string): boolean => recoloured.has(name);
        await writeDetail(filename, rgba, { native });
        if (omit) {
          const omitFilename = await omit.file;
          omitAtlasRecords[`${page.pageId}:${season}`] = omitFilename;
          await writeDetail(omitFilename, omit.rgba, { native,
            clearShadow: name => (assetRecords[name] as DeclaredPageAsset).bakedShadow !== undefined });
        }
      }
    }
    if (mode === 'legacy') continue;
    const pageIds = new Set(pages.map((page) => page.pageId));
    const pack = JSON.stringify({
      schemaVersion: 1, packId,
      assets: Object.fromEntries(categoryAssets.map((asset) => [asset.name, {
        ...assetRecords[asset.name] as object,
        markerLayers: markerRecords[asset.name] ?? {},
      }])),
      pages: Object.fromEntries(Object.entries(pageRecords).filter(([id]) => pageIds.has(id))),
      atlases: Object.fromEntries(Object.entries(atlasRecords).filter(([id]) => pageIds.has(id.slice(0, id.lastIndexOf(':'))))),
      omitAtlases: Object.fromEntries(Object.entries(omitAtlasRecords).filter(([id]) => pageIds.has(id.slice(0, id.lastIndexOf(':'))))),
    });
    const packFile = contentAddressedFilename('pack', pack);
    await writeFile(new URL(packFile, outputRoot), pack);
    packs[packId] = packFile;
  }
  // Explicit authoring compatibility artifact; gameplay reads immutable packs.
  for (const category of mode === 'legacy' ? categories : []) {
    const categoryAssets = assets.filter((asset) => asset.category === category);
    await writeFile(new URL(`atlas_${category}.meta.json`, outputRoot), JSON.stringify({
      schemaVersion: ATLAS_CATEGORY_SCHEMA_VERSION,
      revision,
      category,
      assets: Object.fromEntries(categoryAssets.map((asset) => [asset.name, assetRecords[asset.name]])),
    }));
  }
  if (assetsById[String(MISSING_ASSET_ID)] !== MISSING_ASSET_NAME) {
    throw new Error(`Required placeholder asset ${MISSING_ASSET_NAME} is missing`);
  }
  validateAtlasPages(pageRecords, assetRecords as Record<string, BuiltPageAsset>, atlasRecords, seasons);
  const runtimeMetadata = { ...metadata };
  delete runtimeMetadata['assets'];
  if (mode === 'packs') {
    // The last queued bands get their filenames only after compression. Keep both detail indexes outside the world revision.
    await writer.settle();
    const pages = packDetailPages(detailPages, atlasRecords, omitAtlasRecords);
    await writeFile(new URL('atlas.packs-detail.json', outputRoot), JSON.stringify({ schemaVersion: 1, pages }));
    await writeFile(new URL('atlas.packs-review.json', outputRoot), JSON.stringify(runtimeMetadata));
    runtimeMetadata['atlases'] = {};
    delete runtimeMetadata['omitAtlases'];
    delete runtimeMetadata['pages'];
    delete runtimeMetadata['assetCategories'];
    await writeFile(new URL('atlas.packs.json', outputRoot), JSON.stringify(runtimeMetadata));
    console.log(`Built ${packIds.length} semantic packs (${Object.keys(pageRecords).length} pages per season).`);
    return;
  }
  delete runtimeMetadata['packs'];
  delete runtimeMetadata['assetPacks'];
  await writeFile(new URL('atlas.meta.json', outputRoot), JSON.stringify(runtimeMetadata));
  await writeFile(new URL('atlas.markers.json', outputRoot), JSON.stringify({
    schemaVersion: 2, revision, assetPages: markerAssetPages, assets: markerRecords,
  }));
  const registry = {
    schemaVersion: ASSET_REGISTRY_SCHEMA_VERSION,
    revision,
    revisionId,
    placeholderAssetId: MISSING_ASSET_ID,
    assets: Object.entries(assetRecords)
      .map(([name, value]) => compactRegistryAsset(name, value as RegistrySourceRecord))
      .sort((left, right) => left.assetId - right.assetId),
  };
  await writeFile(new URL('asset-registry.json', outputRoot), `${JSON.stringify(registry, null, 2)}\n`);
  await Promise.all([copyJsonAssets('maps'), copyJsonAssets('music'), copyJsonAssets('sfx')]);
  await buildBackdropPages();
  console.log(`Built ${assets.length} assets across ${categories.length} atlas categories (${Object.keys(pageRecords).length} pages per season).`);
}

/** The folder of an earlier build whose unchanged pages are taken over; CI puts its last build there, so that nothing
 * old stays in the output. */
function earlierBuild(): URL {
  const folder = process.env['ORCHARD_ATLAS_EARLIER'];
  return folder ? new URL(`${folder.replace(/\/$/, '')}/`, workspaceRoot) : outputRoot;
}

export async function buildAtlases(): Promise<void> {
  const detailArt = await loadDetailArt(await loadAssets());
  const detailPages: DetailPages = {}, memory = pageMemory(earlierBuild(), new URL('packages/assets/.atlas-pages.json', workspaceRoot));
  const writer = new PngWriter(outputRoot, memory);
  await buildAtlasMode('legacy', detailArt, detailPages, writer);
  await buildAtlasMode('packs', detailArt, detailPages, writer);
  await memory.save();
  console.log(`Compressed ${writer.counts.compressed} pages, took ${writer.counts.reused} from the last build.`);
  // Its own file: atlas.packs.json is the world's asset revision, and detail art must not change it.
  await writeFile(new URL('atlas.detail.json', outputRoot), JSON.stringify({ schemaVersion: 1, pages: detailPages }));
  console.log(`Built detail art for ${Object.keys(detailPages).length} pages.`);
  console.log(`Published ${await publishWardrobe(outputRoot, detailArt)} wardrobe sheets.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await buildAtlases();
