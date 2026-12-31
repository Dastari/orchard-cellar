import { ui, uiFixed, type UiElement } from '@orchard/ui/studio';
import type { StudioSessionSnapshot } from './session.js';

/** What the page says while there is no world behind it: on the way, waiting for the map, or why it failed. */
export function studioConnectionStatus(
  session: Pick<StudioSessionSnapshot, 'phase' | 'error'>,
  reconnect: () => void,
  mapReadiness: string | null = null,
): UiElement {
  const loadingMap = session.phase === 'connected' && mapReadiness !== null;
  const title = session.phase === 'error' ? 'Unable to open Vespertine Studio'
    : loadingMap ? 'Loading published map' : 'Connecting to Vespertine Studio';
  const detail = session.error ?? (loadingMap ? mapReadiness!
    : session.phase === 'connecting' ? 'Connecting to the live world…' : 'Sign in to load Vespertine Studio');
  return ui.stack({ width: 'grow', height: 'grow' }, [ui.studio.ground(), ui.flex({ width: 'grow', height: 'grow', align: 'center', justify: 'center', padding: 12 }, [
    ui.studio.pane({ id: 'studio-connection-status', title: 'Vespertine Studio', width: 'grow', layout: { maxWidth: uiFixed(320), gap: 8 }, children: [
      ui.text(title, { id: 'studio-connection-title', role: 'header', wrap: true, layout: { width: 'grow' } }),
      ui.text(detail, { id: 'studio-connection-detail', wrap: true, layout: { width: 'grow' } }),
      ...(session.phase === 'connecting' ? [] : [ui.button({ id: 'studio-retry',
        label: loadingMap ? 'Reconnect' : 'Retry sign in', onPress: reconnect })]),
    ] }),
  ])]);
}
