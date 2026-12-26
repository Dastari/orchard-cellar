// The door and its return belong to the same land. The numbers here are stable
// even when a place gets another name. Two sisters share a room, never a bed.
const north = 'space:northern_lands';
const lodgings = [
  [65460, 'inn', 651, 973, 'inn_bed', 'innkeeper'],
  [65461, 'harbour', 661, 973, 'shore_bed', 'harbour_master'],
  [65462, 'stable', 670, 973, 'home_hay_bed', 'stable_keeper'],
  [65463, 'mill', 751, 869, 'home_gull_bed', 'mill_elder', 'mill_younger'],
  [65464, 'ferry', 437, 875, 'shore_bed', 'ferryman'],
  [65465, 'drover', 631, 892, 'camp_bed', 'head_drover'],
  [65466, 'kitchen', 641, 884, 'camp_bed', 'camp_cook'],
  [65467, 'herd', 648, 884, 'camp_bed', 'young_drover'],
  [65468, 'captain', 877, 983, 'camp_bed', 'wreck_captain'],
  [65469, 'crew', 899, 988, 'camp_bed', 'bosun'],
  [65470, 'shepherd', 818, 897, 'camp_bed', 'shepherd'],
  [65471, 'digger', 457, 940, 'camp_bed', 'digger'],
] as const;

export function bedFor(job: string) {
  const lodging = lodgings.find(([, , , , , first, second]) => job === first || job === second);
  if (!lodging) throw Error('No bed for ' + job);
  const [spaceId, , tileX, tileY, , first] = lodging;
  return { spaceId, door: { tileX, tileY }, stop: { tileX: job === first ? 4 : 12, tileY: 7 } };
}

const thing = (kind: string, x: number, y: number, up?: number) => ({
  object: 'object:furniture_' + kind,
  at: [x, y],
  ...(up ? { up } : {}),
});

const shoreRooms = lodgings.map(([spaceId, key, x, y, bed, first, second]) => {
  const id = 'space:shore_' + key,
    tent = bed === 'camp_bed';
  const entry = 4294962000 + (spaceId - 65460) * 2;
  const floor = tent ? 'trodden_earth' : key === 'inn' ? 'inn_boards' : 'hut_planks';
  const name = second ? 'The mill bedroom' : '{first:npc:shore_' + first + "}'s " + (tent ? 'tent' : 'room');
  const room = {
    id,
    kind: 'space',
    schemaVersion: 1,
    spaceId,
    name,
    sizeTiles: 16,
    generator: 'room_plan',
    environment: 'indoor',
    ambient: { r: 176, g: 162, b: 150 },
    weather: false,
    audioBed: 'homestead',
    roomPlan: {
      night: [62, 58, 84],
      arrival: [8, 11],
      exit: [8, 12],
      rooms: [
        {
          id: 'beds',
          shapes: [[48, 80, 224, 192]],
          height: tent ? 60 : 46,
          ...(tent ? { eaves: 34 } : {}),
          wall: tent ? 'tent_canvas' : key === 'inn' ? 'inn_wainscot' : 'hut_boards',
          floor,
          inlays: [{ look: tent ? 'camp_rug' : 'rope_mat', shape: [100, 124, 172, 164] }],
        },
      ],
      doors: [{ bounds: [124, 192, 148, 208], floor }],
      things: [
        thing(bed, 72, 112),
        ...(tent
          ? [
              thing('camp_pole', 136, 92),
              thing('camp_tool_line', 176, 81, 22),
              thing('camp_goods', 199, 178),
              thing('camp_barrel', 62, 186),
              thing('camp_cupboard', 203, 94),
            ]
          : [
              thing('shore_window', 136, 81, 20),
              thing('farm_nightstand', 99, 94),
              thing('shore_cupboard', 66, 182),
              thing('shore_stool', 184, 165),
              second ? thing(bed, 200, 112) : thing('shore_stove', 196, 96),
            ]),
        thing('rustic_standing_lamp', 163, 100),
      ],
      lamps: [
        { at: [136, 186], radius: 80, light: 'day', strength: 850, when: 'day' },
        { at: [136, 70], radius: 125, light: 'day', strength: 1000, when: 'day' },
        { at: [163, 80], radius: 122, light: 'warm', strength: 1150, when: 'night' },
      ],
    },
    portals: [
      {
        runtimeId: String(entry),
        portalKind: 'shore_' + key + '_enter',
        fromSpace: north,
        fromTileX: x,
        fromTileY: y,
        toSpace: id,
        toTileX: 8,
        toTileY: 11,
      },
      {
        runtimeId: String(entry + 1),
        portalKind: 'shore_' + key + '_exit',
        fromSpace: id,
        fromTileX: 8,
        fromTileY: 12,
        toSpace: north,
        toTileX: x,
        toTileY: y + 1,
      },
    ],
  };
  return { room, residents: [first, ...(second ? [second] : [])].map((job) => 'npc:shore_' + job) };
});

export const rooms = shoreRooms.map(({ room }) => room);
export const bedrooms = shoreRooms.map(({ room: { id, portals }, residents }) => ({
  id: id.replace('space:', 'private_area:') + '_beds',
  kind: 'private_area',
  schemaVersion: 1,
  name: 'the sleeping quarters',
  places: [{ space: id }],
  open: [],
  belongs: residents,
  minds: 'own',
  answer: 'throw_out',
  out: { space: north, tileX: portals[1]!.toTileX, tileY: portals[1]!.toTileY },
  allow: [],
  block: [],
}));
