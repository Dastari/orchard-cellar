// Native furniture anchors (bed x/y, personal storage x/y). Duty posts remain NPC homes.
export const harbourHomes = [
  ['cook', 'inn', [21, 6, 24, 5]],
  ['innkeeper', 'inn', [6, 6, 8, 5]],
  ['resident_gardener', 'garden-cottage', [20, 19, 23, 18]],
  ['resident_orchard', 'orchard-cottage', [7, 19, 10, 18]],
  ['furnisher', 'furnisher', [21, 19, 24, 18]],
  ['harbour_guide', 'inn', [4, 14, 6, 13]],
  ['resident_reader', 'inn', [27, 14, 24, 13]],
  ['archivist', 'guild', [4, 14, 6, 13]],
  ['carpenter', 'carpenter', [27, 14, 24, 13]],
  ['smith', 'smith', [4, 14, 6, 13]],
  ['storekeeper', 'general-store', [27, 14, 24, 13]],
  ['resident_farmer', 'barn', [12, 4, 14, 3]],
] as const;

export const kitchenHours = [14, 18] as const;
