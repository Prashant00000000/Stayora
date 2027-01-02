// What search engines and link previews read: /robots.txt, /sitemap.xml and the data behind the share tags
// (WhatsApp, LinkedIn, X ...) that views/includes/share-tags.ejs puts in the head of every page.
const express = require("express");
const { coverOf, shareImage } = require("../utils/photos.js");

const baseUrl = (req) => (process.env.BASE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
// One line of plain text, cut at a word
function short(text, max = 190) {
    const s = String(text || "").replace(/\s+/g, " ").trim();
    return s.length <= max ? s : s.slice(0, max - 1).replace(/\s+\S*$/, "") + "…";
}
const many = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// Share tags of a listing page: its own cover photo, place and first lines
function listingShare(l) {
    const place = [l.location, l.country].filter(Boolean).join(", ");
    const facts = [l.guests ? `sleeps ${l.guests}` : "", l.bedrooms ? many(l.bedrooms, "bedroom") : ""].filter(Boolean).join(", ");
    return {
        path: "/listings/" + l._id, title: `${l.title} · ${place}`,
        description: short(`${place}${facts ? ` (${facts})` : ""}. ${l.description}`),
        image: shareImage(coverOf(l)), imageAlt: l.title,
        noindex: !!(l.hidden || l.ownerSuspended)
    };
}

// Share tags of the search page. The canonical address keeps only the stay type and the page number.
function searchShare({ category, label, page, filtered }) {
    const q = new URLSearchParams();
    if (category) q.set("category", category);
    if (page > 1) q.set("page", String(page));
    return {
        path: "/listings" + (q.size ? "?" + q : ""), title: label ? `${label} stays on Stayora` : "Explore stays on Stayora",
        description: "Homes, villas, cabins and quiet corners to stay. Search by place, price, guests and type, on a list or a map.",
        noindex: !!filtered
    };
}

function seoRoutes({ Listing, VISIBLE, wrapAsync, cached, pages, CATEGORY_KEYS }) {
    const router = express.Router();

    // Preview deployments are copies of the site: search engines should not list them
    router.get("/robots.txt", (req, res) => {
        const closed = process.env.VERCEL_ENV === "preview";
        res.type("text/plain").set("Cache-Control", "public, max-age=3600").send(closed ? "User-agent: *\nDisallow: /\n" : [
            "User-agent: *",
            ...["/admin", "/api/", "/account/", "/auth/", "/bookings/", "/verify/", "/verify-email/", "/calendar/", "/reset/", "/internal/"].map(p => "Disallow: " + p),
            "", `Sitemap: ${baseUrl(req)}/sitemap.xml`, ""
        ].join("\n"));
    });

    router.get("/sitemap.xml", wrapAsync(async (req, res) => {
        const rows = await cached("sitemap", 10 * 60 * 1000, () => Listing.find(VISIBLE).select("category updatedAt").sort({ _id: -1 }).limit(40000).lean());
        const used = new Set(rows.map(r => r.category));
        const list = ["/", "/listings", ...CATEGORY_KEYS.filter(k => used.has(k)).map(k => "/listings?category=" + k), ...pages.map(p => "/" + p)].map(path => ({ path, at: null }))
            .concat(rows.map(r => ({ path: "/listings/" + r._id, at: r.updatedAt })));
        const base = baseUrl(req);
        res.type("application/xml").set("Cache-Control", "public, max-age=3600").send(
            '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
            list.map(u => `  <url><loc>${xml(base + u.path)}</loc>${u.at ? `<lastmod>${new Date(u.at).toISOString()}</lastmod>` : ""}</url>\n`).join("") + "</urlset>\n");
    }));
    return router;
}

module.exports = { seoRoutes, baseUrl, listingShare, searchShare, short };
