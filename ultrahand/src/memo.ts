/**
 * Remember the last few answers of a slow function. The key is built from the inputs, so a changed
 * plan always gets a fresh answer, while re-renders that change nothing (selecting, hovering, typing
 * a name) reuse the last one. Answers are shared: callers must not change them.
 */
export function remember<A extends unknown[], R>(keyOf: (...a: A) => string, fn: (...a: A) => R, size = 4): (...a: A) => R {
  const cache = new Map<string, R>();
  return (...a: A): R => {
    const k = keyOf(...a);
    if (cache.has(k)) {
      const v = cache.get(k)!;
      cache.delete(k);
      cache.set(k, v);
      return v;
    }
    const v = fn(...a);
    cache.set(k, v);
    if (cache.size > size) cache.delete(cache.keys().next().value as string);
    return v;
  };
}
