import '../src/shell/shell.css';
import { StudioShellApp, StudioShellController, defaultStudioCanvasToolRegistry, registerBuiltinStudioCanvasTools } from '../src/shell/index.js';

/** Development only: the whole Studio signed in to a throwaway local world, without the sign-in page. */
if (!import.meta.env.DEV) throw new Error('studio_trial_is_for_development');
registerBuiltinStudioCanvasTools(defaultStudioCanvasToolRegistry);
let app: StudioShellApp | null = null;
const controller = new StudioShellController(async (environment, onChanged) => {
  const { StudioConnection } = await import('../src/shell/studio-connection.js');
  return new StudioConnection(environment, onChanged);
}, undefined, () => app?.render());
const start = new URLSearchParams(location.search).get('tool') ?? '/build/map';
history.replaceState(null, '', start);
app = new StudioShellApp(document.querySelector<HTMLCanvasElement>('#studio')!, controller);
app.mount();
controller.chooseEnvironment('local');
void controller.connectExplicit().catch((error: unknown) => { console.error(error); });
Object.assign(window, { studioTrial: { app, controller } });
