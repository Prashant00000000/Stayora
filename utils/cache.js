// Chhota in-memory cache (home page ke "places" aur category counts jaise mehenge aggregates ke liye).
// Har key thodi der (ttl) yaad rehti hai; ek saath aayi requests ek hi database query share karti hain.
// Listing banne / badalne / delete hone par clearCache() sab bhula deta hai, isliye naya data turant dikhta hai.
const store = new Map();

function cached(key, ttlMs, load) {
    if (process.env.NODE_ENV === "test") return load();   // tests hamesha taaza data dekhein
    const hit = store.get(key);
    if (hit && hit.until > Date.now()) return hit.value;
    const value = Promise.resolve().then(load);
    store.set(key, { value, until: Date.now() + ttlMs });
    value.catch(() => store.delete(key));                  // fail hua to cache mat karo
    return value;
}

const clearCache = () => store.clear();

module.exports = { cached, clearCache };
