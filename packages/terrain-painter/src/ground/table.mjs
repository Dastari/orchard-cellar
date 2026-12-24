/**
 * THE one table of lands: what a brush named "Snow" lays down. The first of a list is what it takes by itself, the others are for choosing. Kept by PinkKite; tell PinkKite, or add your land at the end in the same form.
 *   grounds  [name, English, share, where]. share: rough part of open land it takes by itself. No share: laid by hand or by a rule, `where` says where it belongs
 *   bank     ground beside water that comes by itself: { water: ground }; `any` for all other waters
 *   paths    [name, English, use]: path, road, square, track, special, boards (planks on posts, the only path that also lies on water)
 *   waters   [name, English]; rocks, woods: names of families/cliffs (STYLES, kindSet)
 *   trees    single trees at the loose edge, families/bible/grow.mjs: [name, share]
 *   plants   things that stand and block: [name, English, how many on 100 open tiles, where]. wild:<land>:<n> = WILD[land]()[n] in families/bible/wild.mjs
 *   small    things that never block, same form
 *   first    grounds that run ahead where the land thins out into another, thinnest first. Where nothing is said the main one does
 *   looks    whose paths a land without its own takes
 *   sets     houses, camp, furniture and old buildings; page: the wiki page
 *   belt     width of its belt where a map does not say (else USUAL in meet.mjs)
 *   draft    the owner has not said yes to this land yet: not for a map that players see
 * Every ground carries feet. Every water is closed, except where boards lie on it. The order of the lands is the order of the brushes.
 */
const wild = (land, L) => L.map(([n, name, often, where]) => [`wild:${land}:${n}`, name, often, ...(where ? [where] : [])]);
export const TABLE = {
  green: { name: 'Green land',
    grounds: [['grass', 'Meadow', .62], ['shade', 'Dense grass', .16], ['sunny', 'Loose grass', .14], ['lush', 'Lush grass', .08], ['heath', 'Heath', 0, 'high ground'], ['dry', 'Dry grass', 0, 'towards the desert'], ['forest', 'Forest floor', 0, 'under trees'], ['lawn', 'Lawn', 0, 'round well kept houses'], ['dirt', 'Bare earth', 0, 'yards'], ['beach', 'Beach', 0, 'beside the sea']],
    bank: { sea: 'beach', fresh: 'lush' }, paths: [['green.dirt', 'Dirt path', 'path'], ['green.road', 'Cart road', 'road'], ['green.cobble', 'Cobbles', 'square'], ['green.track', 'Worn track', 'track'], ['green.brick', 'Brick', 'special'], ['green.paved', 'Slabs', 'special'], ['green.boards', 'Boardwalk', 'boards']],
    waters: [['fresh', 'River or lake'], ['sea', 'Sea']], rocks: ['layers', 'forest', 'mountain', 'crag', 'sea'], woods: ['mixed', 'pine', 'pine_old', 'oak', 'ash', 'birch', 'cedar', 'redwood'], trees: [['oak', .5], ['birch', .3], ['spruce', .2]], plants: [], small: [], first: ['sunny'], page: 'World/World Map' },
  snow: { name: 'Snow',
    grounds: [['snow', 'Snow', .8], ['thinsnow', 'Thin snow', .2], ['frozen', 'Frozen earth', 0, 'yards and trodden places'], ['ice', 'Ice', 0, 'on lakes'], ['thinice', 'Thin ice', 0, 'round dark ice'], ['darkice', 'Dark cracked ice', 0, 'round open water']],
    bank: { hole: 'darkice' }, paths: [['snow.trodden', 'Trodden snow', 'path'], ['snow.road', 'Sledge road', 'road'], ['snow.cobble', 'Cobbles', 'square'], ['snow.track', 'Footprints', 'track'], ['snow.dirt', 'Frozen path', 'special'], ['snow.brick', 'Brick', 'special'], ['snow.paved', 'Slabs', 'special'], ['snow.boards', 'Boardwalk', 'boards']],
    waters: [['cold', 'Cold water'], ['hole', 'Open water in ice']], rocks: ['snow'], woods: ['snowpine'], trees: [['snowpine', .75], ['frostbirch', .25]],
    plants: wild('snow', [[0, 'Snowy boulder', .5], [1, 'Small snowy boulder', .7], [2, 'Berry bush', .5], [3, 'Ice crystals', .3], [4, 'Snowed-in log', .3], [5, 'Frost grass', 1]]), small: [], first: ['thinsnow'], sets: { houses: 'snow-longhouse', furniture: 'snow-longhouse', old: 'snow-ice' }, page: 'World/Biomes/Snow' },
  swamp: { name: 'Swamp',
    grounds: [['peat', 'Peat', .6], ['bogmoss', 'Bog moss', .28], ['reedland', 'Reed land', .12], ['mud', 'Mud', 0, 'beside water']],
    bank: { any: 'mud' }, paths: [['swamp.dirt', 'Mud path', 'path'], ['swamp.road', 'Cart road', 'road'], ['swamp.cobble', 'Cobbles', 'square'], ['swamp.track', 'Worn track', 'track'], ['swamp.brick', 'Brick', 'special'], ['swamp.paved', 'Broken slabs', 'special'], ['swamp.boards', 'Boardwalk', 'boards']],
    waters: [['bog', 'Bog water']], rocks: ['swamp'], woods: ['cypress', 'dead'], trees: [['cypress', .6], ['willow', .4]],
    plants: wild('swamp', [[0, 'Mossy boulder', .5], [1, 'Reeds', 1.6, 'beside water'], [2, 'Thin reeds', 1.4, 'beside water'], [3, 'Mossy log', .5], [4, 'Iris', 1], [5, 'Dead tree', .3]]), small: [], first: ['reedland', 'bogmoss'], sets: { houses: 'swamp-stilt', furniture: 'swamp-stilt', old: 'swamp-drowned' }, page: 'World/Biomes/Swamp' },
  jungle: { name: 'Jungle',
    grounds: [['leaffloor', 'Leaf floor', .69], ['jmoss', 'Jungle moss', .25], ['redearth', 'Red earth', .06]],
    bank: { any: 'jmoss' }, paths: [['jungle.track', 'Worn track', 'path'], ['jungle.road', 'Red road', 'road'], ['jungle.dirt', 'Red earth path', 'square'], ['jungle.cobble', 'Temple setts', 'special'], ['jungle.brick', 'Brick', 'special'], ['jungle.paved', 'Temple slabs', 'special'], ['jungle.boards', 'Boardwalk', 'boards']],
    waters: [['lagoon', 'Lagoon']], rocks: ['jungle'], woods: ['jungle'], trees: [['kapok', .3], ['treefern', .3], ['bamboo', .24], ['banana', .16]],
    plants: wild('jungle', [[0, 'Mossy boulder', .6], [1, 'Big leaves with orchid', 2.4], [2, 'Big leaves', 2], [3, 'Orchids', 1.4], [4, 'Mossy log', .5], [5, 'Flowering shrub', 1.6]]),
    small: [['leaf_big', 'Fallen leaf', 5, 'leaf floor'], ['root', 'Root', 3, 'under kapoks'], ['petal', 'Petals', 1.5, 'under orchids'], ['fern_small', 'Small fern', 4, 'moss'], ['ant_road', 'Ant road', .5, 'leaf floor'], ['puddle', 'Puddle', .8, 'red earth'], ['shell', 'Shell', .4, 'beside water']], first: ['redearth'], sets: { camp: 'sway', old: 'planter' }, page: 'World/Biomes/Jungle' },
  mushroom: { name: 'Purple mushrooms',
    grounds: [['shroom', 'Purple turf', .66], ['threads', 'Threads', .22], ['spore', 'Spore ground', .12]],
    bank: { any: 'threads' }, paths: [['mushroom.dirt', 'Spore path', 'path'], ['mushroom.road', 'Cart road', 'road'], ['mushroom.cobble', 'Cobbles', 'square'], ['mushroom.track', 'Worn track', 'track'], ['mushroom.brick', 'Brick', 'special'], ['mushroom.paved', 'Pale slabs', 'special'], ['mushroom.boards', 'Boardwalk', 'boards']],
    waters: [['glow', 'Glowing water']], rocks: ['mushroom'], woods: ['mushroom'], trees: [['capflat', .6], ['capbell', .4]],
    plants: wild('mushroom', [[0, 'Puffballs', .6], [1, 'Small caps', 1.6], [2, 'Glowing caps', .8], [3, 'Swollen boulder', .4], [4, 'Log with spores', .3], [5, 'Glowing flowers', 1]]), small: [], first: ['threads', 'spore'], sets: { old: 'pale-house' }, page: 'World/Biomes/Purple Mushrooms' },
  desert: { name: 'Desert',
    grounds: [['desert', 'Sand', .68], ['dunes', 'Dunes', .22], ['gravel', 'Gravel', .1], ['clay', 'Cracked clay', 0, 'dry river beds'], ['dry', 'Dry grass', 0, 'beside water and in hollows'], ['beach', 'Beach', 0, 'beside the sea']],
    bank: { sea: 'beach', oasis: 'dry', fresh: 'dry' }, paths: [['desert.track', 'Camel track', 'path'], ['desert.road', 'Sand road', 'road'], ['desert.dirt', 'Trodden clay', 'square'], ['desert.cobble', 'Sandstone setts', 'special'], ['desert.brick', 'Clay brick', 'special'], ['desert.paved', 'Sandstone slabs', 'special'], ['desert.boards', 'Boardwalk', 'boards']],
    waters: [['oasis', 'Oasis']], rocks: ['desert'], woods: [], trees: [['palm', .55], ['acacia', .25], ['cactus', .2]],
    plants: wild('desert', [[0, 'Balancing rock', .3], [1, 'Banded rock', .7], [2, 'Agave', .8], [3, 'Dead tree', .3], [4, 'Sage bush', 1], [5, 'Young palm', .8, 'beside water']]),
    small: [['pebbles', 'Pebbles', 3, 'sand'], ['grass_tuft', 'Grass tuft', 1.5, 'sand'], ['ripple', 'Sand ripple', 5, 'dunes'], ['camel_track', 'Camel track', .6, 'along paths'], ['snake_track', 'Snake track', .4, 'dunes'], ['bone', 'Bone', .3, 'far from people'], ['shard', 'Potsherd', .4, 'clay'], ['date_leaf', 'Date leaf', .8, 'under palms']], first: ['gravel', 'dunes'], sets: { houses: 'desert-town', furniture: 'desert-town', old: 'desert-tomb' }, page: 'World/Biomes/Desert' },
  volcanic: { name: 'Volcanic land',
    grounds: [['ash', 'Ash', .68], ['cinder', 'Cinder', .32], ['lavarock', 'Cooled lava', 0, 'beside lava'], ['sulphur', 'Sulphur crust', 0, 'round hot pools'], ['blacksand', 'Black beach', 0, 'beside the sea']],
    bank: { lava: 'lavarock', hot: 'sulphur', sea: 'blacksand' }, paths: [['volcanic.dirt', 'Ash path', 'path'], ['volcanic.road', 'Ash road', 'road'], ['volcanic.paved', 'Basalt slabs', 'square'], ['volcanic.track', 'Worn track', 'track'], ['volcanic.cobble', 'Basalt cobbles', 'special'], ['volcanic.brick', 'Basalt brick', 'special'], ['volcanic.ashway', 'Trodden ash', 'track'], ['volcanic.oldroad', 'Broken old road', 'road'], ['volcanic.court', 'Old basalt slabs', 'square'], ['volcanic.boards', 'Boardwalk', 'boards']],
    waters: [['hot', 'Hot pool'], ['lava', 'Lava']], rocks: ['basalt'], woods: ['charred', 'dead'], trees: [['ashwood', .6], ['charred', .4]],
    plants: wild('volcanic', [[0, 'Basalt columns', 1.2], [1, 'Glowing boulder', 1], [2, 'Black glass', .4], [3, 'Sulphur crystals', .5, 'round hot pools'], [4, 'Cinder bush', 1.4], [5, 'Charred log', .4]]),
    small: [['ash_ripple', 'Ash ripple', 3, 'ash'], ['cinder_bits', 'Cinder bits', 4, 'cinder'], ['ember_crack', 'Glowing crack', 1, 'cooled lava'], ['bone', 'Bone', .3, 'far from people'], ['moth_wing', 'Moth wing', .3, 'under ashwood'], ['rake_lines', 'Raked ash', 2, 'beside houses']], first: ['ash'], sets: { houses: 'cinder-town', furniture: 'cinder-town', old: 'cinder-hall' }, page: 'World/Biomes/Volcanic' },
  cave: { name: 'Cave', looks: 'green', grounds: [['cave', 'Cave floor', 1]], bank: {}, paths: [['green.track', 'Worn track', 'path'], ['green.dirt', 'Dirt path', 'road'], ['green.cobble', 'Cobbles', 'square'], ['green.boards', 'Boardwalk', 'boards']], waters: [['fresh', 'Cave water']], rocks: ['cave'], woods: [], trees: [], plants: [], small: [], first: [], page: 'Roadmap/Ground and Sunken Areas' },
  ethereal: { name: 'Ethereal land', draft: true,
    grounds: [['paleturf', 'Pale turf', .74], ['silvermoss', 'Silver moss', .14], ['strands', 'Violet strands', .12], ['deepturf', 'Dark turf', 0, 'under trees'], ['moonsand', 'Pale shore', 0, 'beside water']],
    bank: { any: 'moonsand' }, paths: [['ethereal.paved', 'Pale slabs', 'path'], ['ethereal.track', 'Worn track', 'track'], ['ethereal.dirt', 'Moss path', 'road'], ['ethereal.cobble', 'Pale cobbles', 'special'], ['ethereal.brick', 'Pale setts', 'special'], ['ethereal.boards', 'Boardwalk', 'boards']],
    waters: [['clear', 'Clear water']], rocks: ['hither'], woods: ['ethereal'], trees: [],
    plants: [['pair_bells', 'Pair bells', 1.6], ['lamp_reed', 'Lamp reed', 1.4, 'beside water'], ['silver_fern', 'Silver fern', 1.2, 'under trees'], ['tall_strands', 'Tall strands', 1, 'violet strands'], ['stepping_lily', 'Stepping lily', .6, 'on water']], small: [['pale_pebbles', 'Pale pebbles', 1, 'pale shore']], first: ['silvermoss'], sets: { houses: 'twain', furniture: 'twain', old: 'twain' }, page: 'World/Biomes/Ethereal Land' },
  crystal: { name: 'Crystal place', draft: true, looks: 'ethereal', belt: 8, grounds: [['glass', 'Dark glass', 1], ['glassheart', 'Violet heart', 0, 'round the still pool']], bank: { any: 'glassheart' }, paths: [['ethereal.track', 'Worn track', 'path'], ['ethereal.boards', 'Boardwalk', 'boards']], waters: [['still', 'Still pool']], rocks: ['clamour'], woods: [], trees: [], plants: [], small: [['needles', 'Crystal needles', 1]], first: [], sets: { old: 'clamour' }, page: 'World/Biomes/Crystal Land' },
  desolate: { name: 'Desolate land', draft: true,
    grounds: [['sedge', 'Dead sedge', .6], ['mire', 'Black mire', .28], ['hump', 'Dry hump', .12], ['deadfloor', 'Dead wood floor', 0, 'under trees']],
    bank: { any: 'mire' }, paths: [['desolate.paved', 'Sunk slabs', 'path'], ['desolate.track', 'Worn track', 'track'], ['desolate.dirt', 'Dry path', 'road'], ['desolate.cobble', 'Dark cobbles', 'special'], ['desolate.brick', 'Dark setts', 'special'], ['desolate.boards', 'Boardwalk', 'boards']],
    waters: [['boghole', 'Black water']], rocks: ['yonder'], woods: ['dead'], trees: [],
    plants: [['graveroot', 'Graveroot', .5], ['tall_sedge', 'Tall sedge', 1.6], ['grey_bulrush', 'Grey bulrush', 1.2, 'beside water'], ['black_toadstools', 'Black toadstools', .6], ['white_flower', 'White flower', 0, 'one, where somebody is remembered']], small: [['dark_pebbles', 'Dark pebbles', 1, 'mire']], first: ['sedge'], sets: { houses: 'waste', old: 'twain' }, page: 'World/Biomes/Desolate Land' },
};
export const LAND_NAMES = Object.keys(TABLE);
/** A water that makes its own bank, whatever land it runs through. */
export const OWN_BANK = { lava: 'lavarock' };
