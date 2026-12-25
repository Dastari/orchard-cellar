/** The way into Developer Mode, installed by the client. `ready`: the owner has switched it on and this player may use it. */
export const developerDesk = {
  ready: (): boolean => false,
  open: (): void => {},
};
