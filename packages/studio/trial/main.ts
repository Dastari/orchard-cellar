import '../src/shell/shell.css';
import { StudioFrameApp } from '../src/tools/paint/index.js';
import { StudioShellApp, StudioShellController, defaultStudioCanvasToolRegistry, registerBuiltinStudioCanvasTools } from '../src/shell/index.js';

/** Development only: the whole Studio signed in to a throwaway local world, without the sign-in page. */
if (!import.meta.env.DEV) throw new Error('studio_trial_is_for_development');
registerBuiltinStudioCanvasTools(defaultStudioCanvasToolRegistry);
let app: StudioShellApp | StudioFrameApp | null = null;
const controller = new StudioShellController(async (environment, onChanged) => {
  const { StudioConnection } = await import('../src/shell/studio-connection.js');
  return new StudioConnection(environment, onChanged);
}, undefined, () => app?.render());
const query = new URLSearchParams(location.search), start = query.get('tool') ?? '/build/map', scale = Number(query.get('scale')), canvas = document.querySelector<HTMLCanvasElement>('#studio')!;
history.replaceState(null, '', start);
// The new frame is what the trial is for; `frame=old` opens Studio as it is.
app = query.get('frame') === 'old' ? new StudioShellApp(canvas, controller) : new StudioFrameApp(canvas, controller, scale === 1 || scale === 2 || scale === 3 ? scale : undefined);
app.mount();
controller.chooseEnvironment('local');
void controller.connectExplicit().catch((error: unknown) => { console.error(error); });
Object.assign(window, { studioTrial: { app, controller } });
