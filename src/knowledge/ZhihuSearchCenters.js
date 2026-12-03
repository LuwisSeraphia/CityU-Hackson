const storageKey = 'hackson.zhihu-search-centers.v1';
export const searchCenterLimit = 4;

export const searchKey = value => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

export function validPlanetItems(items, limit) {
  return items.flatMap(item => {
    if (typeof item?.title !== 'string' || !item.title.trim() || typeof item.url !== 'string') return [];
    let url;
    try { url = new URL(item.url); } catch { return []; }
    if (url.protocol !== 'https:' || url.username || url.password ||
        !(url.hostname === 'zhihu.com' || url.hostname.endsWith('.zhihu.com'))) return [];
    return [{
      title: item.title.slice(0, 250), url: url.href,
      summary: typeof item.summary === 'string' ? item.summary.slice(0, 700) : '',
      author: typeof item.author === 'string' ? item.author.slice(0, 80) : '',
      rank: Number.isInteger(item.rank) && item.rank > 0 ? item.rank : null,
    }];
  }).slice(0, limit);
}

export function loadSearchCenters(storage = globalThis.localStorage) {
  try {
    const stored = JSON.parse(storage.getItem(storageKey) ?? '[]');
    if (!Array.isArray(stored)) return [];
    const seen = new Set();
    const slots = new Set();
    return stored.flatMap(entry => {
      if (typeof entry?.query !== 'string' || !entry.query.trim() || entry.query.length > 120 ||
          !Number.isInteger(entry.slot) || entry.slot < 0 || entry.slot >= searchCenterLimit ||
          !Array.isArray(entry.items) || seen.has(searchKey(entry.query)) || slots.has(entry.slot)) return [];
      seen.add(searchKey(entry.query));
      slots.add(entry.slot);
      return [{ query: entry.query, slot: entry.slot, items: validPlanetItems(entry.items, 10), updatedAt: entry.updatedAt }];
    });
  } catch { return []; }
}

export function saveSearchCenter(history, result, storage = globalThis.localStorage) {
  const same = history.find(entry => searchKey(entry.query) === searchKey(result.query));
  let next = history.filter(entry => entry !== same);
  let slot = same?.slot;
  if (slot === undefined) {
    if (next.length === searchCenterLimit) {
      slot = next[0].slot;
      next = next.slice(1);
    } else slot = [0, 1, 2, 3].find(index => !next.some(entry => entry.slot === index));
  }
  next.push({ ...result, slot });
  return persist(next, storage);
}

export function removeSearchCenter(history, query, storage = globalThis.localStorage) {
  return persist(history.filter(entry => searchKey(entry.query) !== searchKey(query)), storage);
}

function persist(history, storage) {
  try { storage.setItem(storageKey, JSON.stringify(history)); }
  catch { /* Continue with the current session when browser storage is unavailable. */ }
  return history;
}
