import './shell/shell.css';

const initialParameters = new URLSearchParams(location.search);
const hasInitialOidcCallback = initialParameters.has('code') || initialParameters.has('error');
let callbackError: string | null = null;
if (hasInitialOidcCallback) {
  try {
    const { completeStudioOidcCallback } = await import('./shell/auth.js');
    await completeStudioOidcCallback();
  } catch (error: unknown) {
    callbackError = error instanceof Error ? error.message : String(error);
  }
}

const {
  StudioShellApp,
  StudioShellController,
  defaultStudioCanvasToolRegistry,
  registerBuiltinStudioCanvasTools,
} = await import('./shell/index.js');

const studioRoot = document.querySelector<HTMLCanvasElement>('#studio');
if (studioRoot === null) throw new Error('Missing Orchard Studio canvas');

/** The new frame is for trying out: localStorage 'orchard:studio:new-frame' = '1' on this computer opens it, and it publishes nothing. */
const paint = localStorage.getItem('orchard:studio:new-frame') === '1' ? await import('./tools/paint/index.js') : null;
let app: { mount(): void; render(): void } | null = null;
registerBuiltinStudioCanvasTools(defaultStudioCanvasToolRegistry);
const controller = new StudioShellController(
  async (environment, onChanged) => {
    const { StudioConnection } = await import('./shell/studio-connection.js');
    return new StudioConnection(environment, onChanged);
  },
  undefined,
  () => app?.render(),
  async (environment) => {
    const { prepareStudioOidcConnection } = await import('./shell/auth.js');
    return prepareStudioOidcConnection(environment);
  },
);
app = paint === null ? new StudioShellApp(studioRoot, controller) : new paint.StudioFrameApp(studioRoot, controller);
app.mount();

controller.chooseEnvironment('production');
if (callbackError !== null) {
  controller.session.failed(callbackError);
  app.render();
} else {
  // Every visit authenticates and connects; no editable sandbox is mounted.
  void controller.connectExplicit().catch(() => undefined);
}
