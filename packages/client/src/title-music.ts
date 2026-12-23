import { worldHandoffPending } from './camp-session.js';
import { AudioBus, type AudioSettings } from '@orchard/engine/audio/audio-bus';

/** The title song, from the first screen to the gate of the world. Browsers let it begin with the first press. */
class TitleMusic {
  private bus: AudioBus | null = null;
  private leaving = false;
  wake(): void {
    if (this.leaving) return;
    void this.ready().unlock().catch(() => undefined);
  }
  /** The saved volumes, for the settings of the camp. */
  volumes(): Pick<AudioSettings, 'master' | 'music' | 'sfx'> { return this.ready().getSettings(); }
  setVolume(bus: 'master' | 'music' | 'sfx', value: number): void { this.ready().setVolume(bus, value); }
  private ready(): AudioBus {
    if (this.bus === null) { this.bus = new AudioBus(false); this.bus.setMusicContext({ scene: 'title' }); }
    return this.bus;
  }
  /** The dynamic import keeps our unlocked context alive until the world claims it. */
  claim(): AudioBus {
    const bus = this.bus;
    this.bus = null;
    this.leaving = false;
    return bus ?? new AudioBus(false);
  }
  leave(then: () => void): void {
    this.leaving = true;
    if (worldHandoffPending()) { then(); return; }
    const { bus } = this;
    this.bus = null;
    if (bus === null) { this.leaving = false; then(); return; }
    void bus.fadeOutForNavigation().catch(() => undefined).finally(() => { bus.stop(); this.leaving = false; then(); });
  }
}
export const titleMusic = new TitleMusic();
