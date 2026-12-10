// Place ke naam se latitude/longitude nikalna (OpenStreetMap Nominatim, free, API key nahi chahiye).
// Usage policy: 1 request/second se zyada nahi, aur User-Agent zaroori. Fail ho to null (listing save phir bhi hogi).
const cache = new Map();

async function geocode(location, country) {
    const q = [location, country].filter(Boolean).join(", ").trim();
    if (!q) return null;
    // Tests (aur GEOCODE=off) mein bahar ki service ko request nahi
    if (process.env.NODE_ENV === "test" || process.env.GEOCODE === "off") return null;
    if (cache.has(q)) return cache.get(q);
    try {
        const r = await fetch("https://nominatim.openstreetmap.org/search?format=json&limit=1&q=" + encodeURIComponent(q), {
            headers: { "User-Agent": "Stayora/1.0 (learning project)", "Accept-Language": "en" },
            signal: AbortSignal.timeout(4000)
        });
        if (!r.ok) return null;
        const j = await r.json();
        const hit = Array.isArray(j) && j[0];
        const lat = hit ? Number(hit.lat) : NaN, lng = hit ? Number(hit.lon) : NaN;
        const out = (Number.isFinite(lat) && Number.isFinite(lng)) ? { lat, lng } : null;
        if (cache.size > 500) cache.clear();
        cache.set(q, out);
        return out;
    } catch (e) {
        return null;
    }
}

module.exports = { geocode };
