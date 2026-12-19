/** Preserve the historical for-of + charCodeAt(0) fingerprint: a surrogate
 * pair contributes only its leading code unit. Avoid allocating an iterator
 * result and a character string for every unit of a pretty-printed map. */
export function hashMapText(text: string): string {
  let hash = 2_166_136_261;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    hash = Math.imul(hash ^ unit, 16_777_619);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) i++;
    }
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
