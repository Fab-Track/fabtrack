// Fetches every page of an entity query by following cursors, so a list is never
// silently truncated by a fixed page size.
export async function fetchAllPaged(entity, query, options = {}) {
  const all = [];
  let cursor = null;

  for (let i = 0; i < 100; i++) {
    const res = await entity.filter(query, { ...options, ...(cursor ? { cursor } : {}) });
    // Legacy positional calls return a plain array; options calls return a page.
    if (Array.isArray(res)) {
      all.push(...res);
      break;
    }
    all.push(...(res?.items || []));
    if (!res?.has_more || !res?.next_cursor) break;
    cursor = res.next_cursor;
  }

  return all;
}