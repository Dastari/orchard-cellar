/** What the game is called. Everything a player reads takes the name from here; files that cannot (the page, the install
 * card, the mails of the sign-in service) are compared with it by `packages/tools/src/game-name.test.ts`.
 * Technical names (`orchard-…` in storage keys, item ids, packages, services) stay: players would lose something. */
export const GAME_NAME = 'Vespertine';
