/* global document */
/**
 * Graphics capability probing, hardware GPU verification, and frame-timing statistics
 * shared by `scripts/profile-gpu.mjs` and `scripts/profile-orchard.mjs`.
 *
 * Clearly distinguishes:
 *   - measured-hardware          (verified physical GPU with accelerated 2D canvas + compositing)
 *   - measured-software-control  (explicit software rasterizer / SwiftShader control)
 *   - unsupported                (hardware verification requested, but no physical GPU available)
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, arch, platform, release } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';

export const HARDWARE_UNSUPPORTED_EXIT_CODE = 2;

export const DEFAULT_LIVE_MAP_ARCHIVE =
  '/home/toby/.local/state/orchard-release/20261218-bca1d920/readback/live-map.json';
export const DEFAULT_SHARED_NODE_MODULES = '/home/toby/projects/orchard-cellar/node_modules';
export const DEFAULT_SHARED_ASSETS = '/home/toby/projects/orchard-cellar/packages/assets/generated';

const SOFTWARE_RENDERER_PATTERN =
  /swiftshader|swangle|llvmpipe|softpipe|lavapipe|microsoft basic render driver|basic render driver|google swiftshader|software rasterizer|angle=swiftshader|gl=swiftshader|\bwarp\b/i;
const DISABLED_GL_PATTERN = /gl=disabled|angle=none/i;

function runOptionalCommand(file, args) {
  try {
    return execFileSync(file, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000,
    }).trim();
  } catch {
    return null;
  }
}

export function resolveGeneratedAssetsDir(explicit) {
  const candidates = [
    explicit,
    process.env.GENERATED_ASSETS,
    resolve('packages/assets/generated'),
    DEFAULT_SHARED_ASSETS,
  ].filter(Boolean);
  for (const dir of candidates) {
    if (existsSync(join(dir, 'asset-registry.json'))) return resolve(dir);
  }
  return resolve(explicit || process.env.GENERATED_ASSETS || 'packages/assets/generated');
}

export function resolveDefaultLiveMapPath(explicit) {
  const candidates = [explicit, process.env.LIVE_MAP_PATH, DEFAULT_LIVE_MAP_ARCHIVE].filter(Boolean);
  for (const file of candidates) {
    if (existsSync(file)) return resolve(file);
  }
  return explicit ? resolve(explicit) : null;
}

export function resolvePlaywrightModule(explicit) {
  const candidates = [
    explicit,
    process.env.PLAYWRIGHT_MODULE,
    resolve('node_modules/playwright-core/index.mjs'),
    join(DEFAULT_SHARED_NODE_MODULES, 'playwright-core/index.mjs'),
  ].filter(Boolean);
  for (const mod of candidates) {
    if (existsSync(mod)) return mod;
  }
  const npxRoot = join(homedir(), '.npm/_npx');
  if (existsSync(npxRoot)) {
    try {
      for (const entry of readdirSync(npxRoot)) {
        const candidate = join(npxRoot, entry, 'node_modules/playwright-core/index.mjs');
        if (existsSync(candidate)) return candidate;
      }
    } catch {
      // Ignore unreadable npm cache directories.
    }
  }
  return 'playwright-core';
}

export function resolveSharedNodeModulesDir(explicit) {
  const candidates = [
    explicit,
    process.env.ORCHARD_NODE_MODULES,
    resolve('node_modules'),
    DEFAULT_SHARED_NODE_MODULES,
  ].filter(Boolean);
  for (const dir of candidates) {
    if (existsSync(join(dir, 'vite'))) return resolve(dir);
  }
  return resolve(explicit || process.env.ORCHARD_NODE_MODULES || DEFAULT_SHARED_NODE_MODULES);
}

/**
 * Vite plugin that resolves bare npm package specifiers from a shared
 * `node_modules` directory (e.g. `/home/toby/projects/orchard-cellar/node_modules`)
 * when running from a worktree without a local `node_modules` install.
 */
export function sharedNodeModulesPlugin(sharedNodeModulesDir = resolveSharedNodeModulesDir()) {
  const pkgRoot = dirname(sharedNodeModulesDir);
  const req = createRequire(join(pkgRoot, 'package.json'));
  return {
    name: 'orchard-shared-node-modules',
    resolveId(source) {
      if (
        !source ||
        source.startsWith('.') ||
        source.startsWith('/') ||
        source.startsWith('\0') ||
        source.startsWith('@orchard/') ||
        source.startsWith('node:')
      ) {
        return null;
      }
      try {
        // Resolve ESM exports field first when available (e.g. @noble/hashes/sha2.js).
        const parts = source.startsWith('@')
          ? [source.split('/').slice(0, 2).join('/'), source.split('/').slice(2).join('/')]
          : [source.split('/')[0], source.split('/').slice(1).join('/')];
        const pkgDir = join(sharedNodeModulesDir, parts[0]);
        const pkgJsonPath = join(pkgDir, 'package.json');
        if (existsSync(pkgJsonPath)) {
          const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
          const subpath = parts[1] ? `./${parts[1]}` : '.';
          const exp = pkg.exports;
          if (exp && typeof exp === 'object') {
            const target = exp[subpath];
            const picked =
              typeof target === 'string'
                ? target
                : target && typeof target === 'object'
                  ? target.import || target.browser || target.default
                  : null;
            if (typeof picked === 'string') {
              const full = resolve(pkgDir, picked);
              if (existsSync(full)) return full;
            }
          }
          if (!parts[1] && typeof pkg.module === 'string') {
            const full = resolve(pkgDir, pkg.module);
            if (existsSync(full)) return full;
          }
        }
        return req.resolve(source);
      } catch {
        return null;
      }
    },
  };
}

function parseLinuxPciGpus(lspciOutput) {
  if (!lspciOutput) return [];
  const gpus = [];
  let current = null;
  for (const rawLine of lspciOutput.split('\n')) {
    const line = rawLine.trimEnd();
    if (!line) continue;
    if (!/^\s/.test(line)) {
      if (/\b(VGA compatible controller|3D controller|Display controller)\b/i.test(line)) {
        current = { description: line.trim(), kernelDriverInUse: null, kernelModules: null };
        gpus.push(current);
      } else {
        current = null;
      }
    } else if (current) {
      const driverMatch = line.match(/Kernel driver in use:\s*(.+)$/i);
      if (driverMatch) current.kernelDriverInUse = driverMatch[1].trim();
      const modMatch = line.match(/Kernel modules:\s*(.+)$/i);
      if (modMatch) current.kernelModules = modMatch[1].trim();
    }
  }
  return gpus;
}

export function probeHostGraphics() {
  const currentPlatform = platform();
  let drmNodes = [];
  if (currentPlatform === 'linux' && existsSync('/dev/dri')) {
    try {
      drmNodes = readdirSync('/dev/dri')
        .filter((name) => /^(card\d+|renderD\d+)$/.test(name))
        .sort();
    } catch {
      drmNodes = [];
    }
  }
  let sysfsDrmEntries = [];
  if (currentPlatform === 'linux' && existsSync('/sys/class/drm')) {
    try {
      sysfsDrmEntries = readdirSync('/sys/class/drm')
        .filter((name) => name !== 'version')
        .sort();
    } catch {
      sysfsDrmEntries = [];
    }
  }
  const pciGpus =
    currentPlatform === 'linux' ? parseLinuxPciGpus(runOptionalCommand('lspci', ['-k'])) : [];
  const virtualization =
    currentPlatform === 'linux' ? runOptionalCommand('systemd-detect-virt', []) : null;

  const displayEnv = {
    DISPLAY: process.env.DISPLAY || null,
    WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY || null,
    XDG_SESSION_TYPE: process.env.XDG_SESSION_TYPE || null,
  };
  const softwareEnvOverrides = {
    LIBGL_ALWAYS_SOFTWARE: process.env.LIBGL_ALWAYS_SOFTWARE || null,
    GALLIUM_DRIVER: process.env.GALLIUM_DRIVER || null,
    MESA_LOADER_DRIVER_OVERRIDE: process.env.MESA_LOADER_DRIVER_OVERRIDE || null,
  };
  const forcedSoftwareEnv =
    softwareEnvOverrides.LIBGL_ALWAYS_SOFTWARE === '1' ||
    /llvmpipe|softpipe|swrast|zink/i.test(
      `${softwareEnvOverrides.GALLIUM_DRIVER ?? ''} ${softwareEnvOverrides.MESA_LOADER_DRIVER_OVERRIDE ?? ''}`,
    );

  const hostHasUsableDrmGpu =
    currentPlatform === 'linux' ? drmNodes.length > 0 && !forcedSoftwareEnv : null;

  return {
    platform: currentPlatform,
    arch: arch(),
    kernel: release(),
    virtualization: virtualization && virtualization !== 'none' ? virtualization : null,
    drmNodes,
    sysfsDrmEntries,
    pciGpus,
    displayEnv,
    softwareEnvOverrides,
    forcedSoftwareEnv,
    hostHasUsableDrmGpu,
  };
}

export function normalizeGpuMode(mode) {
  const normalized = String(mode ?? 'auto').toLowerCase();
  if (normalized === 'hardware' || normalized === 'software' || normalized === 'auto') {
    return normalized;
  }
  throw new Error(`Invalid GPU mode "${mode}". Expected "hardware", "software", or "auto".`);
}

export function chromiumLaunchOptions(mode, options = {}) {
  const normalizedMode = normalizeGpuMode(mode);
  const { headed = false, softwareBackend = 'cpu', extraArgs = [] } = options;
  const extra = Array.isArray(extraArgs) ? extraArgs.filter(Boolean) : [];

  if (normalizedMode === 'hardware') {
    for (const arg of extra) {
      if (/^--disable-gpu\b|--enable-unsafe-swiftshader\b|--use-angle=swiftshader\b/i.test(arg)) {
        throw new Error(`Hardware verification mode forbids software flag "${arg}".`);
      }
    }
    return {
      channel: 'chrome',
      headless: !headed,
      args: ['--disable-background-networking', '--disable-software-rasterizer', ...extra],
    };
  }

  if (normalizedMode === 'software') {
    if (softwareBackend !== 'cpu' && softwareBackend !== 'swiftshader') {
      throw new Error(
        `Invalid software backend "${softwareBackend}". Expected "cpu" or "swiftshader".`,
      );
    }
    const softwareArgs =
      softwareBackend === 'swiftshader'
        ? [
            '--disable-background-networking',
            '--use-gl=angle',
            '--use-angle=swiftshader',
            '--enable-unsafe-swiftshader',
          ]
        : ['--disable-background-networking', '--disable-gpu'];
    return {
      channel: 'chrome',
      headless: !headed,
      args: [...softwareArgs, ...extra],
    };
  }

  return {
    channel: 'chrome',
    headless: !headed,
    args: ['--disable-background-networking', ...extra],
  };
}

function isAcceleratedFeatureStatus(status) {
  const value = String(status ?? '').trim();
  if (!value) return false;
  return /^enabled(?:$|_)/i.test(value) && !/software|off|disabled|unavailable/i.test(value);
}

function isSoftwareFeatureStatus(status) {
  const value = String(status ?? '').trim();
  return /software/i.test(value);
}

function isSoftwareDevice(device) {
  if (!device || typeof device !== 'object') return false;
  if (device.vendorId === 0xffff || device.deviceId === 0xc0de) return true;
  if (device.vendorId === 0x1414 && device.deviceId === 0x008c) return true;
  const text = `${device.vendorString ?? ''} ${device.deviceString ?? ''} ${device.driverVendor ?? ''}`;
  return SOFTWARE_RENDERER_PATTERN.test(text);
}

export function classifyBrowserRenderer({ cdpGpu, webglProbe = null, mode = 'auto', hostGraphics = null }) {
  const normalizedMode = normalizeGpuMode(mode);
  const aux = cdpGpu?.auxAttributes ?? {};
  const featureStatus = cdpGpu?.featureStatus ?? {};
  const devices = Array.isArray(cdpGpu?.devices) ? cdpGpu.devices : [];

  const glVendor = String(aux.glVendor ?? '');
  const glRenderer = String(aux.glRenderer ?? '');
  const glVersion = String(aux.glVersion ?? '');
  const glImplementationParts = String(aux.glImplementationParts ?? '');
  const unmaskedVendor = String(webglProbe?.unmaskedVendor ?? '');
  const unmaskedRenderer = String(webglProbe?.unmaskedRenderer ?? '');
  const webglKind = webglProbe?.kind ?? null;

  const combinedRendererText = [
    glVendor,
    glRenderer,
    glImplementationParts,
    unmaskedVendor,
    unmaskedRenderer,
  ]
    .filter(Boolean)
    .join(' | ');

  const deviceLooksSoftware = devices.length > 0 && devices.every(isSoftwareDevice);
  const glIsSoftware =
    aux.softwareRendering === true ||
    SOFTWARE_RENDERER_PATTERN.test(combinedRendererText) ||
    deviceLooksSoftware;
  const glIsDisabled =
    DISABLED_GL_PATTERN.test(glImplementationParts) || (!glRenderer && !unmaskedRenderer);

  const canvas2dStatus = String(featureStatus['2d_canvas'] ?? 'unknown');
  const gpuCompositingStatus = String(featureStatus.gpu_compositing ?? 'unknown');
  const webglStatus = String(featureStatus.webgl ?? 'unknown');
  const webgl2Status = String(featureStatus.webgl2 ?? 'unknown');

  const canvas2dAccelerated =
    !glIsSoftware && !glIsDisabled && isAcceleratedFeatureStatus(canvas2dStatus);
  const gpuCompositingAccelerated =
    !glIsSoftware && !glIsDisabled && isAcceleratedFeatureStatus(gpuCompositingStatus);
  const webglAccelerated =
    !glIsSoftware &&
    !glIsDisabled &&
    (webglKind === 'webgl2' || webglKind === 'webgl') &&
    (isAcceleratedFeatureStatus(webglStatus) || isAcceleratedFeatureStatus(webgl2Status));

  const hardwareReady =
    !glIsSoftware && !glIsDisabled && canvas2dAccelerated && gpuCompositingAccelerated;

  const reasons = [];
  if (hostGraphics?.platform === 'linux' && hostGraphics.hostHasUsableDrmGpu === false) {
    const vfioGpus = (hostGraphics.pciGpus ?? []).filter((g) => g.kernelDriverInUse === 'vfio-pci');
    if (vfioGpus.length > 0) {
      reasons.push(
        `Host PCI GPU (${vfioGpus[0].description}) is bound to vfio-pci with no /dev/dri render nodes.`,
      );
    } else if (hostGraphics.forcedSoftwareEnv) {
      reasons.push('Host environment forces Mesa/GL software rendering.');
    } else {
      reasons.push('Host Linux environment exposes no /dev/dri card or renderD nodes.');
    }
  }
  if (glIsSoftware) {
    reasons.push(
      `Browser GL renderer is software (${glRenderer || unmaskedRenderer || glImplementationParts || 'software'}).`,
    );
  }
  if (glIsDisabled) {
    reasons.push(
      `Browser GL backend is disabled or empty (${glImplementationParts || 'no glRenderer'}).`,
    );
  }
  if (!isAcceleratedFeatureStatus(canvas2dStatus)) {
    reasons.push(`Chrome 2d_canvas featureStatus is "${canvas2dStatus}" (not hardware accelerated).`);
  }
  if (!isAcceleratedFeatureStatus(gpuCompositingStatus)) {
    reasons.push(
      `Chrome gpu_compositing featureStatus is "${gpuCompositingStatus}" (not hardware accelerated).`,
    );
  }

  let actualRendererClass;
  if (hardwareReady) actualRendererClass = 'hardware';
  else if (
    glIsSoftware ||
    isSoftwareFeatureStatus(canvas2dStatus) ||
    isSoftwareFeatureStatus(gpuCompositingStatus)
  ) {
    actualRendererClass = 'software';
  } else {
    actualRendererClass = 'disabled';
  }

  let verificationStatus;
  let hardwareVerified;
  if (normalizedMode === 'hardware') {
    if (hardwareReady) {
      verificationStatus = 'measured-hardware';
      hardwareVerified = true;
    } else {
      verificationStatus = 'unsupported';
      hardwareVerified = false;
    }
  } else if (normalizedMode === 'software') {
    if (hardwareReady) {
      verificationStatus = 'unexpected-hardware';
      hardwareVerified = false;
      reasons.push('Software control mode was requested, but Chrome reported hardware acceleration.');
    } else {
      verificationStatus = 'measured-software-control';
      hardwareVerified = false;
    }
  } else if (hardwareReady) {
    verificationStatus = 'measured-hardware';
    hardwareVerified = true;
  } else if (actualRendererClass === 'software') {
    verificationStatus = 'measured-software-control';
    hardwareVerified = false;
  } else {
    verificationStatus = 'unsupported';
    hardwareVerified = false;
  }

  const rawWebgl2TimerQuery = Boolean(webglProbe?.timerQueryWebgl2);
  const webgl2TimerQuerySupported = Boolean(
    hardwareReady && webglAccelerated && rawWebgl2TimerQuery,
  );
  const webgl2TimerQueryReason = !hardwareReady
    ? actualRendererClass === 'software'
      ? 'software_renderer_refuses_gpu_timings'
      : 'hardware_gpu_unavailable'
    : !webglAccelerated
      ? 'webgl2_not_hardware_accelerated'
      : rawWebgl2TimerQuery
        ? 'supported'
        : 'ext_disjoint_timer_query_webgl2_unavailable';

  const cdpGpuTraceSupported = Boolean(hardwareReady);
  const cdpGpuTraceReason = hardwareReady
    ? 'supported'
    : actualRendererClass === 'software'
      ? 'software_renderer_no_hardware_gpu_trace'
      : 'hardware_gpu_unavailable';

  const rendererDisplay =
    glRenderer || unmaskedRenderer || glImplementationParts || '(no GL renderer)';
  const summary = hardwareVerified
    ? `MEASURED HARDWARE (${rendererDisplay}; 2d_canvas=${canvas2dStatus}; gpu_compositing=${gpuCompositingStatus})`
    : verificationStatus === 'measured-software-control'
      ? `MEASURED SOFTWARE CONTROL (${rendererDisplay}; 2d_canvas=${canvas2dStatus}; gpu_compositing=${gpuCompositingStatus})`
      : `UNSUPPORTED FOR HARDWARE VERIFICATION (actual=${actualRendererClass}; ${rendererDisplay}; 2d_canvas=${canvas2dStatus}; gpu_compositing=${gpuCompositingStatus})`;

  return {
    requestedMode: normalizedMode,
    actualRendererClass,
    verificationStatus,
    hardwareVerified,
    canvas2dAccelerated,
    gpuCompositingAccelerated,
    webglAccelerated,
    gpuTimingSupport: {
      supported: webgl2TimerQuerySupported || cdpGpuTraceSupported,
      webgl2DisjointTimerQuery: {
        supported: webgl2TimerQuerySupported,
        rawExtensionReported: rawWebgl2TimerQuery,
        reason: webgl2TimerQueryReason,
      },
      cdpGpuTrace: {
        supported: cdpGpuTraceSupported,
        reason: cdpGpuTraceReason,
      },
    },
    renderer: {
      glVendor,
      glRenderer,
      glVersion,
      glImplementationParts,
      softwareRendering: aux.softwareRendering ?? null,
      featureStatus: {
        '2d_canvas': canvas2dStatus,
        canvas_oop_rasterization: featureStatus.canvas_oop_rasterization ?? null,
        gpu_compositing: gpuCompositingStatus,
        webgl: webglStatus,
        webgl2: webgl2Status,
        vulkan: featureStatus.vulkan ?? null,
      },
      devices: devices.map((d) => ({
        vendorId: d.vendorId ?? null,
        deviceId: d.deviceId ?? null,
        vendorString: d.vendorString ?? '',
        deviceString: d.deviceString ?? '',
        driverVendor: d.driverVendor ?? '',
        driverVersion: d.driverVersion ?? '',
      })),
      webglProbe: webglProbe ?? null,
    },
    reasons,
    summary,
  };
}

export async function probeBrowserGraphics(browser, { mode = 'auto', hostGraphics = null } = {}) {
  const browserCdp = await browser.newBrowserCDPSession();
  let cdpGpu;
  try {
    const info = await browserCdp.send('SystemInfo.getInfo');
    cdpGpu = info.gpu;
  } finally {
    await browserCdp.detach().catch(() => undefined);
  }

  const probePage = await browser.newPage({
    viewport: { width: 320, height: 240 },
    serviceWorkers: 'block',
  });
  let webglProbe;
  try {
    webglProbe = await probePage.evaluate(() => {
      const canvas2d = document.createElement('canvas');
      const ctx2d = canvas2d.getContext('2d');
      const canvas2dAttributes = ctx2d?.getContextAttributes?.() ?? null;

      const canvasGl = document.createElement('canvas');
      const gl2 = canvasGl.getContext('webgl2');
      const gl1 = gl2 ? null : canvasGl.getContext('webgl');
      const gl = gl2 || gl1;
      if (!gl) {
        return {
          kind: null,
          vendor: null,
          renderer: null,
          unmaskedVendor: null,
          unmaskedRenderer: null,
          timerQueryWebgl2: false,
          canvas2dAttributes,
        };
      }
      const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
      const timerQuery = gl2 ? gl2.getExtension('EXT_disjoint_timer_query_webgl2') : null;
      return {
        kind: gl2 ? 'webgl2' : 'webgl',
        vendor: gl.getParameter(gl.VENDOR),
        renderer: gl.getParameter(gl.RENDERER),
        unmaskedVendor: debugInfo ? gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) : null,
        unmaskedRenderer: debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : null,
        timerQueryWebgl2: Boolean(timerQuery),
        canvas2dAttributes,
      };
    });
  } finally {
    await probePage.close();
  }

  return classifyBrowserRenderer({ cdpGpu, webglProbe, mode, hostGraphics });
}

export function round2(value) {
  return Number.isFinite(value) ? +value.toFixed(2) : 0;
}

export function summarizeSeries(values) {
  if (!Array.isArray(values) || values.length === 0) {
    return { count: 0, mean: 0, min: 0, p50: 0, p95: 0, p99: 0, max: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const pick = (q) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * q) - 1))];
  return {
    count: sorted.length,
    mean: round2(sum / sorted.length),
    min: round2(sorted[0]),
    p50: round2(pick(0.5)),
    p95: round2(pick(0.95)),
    p99: round2(pick(0.99)),
    max: round2(sorted[sorted.length - 1]),
  };
}

export function longFrameStats(intervals, costs = []) {
  const countAbove = (arr, threshold) => arr.filter((v) => v > threshold).length;
  return {
    intervalOver20ms: countAbove(intervals, 20),
    intervalOver25ms: countAbove(intervals, 25),
    intervalOver33_3ms: countAbove(intervals, 33.33),
    intervalOver50ms: countAbove(intervals, 50),
    costOver16_7ms: countAbove(costs, 16.67),
    costOver25ms: countAbove(costs, 25),
    costOver33_3ms: countAbove(costs, 33.33),
    costOver50ms: countAbove(costs, 50),
  };
}
