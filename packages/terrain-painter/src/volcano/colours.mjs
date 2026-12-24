/** Colours of the volcanic land, dark to light. Rock, ash and fire are the shared ones; GLASS is obsidian, SKIN is lava that has just gone dark. */
import { ramp } from '../cliffs/core.mjs';
export { BASALT, ASHES, EMBER } from '../cliffs/ramps.mjs';
export const GLASS = ramp('07070f 10111f 1a1d33 272d4c 3d4870 7f92c0 e4eeff'), SKIN = ramp('110c16 211a29 33293b 483b4d 625263 81707f');
/** Colours that shine by themselves. The night never dims them. */
export const SHINES = ['a62a1c', 'e0561c', 'ff9a2c', 'ffe078', 'c3401c', 'f0781f', 'ffbd52'];
