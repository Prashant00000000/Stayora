// CSS/JS ke link mein version: /css/site.css?v=<content hash>. File badli to URL badla, browser naya le leta hai
// (purana 7 din wala cache beech mein nahi aata). Jo file nahi badli uska URL wahi rehta hai, to cache chalta rahe.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

function buildMap(publicDir) {
    const map = {};
    for (const sub of ["css", "js", "icons"]) {
        const dir = path.join(publicDir, sub);
        let files = [];
        try { files = fs.readdirSync(dir); } catch { continue; }
        for (const f of files) {
            if (!/\.(css|js|svg)$/.test(f)) continue;
            const hash = crypto.createHash("md5").update(fs.readFileSync(path.join(dir, f))).digest("hex").slice(0, 10);
            map[`/${sub}/${f}`] = hash;
        }
    }
    return map;
}

function assetHelper(publicDir) {
    const map = buildMap(publicDir);
    return (p) => map[p] ? `${p}?v=${map[p]}` : p;
}

module.exports = { assetHelper, buildMap };
