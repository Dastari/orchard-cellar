/** Exact face samples; provenance resolves through manifest.ts. */
export const UI_TONE_FACES = {
  neutral: {
    frame: { face: '#f8e3ba', sample: [10, 10] },
    button_idle: { face: '#e0a35c', sample: [15, 8] }, button_pressed: { face: '#e0a35c', sample: [15, 8] }, button_disabled: { face: '#464c47', sample: [15, 8] },
  },
  primary: {
    frame: { face: '#edd1a7', sample: [10, 10] },
    button_idle: { face: '#e0a35c', sample: [15, 8] }, button_pressed: { face: '#e0a35c', sample: [15, 8] }, button_disabled: { face: '#464c47', sample: [15, 8] },
  },
  success: {
    frame: { face: '#f8e3ba', sample: [10, 10] },
    button_idle: { face: '#1f7a45', sample: [15, 8] }, button_pressed: { face: '#1f7a45', sample: [15, 8] }, button_disabled: { face: '#464c47', sample: [15, 8] },
  },
  danger: {
    frame: { face: '#f8e3ba', sample: [10, 10] },
    button_idle: { face: '#c0323c', sample: [15, 8] }, button_pressed: { face: '#c0323c', sample: [15, 8] }, button_disabled: { face: '#464c47', sample: [15, 8] },
  },
  warning: {
    frame: { face: '#f8e3ba', sample: [10, 10] },
    button_idle: { face: '#f7b636', sample: [15, 8] }, button_pressed: { face: '#f7b636', sample: [15, 8] }, button_disabled: { face: '#464c47', sample: [15, 8] },
  },
  info: {
    frame: { face: '#f8e3ba', sample: [10, 10] },
    button_idle: { face: '#2470bd', sample: [15, 8] }, button_pressed: { face: '#2470bd', sample: [15, 8] }, button_disabled: { face: '#464c47', sample: [15, 8] },
  },
  muted: {
    frame: { face: '#e9c898', sample: [10, 10] },
    button_idle: { face: '#f3d9a8', sample: [15, 8] }, button_pressed: { face: '#f3d9a8', sample: [15, 8] }, button_disabled: { face: '#464c47', sample: [15, 8] },
  },
} as const;
/** The strong colour of a tone, for marks, washes and fills. Text on a panel takes the panel's face instead. */
export const UI_TONE_FILLS = {
  neutral: '#c98f50', primary: '#e0a35c', success: '#3f9f46', danger: '#d8443f', warning: '#f7b636', info: '#2f86d6', muted: '#a58f76',
} as const;
