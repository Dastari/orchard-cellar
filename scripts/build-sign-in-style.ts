import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { SIGN_IN_STYLE, signInStyle } from '../packages/ui/src/kit/lab/sign-in-style.js';

/** Writes the look of the sign-in form: once for the game, which serves it, and once into the account server's theme, which
 * uses its own copy when the game cannot be reached. */
const root = new URL('../', import.meta.url), theme = new URL('ops/orchard-auth/themes/orchard/login/resources/', root);
const served = new URL('packages/client/public/sign-in/', root);
await mkdir(served, { recursive: true });
await mkdir(new URL('css/', theme), { recursive: true });
const camp = new URL('packages/ui/src/kit/camp/pictures/signin-wide.png', root), css = signInStyle('camp.png');
await writeFile(new URL(`kit-${SIGN_IN_STYLE}.css`, served), css);
await writeFile(new URL(`css/kit-${SIGN_IN_STYLE}.css`, theme), signInStyle('../img/camp.png'));
await copyFile(camp, new URL('camp.png', served));
await copyFile(camp, new URL('img/camp.png', theme));
process.stdout.write(`${Math.round(css.length / 1024)} KiB\n`);
