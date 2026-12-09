/** 按 offset/limit 切名字列表。 */
export function readdirPage<T>(
  items: readonly T[],
  options: { readonly offset: number; readonly limit: number },
): T[] {
  const start = Math.max(0, Math.trunc(options.offset));
  const end = start + Math.max(0, Math.trunc(options.limit));
  return items.slice(start, end);
}
