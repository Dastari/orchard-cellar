# Orchard Keycloak theme

The `orchard` theme has two parts: `login` (the forms) and `email` (the letters).
Keycloak keeps every form, its CSRF protection, verification, recovery, OTP and the
OIDC code + PKCE flow. The theme changes looks and words only.

## Login: the form in the camp

The game shows the form inside its own card at the night camp, in a frame. Opened by
itself (the button in a letter, Cellar Studio, a browser that refuses the frame) the
same page draws the card and the camp on its own. How it works and why:
[Architecture/Auth](https://wiki.orchard.dastari.net/Architecture/Auth).

- `theme.properties` builds on Keycloak's plain `base` theme and gives its parts the
  kit's class names. No page template is copied, so an update of Keycloak needs none.
- `resources/css/kit-1.css` and `resources/img/camp.png` are **generated** by
  `npm run sign-in:style` from the game's own UI kit: its painters draw every button,
  field and strip, and its letters become a web font. Never edit them. The same files go
  to `packages/client/public/sign-in/`; the page takes that newer copy from the game and
  its own when the game cannot be reached. A test fails when the kit has changed and the
  command was not run.
- `resources/js/camp-1.js` tells the game around it which page is shown and how high it
  is, and never what is typed. Without it every page still works. It is the only script
  of ours that can see a password: keep it small, self-contained and free of anything
  loaded from elsewhere. Messages go to the game's exact address only.
- `messages/messages_en.properties` holds the words.

**A changed file needs a new number.** Browsers and Keycloak keep files of this folder
for a long time under the same name. When `camp-1.js` changes after it has been live,
rename it to `camp-2.js` (and in `theme.properties`); when the stylesheet stops fitting
the pages of an older theme, raise `SIGN_IN_STYLE` in `sign-in-style.ts`.

## Installing it

`bin/camp-sign-in-apply.sh` installs the theme together with the settings it needs, and
`bin/camp-sign-in-undo.sh` puts back what was there. Both have `--dry-run`. The steps and
their order with a game release are on
[Operations/Auth Ops](https://wiki.orchard.dastari.net/Operations/Auth%20Ops).
The apply script may be run again for a later change of the theme alone; Keycloak then
starts once more (about a minute without sign-in). To take back only that later change,
check out the revision before it and run its apply script. The undo script goes further
back: to the theme and the settings from before the form was shown in the camp at all.

## Letters

The email theme uses one email-safe HTML shell in `email/html/template.ftl`, so all
Keycloak-generated HTML mail inherits the same palette and framed parchment
layout. Keep that shell table-based and free of JavaScript, tracking pixels and web
fonts: many email clients block those features. One picture stands at the head, the
name of the game over its night sky. The letter fetches it from the game
(`pictures` in `email/theme.properties`, file `mail-head.png` in
`packages/client/public/sign-in/`); where pictures are blocked, its `alt` text says the
name instead. Write no other fact in a picture. Plain-text mail and the common account-flow wording live in
`email/messages/messages_en.properties`.
