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
const { removeUploaded, removeFiles } = require("./upload.js");
const Expresserror = require("./ExpressError.js");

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

// multer ki files -> public URLs ki list. Cloud fail ho to local disk par gir jata hai, LEKIN sirf jahan local disk
// se photo serve ho sakti hai. Vercel par file /tmp mein jati hai jo serve nahi hoti (aur jaldi mit jati hai):
// wahan tooti photo save karne ke bajaye saaf error do.
const localDiskServes = () => !process.env.VERCEL;
const UPLOAD_UNAVAILABLE = "Photo upload isn't available right now. Please try again in a few minutes.";

async function persistFiles(files) {
    const c = creds();
    const out = [];
    if (!(files || []).length) return out;
    const giveUp = async () => {
        removeFiles(files);          // temp files hatao
        await removeStored(out);     // is batch ki jo photos cloud par chali gayi thi, wo bhi (adhoori listing nahi)
        throw Object.assign(new Expresserror(UPLOAD_UNAVAILABLE, 503), { expose: true });
    };
    if (!c && !localDiskServes()) {
        console.error("[storage] Vercel par CLOUDINARY_URL set nahi hai: photos save nahi ho sakti");
        return giveUp();
    }
    for (const f of files) {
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
            if (!localDiskServes()) {
                console.error("[storage] cloud upload fail (Vercel, local fallback nahi):", e.message);
                return giveUp();
            }
            console.error("[storage] cloud upload fail, local disk use ho rahi hai:", e.message);
            out.push("/uploads/" + f.filename);
        }
    }
    return out;
}

// Several photos at the same time (one after the other would keep the guest waiting). One fails: none is kept.
async function persistAll(files) {
    const all = await Promise.allSettled((files || []).map(f => persistFiles([f])));
    const urls = all.flatMap(s => s.status === "fulfilled" ? s.value : []);
    for (const s of all) if (s.status === "rejected") {
        removeFiles(files);
        await removeStored(urls);
        throw s.reason;
    }
    return urls;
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

module.exports = { persistFiles, persistAll, removeStored, cloudOn };
