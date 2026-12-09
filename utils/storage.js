// Photo storage adapter: Cloudinary set ho to photos cloud par jati hain, warna local disk par (public/uploads).
//
// Cloud kyun? Servers badhane (scale) par ya Render/Heroku par restart ke baad local disk ki files gayab ho jati hain.
// Cloud storage mein photos sab servers ko dikhti hain aur kabhi nahi khotin.
//
// .env mein (cloudinary.com ka free account):
//   CLOUDINARY_URL=cloudinary://API_KEY:API_SECRET@CLOUD_NAME
// ya alag alag:
//   CLOUDINARY_CLOUD_NAME=...   CLOUDINARY_API_KEY=...   CLOUDINARY_API_SECRET=...
const fs = require("fs");
const crypto = require("crypto");
const { removeUploaded } = require("./upload.js");

function creds() {
    const u = process.env.CLOUDINARY_URL;
    if (u) {
        const m = /^cloudinary:\/\/([^:]+):([^@]+)@(.+)$/.exec(u);
        if (m) return { key: m[1], secret: m[2], cloud: m[3] };
    }
    if (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET) {
        return { key: process.env.CLOUDINARY_API_KEY, secret: process.env.CLOUDINARY_API_SECRET, cloud: process.env.CLOUDINARY_CLOUD_NAME };
    }
    return null;
}
const cloudOn = () => !!creds();
const sign = (params, secret) => crypto.createHash("sha1")
    .update(Object.keys(params).sort().map(k => `${k}=${params[k]}`).join("&") + secret).digest("hex");

// multer ki files -> public URLs ki list. Cloud fail ho to local path par gir jata hai (upload kabhi nahi rukta).
async function persistFiles(files) {
    const c = creds();
    const out = [];
    for (const f of files || []) {
        if (!c) { out.push("/uploads/" + f.filename); continue; }
        try {
            const timestamp = Math.floor(Date.now() / 1000);
            const params = { folder: "stayora", timestamp };
            const form = new FormData();
            form.append("file", new Blob([fs.readFileSync(f.path)], { type: f.mimetype }), f.filename);
            form.append("api_key", c.key);
            form.append("timestamp", String(timestamp));
            form.append("folder", "stayora");
            form.append("signature", sign(params, c.secret));
            const r = await fetch(`https://api.cloudinary.com/v1_1/${c.cloud}/image/upload`, { method: "POST", body: form, signal: AbortSignal.timeout(20000) });
            if (!r.ok) throw new Error("Cloudinary " + r.status);
            const j = await r.json();
            if (!j.secure_url) throw new Error("no url");
            out.push(j.secure_url);
            try { fs.unlinkSync(f.path); } catch (e) { /* ignore */ }
        } catch (e) {
            console.error("[storage] cloud upload fail, local disk use ho rahi hai:", e.message);
            out.push("/uploads/" + f.filename);
        }
    }
    return out;
}

// Local ya cloud, dono tarah ki photos hatao
async function removeStored(urls) {
    const c = creds();
    const local = [];
    for (const u of urls || []) {
        if (typeof u !== "string") continue;
        if (u.startsWith("/uploads/")) { local.push(u); continue; }
        if (!c) continue;
        const m = /\/image\/upload\/(?:v\d+\/)?(stayora\/[A-Za-z0-9_\-]+)\.[a-z]+$/.exec(u);
        if (!m || !u.includes("res.cloudinary.com/" + c.cloud + "/")) continue;   // sirf apne cloud ki, sirf "stayora/" folder ki
        try {
            const timestamp = Math.floor(Date.now() / 1000);
            const params = { public_id: m[1], timestamp };
            await fetch(`https://api.cloudinary.com/v1_1/${c.cloud}/image/destroy`, {
                method: "POST",
                body: new URLSearchParams({ public_id: m[1], timestamp: String(timestamp), api_key: c.key, signature: sign(params, c.secret) }),
                signal: AbortSignal.timeout(10000)
            });
        } catch (e) { /* ignore */ }
    }
    removeUploaded(local);
}

module.exports = { persistFiles, removeStored, cloudOn };
