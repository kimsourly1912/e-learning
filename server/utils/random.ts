// Unbiased randomness from the Web Crypto API (available in Workers and Node). Used to shuffle the stored order of
// matching and ordering items (M5); exam tries will draw and shuffle questions with it (M10).

/** A whole number from 0 to maxExclusive - 1, without modulo bias. */
export function randomInt(maxExclusive: number) {
  if (!Number.isSafeInteger(maxExclusive) || maxExclusive < 1 || maxExclusive > 2 ** 32) {
    throw new Error(`maxExclusive must be a whole number from 1 to 2^32, got ${maxExclusive}`);
  }
  // Largest multiple of maxExclusive that fits in 32 bits; values at or above it are drawn again.
  const limit = 2 ** 32 - (2 ** 32 % maxExclusive);
  const buffer = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buffer);
    const value = buffer[0] ?? 0;
    if (value < limit) return value % maxExclusive;
  }
}

/** A new array with the same items in a uniformly random order (Fisher-Yates). The input is not changed. */
export function shuffled<T>(items: readonly T[]): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = randomInt(index + 1);
    [result[index], result[other]] = [result[other] as T, result[index] as T];
  }
  return result;
}
