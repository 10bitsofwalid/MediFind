// backend/src/utils/queryHelpers.ts

/**
 * Escapes regular expression metacharacters in user-supplied search strings
 * to prevent invalid RegExp errors and ReDoS in MongoDB $regex queries.
 */
export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Applies `.select()` and `.lean()` to Mongoose Query objects while remaining
 * compatible with plain Promise/mock return values in unit tests.
 */
export async function execQuery<T>(
  queryOrPromise: any,
  options: { select?: string; lean?: boolean } = { lean: true }
): Promise<T> {
  let current = queryOrPromise;
  if (!current || typeof current !== 'object') {
    return current as T;
  }

  if (options.select && typeof current.select === 'function') {
    current = current.select(options.select);
  }
  if (options.lean !== false && current && typeof current.lean === 'function') {
    current = current.lean();
  }

  return (await current) as T;
}
