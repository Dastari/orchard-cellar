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
  StudioHost,
  StudioShellApp,
  StudioShellController,
  defaultStudioCanvasToolRegistry,
  registerBuiltinStudioCanvasTools,
} = await import('./shell/index.js');

const studioRoot = document.querySelector<HTMLCanvasElement>('#studio');
if (studioRoot === null) throw new Error('Missing Orchard Studio canvas');

let host: { mount(): void; render(): void } | null = null;
registerBuiltinStudioCanvasTools(defaultStudioCanvasToolRegistry);
const controller = new StudioShellController(
  async (environment, onChanged) => {
    const { StudioConnection } = await import('./shell/studio-connection.js');
    return new StudioConnection(environment, onChanged);
  },
  undefined,
  () => host?.render(),
  async (environment) => {
    const { prepareStudioOidcConnection } = await import('./shell/auth.js');
    return prepareStudioOidcConnection(environment);
  },
);
const studio = new StudioHost(controller, {
  frame: async () => { const { StudioFrameApp } = await import('./tools/paint/index.js'); return new StudioFrameApp(studioRoot, controller, path => studio.open(path)); },
  shell: place => new StudioShellApp(studioRoot, controller, defaultStudioCanvasToolRegistry, place),
});
host = studio;
studio.mount();

controller.chooseEnvironment('production');
if (callbackError !== null) {
  controller.session.failed(callbackError);
  studio.render();
} else {
  // Every visit authenticates and connects; no editable sandbox is mounted.
  void controller.connectExplicit().catch(() => undefined);
}
