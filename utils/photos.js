// Listing ki photos ek hi tarah padhne ke helpers.
// Nayi listings: images = [{ url, category, credit, creditUrl }].
// Purani listings: images = ["url", ...] (sirf link) ya sirf ek `image` field (string ya { url }).
// photosOf() teeno ko ek jaisi list bana deta hai, isliye views aur routes ko purane data ki fikar nahi karni padti.
const { PHOTO_CATEGORIES, PHOTO_CATEGORY_KEYS } = require("./constants.js");

const LABEL = Object.fromEntries(PHOTO_CATEGORIES.map(c => [c.key, c.label]));
// Sirf http(s) link ya apni /uploads/ file (javascript: jaise links kabhi nahi)
const okUrl = (u) => typeof u === "string" && u.length <= 500 && (/^https?:\/\/[^\s"'<>]+$/i.test(u) || /^\/uploads\/[\w.-]+$/.test(u));

// Ek photo (string ya object) -> { url, category, credit, creditUrl } ya null
function toPhoto(x) {
    if (typeof x === "string") return okUrl(x) ? { url: x, category: "other" } : null;
    if (!x || typeof x !== "object" || !okUrl(x.url)) return null;
    const p = { url: x.url, category: PHOTO_CATEGORY_KEYS.includes(x.category) ? x.category : "other" };
    if (typeof x.credit === "string" && x.credit) p.credit = x.credit;
    if (okUrl(x.creditUrl) && /^https?:/i.test(x.creditUrl)) p.creditUrl = x.creditUrl;
    return p;
}

// Purani string entries ko object bana do (Mongoose init hook aur migration ke liye)
const normalizeImages = (arr) => Array.isArray(arr) ? arr.map(x => typeof x === "string" ? { url: x, category: "other" } : x) : arr;

// Listing ki saari photos, cover pehle, bina dohraye
function photosOf(l) {
    if (!l) return [];
    const out = [], seen = new Set();
    const add = (x) => { const p = toPhoto(x); if (p && !seen.has(p.url)) { seen.add(p.url); out.push(p); } };
    (Array.isArray(l.images) ? l.images : []).forEach(add);
    if (!out.length) add(typeof l.image === "string" ? l.image : (l.image && l.image.url));
    return out;
}
const coverOf = (l) => { const p = photosOf(l)[0]; return p ? p.url : ""; };
const labelOf = (key) => LABEL[key] || "Photo";

// Utni hi badi photo mangao jitni dikhani hai (Unsplash aur Cloudinary dono size badal kar dete hain).
// Baaki links waise hi rehte hain.
function sized(url, w) {
    if (typeof url !== "string" || !w) return url;
    if (/^https:\/\/(images|plus)\.unsplash\.com\//.test(url)) {
        try {
            const u = new URL(url);
            u.searchParams.set("w", String(w));
            u.searchParams.set("auto", "format");
            if (!u.searchParams.get("fit")) u.searchParams.set("fit", "crop");
            u.searchParams.set("q", "70");
            return u.toString();
        } catch (e) { return url; }
    }
    // Cloudinary: /image/upload/ ke baad size jodo (sirf tab jab pehle se koi transform na ho)
    const m = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(v\d+\/.+)$/.exec(url);
    if (m) return `${m[1]}c_limit,w_${w},f_auto,q_auto/${m[2]}`;
    // Wikimedia Commons thumbnails (sample listings): only the standard thumbnail widths are served, up to the stored 1280px
    const wm = /^(https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/thumb\/[^?#]+\/)1280px-([^/?#]+)$/.exec(url);
    if (wm) return `${wm[1]}${[330, 500, 960].find(s => s >= w) || 1280}px-${wm[2]}`;
    return url;
}
// <img srcset> ke liye; size na badal sake to khaali
function srcsetOf(url, widths = [480, 800, 1200]) {
    if (sized(url, 1) === url) return "";
    return widths.map(w => `${sized(url, w)} ${w}w`).join(", ");
}

// The photo of a link preview: 1200 x 630 JPEG where the photo host can cut it, otherwise the normal photo ("" if there is none)
function shareImage(url) {
    if (!okUrl(url)) return "";
    if (/^https:\/\/(images|plus)\.unsplash\.com\//.test(url)) {
        const u = new URL(sized(url, 1200));
        u.searchParams.delete("auto");
        for (const [k, v] of [["h", "630"], ["fit", "crop"], ["fm", "jpg"]]) u.searchParams.set(k, v);
        return u.toString();
    }
    const m = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(v\d+\/.+)$/.exec(url);
    return m ? `${m[1]}c_fill,w_1200,h_630,f_jpg,q_auto/${m[2]}` : sized(url, 1200);
}

// Profile photo as a small square around the face (Cloudinary finds it; other photos are cut in the middle by the CSS)
function avatarUrl(url, px) {
    if (!okUrl(url)) return "";
    const m = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(v\d+\/.+)$/.exec(url);
    return m ? `${m[1]}c_fill,g_face,w_${px},h_${px},f_auto,q_auto/${m[2]}` : url;
}
// <img> that covers the first letter of the name in the round avatar. No photo, or a paused account: "", the letter shows.
function avatarImg(user, px) {
    const u = user && !user.disabled ? avatarUrl(user.avatar, px * 2) : "";
    return u ? `<img class="av-img" src="${u.replace(/&/g, "&amp;")}" alt="" width="${px}" height="${px}" decoding="async" data-img-fallback="remove">` : "";
}

module.exports = { avatarUrl, avatarImg, shareImage, photosOf, coverOf, labelOf, sized, srcsetOf, normalizeImages, toPhoto, okUrl };
