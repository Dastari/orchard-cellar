import type { CampStage } from '@orchard/ui/camp';
import { titleMusic } from './title-music.js';

/** The button for settings on the screens before the world. In the world its own menu has them. */
export const offerCampSettings = (stage: Pick<CampStage, 'offerSettings'>): void => stage.offerSettings({
  volumes: () => titleMusic.volumes(), setVolume: (bus, value) => titleMusic.setVolume(bus, value),
});
