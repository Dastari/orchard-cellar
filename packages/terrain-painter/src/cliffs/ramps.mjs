/** Every colour of the walls, dark to light, written out, so that the painter needs no other file. Turf ramps are the exact steps of families/terrain/colours.mjs and desert.mjs. */
import { ramp } from './core.mjs';
// rock
export const HONEY = ramp('3a2230 5f3a3c 8a5a48 b58360 d3a97c ebcd9e f8e8c4'), UMBER = ramp('2a1c2c 46303a 65474a 856259 a5826e c4a68a e0ccac'), GREY = ramp('23222f 3d3e4e 5d6170 828791 a9aba9 cfcdbf ede8d4'), SLATE = ramp('10141f 1f2836 36424f 53616a 78868a a3aea6 d2d6c4');
export const GRANITE = ramp('1c2436 334057 55657e 7f91a6 abbac6 d3dde0 f6f7f0'), SANDSTONE = ramp('4a1e28 7c3a34 a95c40 cf8450 e8ab6c f7d08f ffecb8'), TERRA = ramp('42182a 6d2a33 97413a bb5e47 d98560 eeb088 fbd8b2'), PALE = ramp('5a3430 8a5c48 b48660 d3ab7c e8c899 f6e0b8 fff3d6');
export const BASALT = ramp('0d0c18 1b1a2b 2e2d42 46465e 65677e 8b8fa0 bcc0c6'), EMBER = ramp('5a1220 a62a1c e0561c ff9a2c ffe078'), CHALK = ramp('26303c 485462 727c82 a09f98 c9c1ae e4dcc4 faf4e0'), CAVE = ramp('120e1e 231c33 3a2f49 564760 766579 9b8a94 c6b8b4'), DAMP = ramp('0c1a2c 15324a 21526a 3a7a8a 6cb0b0 b4e0d4');
// earth, turf and plants
export const LOAM = ramp('24161c 3c2526 573628 74492f 92603c b98452'), MOSS = ramp('0c2830 174536 2a6a3c 478a42 76b052 aed070'), TURF = ramp('1c5a47 2a7646 3c9444 4fae4a 78c74e abe05f'), HEATH = ramp('44491f 637731 7f9a3c 9bb447 bfd05a e2e67e'), DRY = ramp('2b4222 4f6430 828b45 9f9f4f c3bb60 e6da86');
export const DUNES = ramp('80402f d18d50 e8ae6a eeb977 f7cd90 ffe6b4'), ASHES = ramp('1a1626 2c2637 40384a 554c5e 6f6677 90889a'), FOLIAGE = ramp('0c2f3d 0f4a49 16694c 279048 4db546 86d64c c8f070'), PINK = ramp('5a0f5c 93197a cc3096 ef5fb4 ff9dd0 ffd8ea'), YELLOW = ramp('6a3410 a8640e dd9a12 fcca24 ffe95e fff9b4');
// wood, straw and water of the pieces
export const OAKWOOD = ramp('2f1220 54222a 7c372c a95838 d17f49 f0ac68'), DARKWOOD = ramp('1e0d1c 381a28 552a30 763f38 995a44 bd7d58'), STRAW = ramp('5a3012 96601c cc9428 f0c446 ffe67e fff8c4'), BARK = ramp('30162a 55272f 7d3e34 a65c3e cf8450 eab077'), SEA = ramp('0b2f68 0d5598 1078c6 1a96e2 34a8ec 64c6f4 b4eafb f2fdff');
