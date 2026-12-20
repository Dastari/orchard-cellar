import { installGameplayProtocol } from './gameplay-render-protocol-launcher.js';
import { GameplayFramePacing } from './gameplay-frame-pacing.js';
import { RenderMetrics } from '@orchard/engine/metrics';

/** Gameplay telemetry and opt-in F3 pacing. */
export const renderMetrics = new RenderMetrics();
export const renderDiagnostics = new GameplayFramePacing(renderMetrics);
export const renderMetricsSnapshot = () => renderMetrics.snapshot();

if (typeof window !== 'undefined') installGameplayProtocol(renderMetrics);
