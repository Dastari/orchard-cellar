/** Short forms that stay in capitals (or their own spelling) inside a sentence. */
const SPELLINGS: Readonly<Record<string, string>> = {
  xp: 'XP', hp: 'HP', npc: 'NPC', npcs: 'NPCs', fps: 'FPS', gpu: 'GPU', cpu: 'CPU', ui: 'UI', hud: 'HUD', json: 'JSON', webgl: 'WebGL',
};

/**
 * Wording for the player from a code or an all-capitals text: 'not_enough_space' and 'NOT ENOUGH SPACE'
 * both read "Not enough space". Text that already mixes capitals and small letters is shown as authored.
 * `names` puts proper names back as they are written in the content: 'EAT CELLAR SUPPER' with
 * 'Cellar Supper' reads "Eat Cellar Supper".
 */
export function sentenceCase(text: string, names: readonly string[] = []): string {
  const spaced = text.replaceAll('_', ' ');
  if (/[a-z]/u.test(spaced) && /[A-Z]/u.test(spaced)) return spaced;
  let words = spaced.toLowerCase().replace(/[a-z]+/gu, word => SPELLINGS[word] ?? word);
  words = words.charAt(0).toUpperCase() + words.slice(1);
  for (const name of names) {
    const at = name === '' ? -1 : words.toLowerCase().indexOf(name.toLowerCase());
    if (at >= 0) words = words.slice(0, at) + name + words.slice(at + name.length);
  }
  return words;
}

/** What a skill track is called wherever a player reads it, as on the tabs of the skill window. */
export function skillTrackName(track: string): string {
  return track === 'explorer' ? 'Journeyman' : sentenceCase(track);
}
