/** Remembers the result for a frozen input. The canvas tools rebuild on every paint and would otherwise validate and
 * compare the whole content pack each time; a change always comes as a new object. */
export function onceFor<Key extends object, Value>(compute: (key: Key) => Value): (key: Key) => Value {
  const known = new WeakMap<Key, { readonly value: Value }>();
  return (key) => {
    if (!Object.isFrozen(key)) return compute(key);
    const entry = known.get(key);
    if (entry !== undefined) return entry.value;
    const value = compute(key);
    known.set(key, { value });
    return value;
  };
}
