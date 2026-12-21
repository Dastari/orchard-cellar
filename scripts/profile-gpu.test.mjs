import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import {
  HARDWARE_UNSUPPORTED_EXIT_CODE,
  chromiumLaunchOptions,
  classifyBrowserRenderer,
  longFrameStats,
  probeHostGraphics,
  summarizeSeries,
} from './profile-gpu-capability.mjs';

test('classifyBrowserRenderer accepts genuine hardware GPU in hardware mode', () => {
  const verdict = classifyBrowserRenderer({
    mode: 'hardware',
    cdpGpu: {
      devices: [
        {
          vendorId: 0x1002,
          deviceId: 0x744c,
          vendorString: 'AMD',
          deviceString: 'AMD Radeon RX 7900 XT (RADV NAVI31)',
          driverVendor: 'Mesa',
          driverVersion: '24.2.0',
        },
      ],
      auxAttributes: {
        glVendor: 'Google Inc. (AMD)',
        glRenderer: 'ANGLE (AMD, AMD Radeon RX 7900 XT (RADV NAVI31), OpenGL 4.6)',
        glVersion: 'OpenGL ES 3.0 (ANGLE)',
        glImplementationParts: '(gl=egl-angle,angle=opengl)',
      },
      featureStatus: {
        '2d_canvas': 'enabled',
        gpu_compositing: 'enabled',
        webgl: 'enabled',
        webgl2: 'enabled',
      },
    },
    webglProbe: {
      kind: 'webgl2',
      unmaskedVendor: 'Google Inc. (AMD)',
      unmaskedRenderer: 'ANGLE (AMD, AMD Radeon RX 7900 XT (RADV NAVI31), OpenGL 4.6)',
      timerQueryWebgl2: true,
    },
  });

  assert.equal(verdict.actualRendererClass, 'hardware');
  assert.equal(verdict.verificationStatus, 'measured-hardware');
  assert.equal(verdict.hardwareVerified, true);
  assert.equal(verdict.canvas2dAccelerated, true);
  assert.equal(verdict.gpuCompositingAccelerated, true);
  assert.equal(verdict.webglAccelerated, true);
  assert.equal(verdict.gpuTimingSupport.webgl2DisjointTimerQuery.supported, true);
  assert.equal(verdict.gpuTimingSupport.cdpGpuTrace.supported, true);
});

test('classifyBrowserRenderer marks WebGL2 timer query unsupported on hardware when extension missing', () => {
  const verdict = classifyBrowserRenderer({
    mode: 'hardware',
    cdpGpu: {
      devices: [{ vendorId: 0x106b, deviceId: 0x0001, deviceString: 'Apple M3 Pro' }],
      auxAttributes: {
        glVendor: 'Google Inc. (Apple)',
        glRenderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Pro, Unspecified Version)',
        glImplementationParts: '(gl=egl-angle,angle=metal)',
      },
      featureStatus: {
        '2d_canvas': 'enabled',
        gpu_compositing: 'enabled',
        webgl: 'enabled',
      },
    },
    webglProbe: {
      kind: 'webgl2',
      unmaskedVendor: 'Google Inc. (Apple)',
      unmaskedRenderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Pro, Unspecified Version)',
      timerQueryWebgl2: false,
    },
  });

  assert.equal(verdict.hardwareVerified, true);
  assert.equal(verdict.verificationStatus, 'measured-hardware');
  assert.equal(verdict.gpuTimingSupport.webgl2DisjointTimerQuery.supported, false);
  assert.equal(
    verdict.gpuTimingSupport.webgl2DisjointTimerQuery.reason,
    'ext_disjoint_timer_query_webgl2_unavailable',
  );
});

test('classifyBrowserRenderer refuses SwiftShader even when 2d_canvas and timerQuery report enabled', () => {
  const verdict = classifyBrowserRenderer({
    mode: 'hardware',
    cdpGpu: {
      devices: [
        {
          vendorId: 65535,
          deviceId: 65535,
          vendorString: 'Google Inc. (Google)',
          deviceString: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver-5.0.0)',
          driverVendor: 'SwANGLE',
          driverVersion: '5.0.0',
        },
      ],
      auxAttributes: {
        glVendor: 'Google Inc. (Google)',
        glRenderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver-5.0.0)',
        glImplementationParts: '(gl=egl-angle,angle=swiftshader)',
      },
      featureStatus: {
        '2d_canvas': 'enabled',
        gpu_compositing: 'enabled',
        webgl: 'enabled',
      },
    },
    webglProbe: {
      kind: 'webgl2',
      unmaskedVendor: 'Google Inc. (Google)',
      unmaskedRenderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
      timerQueryWebgl2: true,
    },
  });

  assert.equal(verdict.actualRendererClass, 'software');
  assert.equal(verdict.verificationStatus, 'unsupported');
  assert.equal(verdict.hardwareVerified, false);
  assert.equal(verdict.gpuTimingSupport.supported, false);
  assert.equal(verdict.gpuTimingSupport.webgl2DisjointTimerQuery.supported, false);
  assert.equal(verdict.gpuTimingSupport.webgl2DisjointTimerQuery.rawExtensionReported, true);
});

test('classifyBrowserRenderer refuses disabled GL (--disable-software-rasterizer without GPU)', () => {
  const verdict = classifyBrowserRenderer({
    mode: 'hardware',
    cdpGpu: {
      devices: [{ vendorId: 4098, deviceId: 5056, vendorString: '', deviceString: '', driverVendor: '' }],
      auxAttributes: {
        glVendor: '',
        glRenderer: '',
        glImplementationParts: '(gl=disabled,angle=none)',
      },
      featureStatus: {
        '2d_canvas': 'disabled_software',
        gpu_compositing: 'disabled_software',
        webgl: 'disabled_off',
      },
    },
    webglProbe: { kind: null, timerQueryWebgl2: false },
    hostGraphics: {
      platform: 'linux',
      hostHasUsableDrmGpu: false,
      pciGpus: [{ description: '01:00.0 VGA AMD Granite Ridge', kernelDriverInUse: 'vfio-pci' }],
    },
  });

  assert.equal(verdict.actualRendererClass, 'software');
  assert.equal(verdict.verificationStatus, 'unsupported');
  assert.equal(verdict.hardwareVerified, false);
  assert.ok(verdict.reasons.some((r) => r.includes('vfio-pci')));
});

test('classifyBrowserRenderer rejects Mesa llvmpipe and software 2d_canvas fallback in hardware mode', () => {
  const llvmpipe = classifyBrowserRenderer({
    mode: 'hardware',
    cdpGpu: {
      devices: [{ vendorId: 0x10005, deviceId: 0, deviceString: 'llvmpipe (LLVM 17.0.6, 256 bits)' }],
      auxAttributes: {
        glVendor: 'Mesa',
        glRenderer: 'llvmpipe (LLVM 17.0.6, 256 bits)',
        glImplementationParts: '(gl=egl-angle,angle=opengl)',
      },
      featureStatus: { '2d_canvas': 'enabled', gpu_compositing: 'enabled', webgl: 'enabled' },
    },
  });
  assert.equal(llvmpipe.hardwareVerified, false);
  assert.equal(llvmpipe.verificationStatus, 'unsupported');

  const swCanvas = classifyBrowserRenderer({
    mode: 'hardware',
    cdpGpu: {
      devices: [{ vendorId: 0x10de, deviceId: 0x2684, deviceString: 'NVIDIA RTX 4090' }],
      auxAttributes: {
        glVendor: 'Google Inc. (NVIDIA)',
        glRenderer: 'ANGLE (NVIDIA, Vulkan 1.3)',
        glImplementationParts: '(gl=egl-angle,angle=vulkan)',
      },
      featureStatus: { '2d_canvas': 'disabled_software', gpu_compositing: 'enabled', webgl: 'enabled' },
    },
  });
  assert.equal(swCanvas.hardwareVerified, false);
  assert.equal(swCanvas.verificationStatus, 'unsupported');
});

test('classifyBrowserRenderer clearly labels software control mode', () => {
  const sw = classifyBrowserRenderer({
    mode: 'software',
    cdpGpu: {
      devices: [],
      auxAttributes: { glVendor: '', glRenderer: '', glImplementationParts: '(gl=disabled,angle=none)' },
      featureStatus: { '2d_canvas': 'unavailable_software', gpu_compositing: 'disabled_software', webgl: 'disabled_off' },
    },
    webglProbe: { kind: null, timerQueryWebgl2: false },
  });
  assert.equal(sw.actualRendererClass, 'software');
  assert.equal(sw.verificationStatus, 'measured-software-control');
  assert.equal(sw.hardwareVerified, false);
  assert.equal(sw.gpuTimingSupport.supported, false);
});

test('chromiumLaunchOptions enforces mode-specific flags and rejects software flags in hardware mode', () => {
  const hw = chromiumLaunchOptions('hardware');
  assert.ok(hw.args.includes('--disable-software-rasterizer'));
  assert.ok(!hw.args.includes('--enable-unsafe-swiftshader'));

  assert.throws(
    () => chromiumLaunchOptions('hardware', { extraArgs: ['--use-angle=swiftshader'] }),
    /forbids software flag/,
  );

  const swCpu = chromiumLaunchOptions('software', { softwareBackend: 'cpu' });
  assert.ok(swCpu.args.includes('--disable-gpu'));

  const swAngle = chromiumLaunchOptions('software', { softwareBackend: 'swiftshader' });
  assert.ok(swAngle.args.includes('--use-angle=swiftshader'));
  assert.ok(swAngle.args.includes('--enable-unsafe-swiftshader'));

  const auto = chromiumLaunchOptions('auto');
  assert.deepEqual(auto.args, ['--disable-background-networking']);
});

test('summarizeSeries and longFrameStats compute accurate percentiles and thresholds', () => {
  const series = Array.from({ length: 100 }, (_, i) => i + 1);
  const stats = summarizeSeries(series);
  assert.equal(stats.count, 100);
  assert.equal(stats.min, 1);
  assert.equal(stats.p50, 50);
  assert.equal(stats.p95, 95);
  assert.equal(stats.p99, 99);
  assert.equal(stats.max, 100);
  assert.equal(stats.mean, 50.5);

  const lf = longFrameStats([10, 16.67, 20.5, 25.1, 34, 55], [5, 18, 26, 40, 51, 12]);
  assert.equal(lf.intervalOver20ms, 4);
  assert.equal(lf.intervalOver25ms, 3);
  assert.equal(lf.intervalOver33_3ms, 2);
  assert.equal(lf.intervalOver50ms, 1);
  assert.equal(lf.costOver16_7ms, 4);
  assert.equal(lf.costOver25ms, 3);
  assert.equal(lf.costOver33_3ms, 2);
  assert.equal(lf.costOver50ms, 1);
});

test('profile-gpu.mjs --mode=hardware refuses software fallback when host lacks usable GPU', () => {
  const host = probeHostGraphics();
  if (host.platform !== 'linux' || host.hostHasUsableDrmGpu !== false) {
    // On hosts that actually have a physical GPU, --probe-only validates hardware probe path.
    return;
  }
  const outDir = mkdtempSync(join(tmpdir(), 'orchard-gpu-refusal-'));
  try {
    const res = spawnSync(
      process.execPath,
      ['scripts/profile-gpu.mjs', '--mode=hardware', `--out=${outDir}`],
      { encoding: 'utf8', timeout: 60_000 },
    );
    assert.equal(
      res.status,
      HARDWARE_UNSUPPORTED_EXIT_CODE,
      `Expected exit code ${HARDWARE_UNSUPPORTED_EXIT_CODE}, got ${res.status}\nstdout:\n${res.stdout}\nstderr:\n${res.stderr}`,
    );
    const report = JSON.parse(readFileSync(join(outDir, 'summary.json'), 'utf8'));
    assert.equal(report.refused, true);
    assert.equal(report.verification.hardwareVerified, false);
    assert.equal(report.verification.verificationStatus, 'unsupported');
    assert.equal(report.verification.gpuTimingSupport.supported, false);
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});
