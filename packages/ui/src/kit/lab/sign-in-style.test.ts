import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SIGN_IN_STYLE, signInStyle } from './sign-in-style.js';

const root = new URL('../../../../../', import.meta.url), read = (path: string): Buffer => readFileSync(new URL(path, root));
const theme = 'ops/orchard-auth/themes/orchard/login/resources/', served = 'packages/client/public/sign-in/';
const same = (file: string, css: string): boolean => read(file).equals(Buffer.from(css));

// a plain true or false: nobody wants to read the difference of two pictures
describe('the look of the sign-in form (npm run sign-in:style)', () => {
  it('is what the kit draws today, for the game and for the account server', () => {
    expect(same(`${served}kit-${SIGN_IN_STYLE}.css`, signInStyle('camp.png')), 'run "npm run sign-in:style"').toBe(true);
    expect(same(`${theme}css/kit-${SIGN_IN_STYLE}.css`, signInStyle('../img/camp.png')), 'run "npm run sign-in:style"').toBe(true);
    const camp = read('packages/ui/src/kit/camp/pictures/signin-wide.png');
    expect(read(`${served}camp.png`).equals(camp), 'run "npm run sign-in:style"').toBe(true); expect(read(`${theme}img/camp.png`).equals(camp), 'run "npm run sign-in:style"').toBe(true);
  });
  it('is the same every time, and brings nothing from elsewhere', () => {
    const css = signInStyle('camp.png'); expect(signInStyle('camp.png') === css).toBe(true);
    expect([...css.matchAll(/url\(["']?(?!data:)([^"')]+)/gu)].map(found => found[1])).toEqual(expect.arrayContaining(['camp.png']));
    expect([...css.matchAll(/url\(["']?(?!data:|camp\.png)/gu)]).toHaveLength(0);
  });
});
