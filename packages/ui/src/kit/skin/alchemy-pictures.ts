/** The pictures of `ui_orchard_kit_hero_alchemy`: how many each state has. */
export const UI_ALCHEMY_PICTURES = {
  whole: 2, coarse: 2, fine: 2, cold: 1, warm: 2, simmer: 2, boil: 2, still: 1, run: 2, catch: 2, cloudy: 1, nearly: 1, clear: 1, pour: 5, full: 1,
} as const;
export type UiAlchemyPicture = keyof typeof UI_ALCHEMY_PICTURES;
