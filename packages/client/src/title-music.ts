import { worldHandoffPending } from './camp-session.js';
import { AudioBus, type AudioSettings } from '@orchard/engine/audio/audio-bus';

export type TitleMusicScreen = 'title' | 'camp';

function createMusicBus(): AudioBus {
  if (typeof location === 'undefined' || new URLSearchParams(location.search).get('soundplan') !== '1') {
    return new AudioBus(false);
  }
  return new AudioBus({
    ambienceEnabled: false,
    startPerformance: async options => {
      const { SoundplanPlayback } = await import('./soundplan-playback.js');
      options.signal.throwIfAborted();
      return SoundplanPlayback.start(options);
    },
  });
}

/** The title and camp music, from the first screen to the gate of the world. Browsers let it begin with the first press. */
class TitleMusic {
  private bus: AudioBus | null = null;
  private screen: TitleMusicScreen = 'title';
  private leaving = false;
  /** Tell the shared bus which pre-world screen is active before any async screen work runs, so a quick sign-in never starts a half-second of title music. */
  setScreen(screen: TitleMusicScreen): void {
    if (this.leaving) return;
    this.screen = screen;
    if (this.bus !== null) this.bus.setMusicContext(this.contextFor(screen));
  }
  wake(screen?: TitleMusicScreen): void {
    if (this.leaving) return;
    if (screen !== undefined) this.screen = screen;
    const created = this.bus === null;
    const bus = this.ready();
    if (!created && screen !== undefined) bus.setMusicContext(this.contextFor(screen));
    void bus.unlock().catch(() => undefined);
  }
  /** The saved volumes, for the settings of the camp. */
  volumes(): Pick<AudioSettings, 'master' | 'music' | 'sfx'> { return this.ready().getSettings(); }
  setVolume(bus: 'master' | 'music' | 'sfx', value: number): void { this.ready().setVolume(bus, value); }
  private contextFor(screen: TitleMusicScreen) {
    return { scene: 'title' as const, tags: screen === 'camp' ? ['camp'] : [] };
  }
  private ready(): AudioBus {
    if (this.bus === null) {
      this.bus = createMusicBus();
      this.bus.setMusicContext(this.contextFor(this.screen));
    }
    return this.bus;
  }
  /** The dynamic import keeps our unlocked context alive until the world claims it. */
  claim(): AudioBus {
    const bus = this.bus;
    this.bus = null;
    this.screen = 'title';
    this.leaving = false;
    return bus ?? createMusicBus();
  }
  leave(then: () => void): void {
    this.leaving = true;
    if (worldHandoffPending()) { then(); return; }
    const { bus } = this;
    this.bus = null;
    this.screen = 'title';
    if (bus === null) { this.leaving = false; then(); return; }
    void bus.fadeOutForNavigation().catch(() => undefined).finally(() => { bus.stop(); this.leaving = false; then(); });
  }
}
export const titleMusic = new TitleMusic();
