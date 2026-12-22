import { AudioBus } from '@orchard/engine/audio/audio-bus';

/** The title song, from the first screen to the gate of the world. Browsers let it begin with the first press. */
class TitleMusic {
  private bus: AudioBus | null = null;
  private leaving = false;
  wake(): void {
    if (this.leaving) return;
    if (this.bus === null) { this.bus = new AudioBus(false); this.bus.setMusicContext({ scene: 'title' }); }
    void this.bus.unlock().catch(() => undefined);
  }
  /** Fades out, then goes on. */
  leave(then: () => void): void {
    this.leaving = true;
    const { bus } = this;
    this.bus = null;
    if (bus === null) { this.leaving = false; then(); return; }
    void bus.fadeOutForNavigation().catch(() => undefined).finally(() => { bus.stop(); this.leaving = false; then(); });
  }
}
export const titleMusic = new TitleMusic();
