import '../src/shell/shell.css';
import { StudioFrameApp } from '../src/tools/paint/index.js';
import { StudioHost, StudioShellApp, StudioShellController, defaultStudioCanvasToolRegistry, registerBuiltinStudioCanvasTools } from '../src/shell/index.js';

/** Development only: the whole Studio signed in to a throwaway local world, without the sign-in page. */
if (!import.meta.env.DEV) throw new Error('studio_trial_is_for_development');
registerBuiltinStudioCanvasTools(defaultStudioCanvasToolRegistry);
let host: StudioHost | null = null, frame: StudioFrameApp | null = null;
const controller = new StudioShellController(async (environment, onChanged) => {
  const { StudioConnection } = await import('../src/shell/studio-connection.js');
  return new StudioConnection(environment, onChanged);
}, undefined, () => host?.render());
const query = new URLSearchParams(location.search), start = query.get('tool') ?? '/build/map', scale = Number(query.get('scale')), canvas = document.querySelector<HTMLCanvasElement>('#studio')!;
history.replaceState(null, '', start);
const studio = host = new StudioHost(controller, {
  frame: async () => frame = new StudioFrameApp(canvas, controller, path => studio.open(path), scale === 1 || scale === 2 || scale === 3 ? scale : undefined),
  shell: place => new StudioShellApp(canvas, controller, defaultStudioCanvasToolRegistry, place),
});
studio.mount();
controller.chooseEnvironment('local');
void controller.connectExplicit().catch((error: unknown) => { console.error(error); });
Object.assign(window, { studioTrial: { get app() { return frame; }, controller, studio } });
