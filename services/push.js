// @ts-check
// Notifications on the phone or computer, also when Stayora is closed (Web Push). No extra package: the two standards
// are small and Node's crypto has everything.
//   RFC 8291  the text is encrypted for that one browser, so Google / Mozilla / Apple / Microsoft only carry it
//   RFC 8292  VAPID: every message is signed with our key. The key pair is made once and kept in the Setting
//             collection, the private half encrypted with DATA_KEY.
//
// The address comes from the browser, so it is checked against the known push services before we ever call it.
const crypto = require("crypto");
const PushDevice = require("../Models/pushDevice.js");
const LoginSession = require("../Models/loginSession.js");
const Setting = require("../Models/setting.js");
const User = require("../Models/user.js");
const { encrypt, decrypt, sha256 } = require("../utils/crypto.js");

const MAX_DEVICES = 10;
const MAX_FAILS = 8;                       // after this many failures in a row a browser is forgotten
const KEEP_SECONDS = 24 * 3600;            // a phone that is off gets it within a day, or not at all
const HOSTS = [/^fcm\.googleapis\.com$/, /^(updates|[a-z0-9-]+\.autopush)\.push\.services\.mozilla\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/, /^([a-z0-9-]+\.)?push\.apple\.com$/];

const b64 = (/** @type {Buffer} */ b) => b.toString("base64url");
const bytes = (/** @type {unknown} */ s) => typeof s === "string" && /^[A-Za-z0-9_-]+=*$/.test(s) ? Buffer.from(s, "base64url") : Buffer.alloc(0);
const hkdf = (/** @type {Buffer} */ ikm, /** @type {Buffer} */ salt, /** @type {Buffer} */ info, /** @type {number} */ size) => Buffer.from(crypto.hkdfSync("sha256", ikm, salt, info, size));

/** A subscription sent by a browser, or null when anything about it is not right. @param {any} sub */
function readSubscription(sub) {
    const endpoint = sub && typeof sub.endpoint === "string" ? sub.endpoint : "", keys = (sub && sub.keys) || {};
    if (!endpoint || endpoint.length > 1000) return null;
    let url;
    try { url = new URL(endpoint); } catch (e) { return null; }
    if (url.protocol !== "https:" || url.port || url.username || url.password || !HOSTS.some(h => h.test(url.hostname))) return null;
    const p256dh = bytes(keys.p256dh), auth = bytes(keys.auth);
    if (p256dh.length !== 65 || p256dh[0] !== 4 || auth.length !== 16) return null;
    try { const e = crypto.createECDH("prime256v1"); e.generateKeys(); e.computeSecret(p256dh); } catch (e) { return null; }     // not a point on the curve
    return { endpoint: url.href, p256dh: b64(p256dh), auth: b64(auth) };
}

/** RFC 8291 (aes128gcm). `fixed` is only for the test with the numbers of the standard.
 * @param {string} text @param {{ p256dh: string, auth: string }} to @param {{ salt?: Buffer, key?: Buffer }} [fixed] */
function seal(text, to, fixed = {}) {
    const theirs = bytes(to.p256dh), salt = fixed.salt || crypto.randomBytes(16), ecdh = crypto.createECDH("prime256v1");
    if (fixed.key) ecdh.setPrivateKey(fixed.key); else ecdh.generateKeys();
    const ours = ecdh.getPublicKey();
    const ikm = hkdf(ecdh.computeSecret(theirs), bytes(to.auth), Buffer.concat([Buffer.from("WebPush: info\0"), theirs, ours]), 32);
    const key = hkdf(ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16), nonce = hkdf(ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12);
    const c = crypto.createCipheriv("aes-128-gcm", key, nonce);
    const body = Buffer.concat([c.update(Buffer.concat([Buffer.from(text, "utf8"), Buffer.from([2])])), c.final(), c.getAuthTag()]);
    const size = Buffer.alloc(4); size.writeUInt32BE(4096);
    return Buffer.concat([salt, size, Buffer.from([ours.length]), ours, body]);
}

// ---------- our key pair ----------
/** @type {{ pub: string, priv: crypto.KeyObject } | null} */
let _keys = null;
async function keys() {
    if (_keys) return _keys;
    let row = await Setting.findOne({ key: "push-keys" }).lean();
    if (!row) {
        const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
        const j = publicKey.export({ format: "jwk" });
        const pub = b64(Buffer.concat([Buffer.from([4]), Buffer.from(String(j.x), "base64url"), Buffer.from(String(j.y), "base64url")]));
        // Two servers starting together: the first one wins and both use its key
        row = await Setting.findOneAndUpdate({ key: "push-keys" }, { $setOnInsert: { value: { pub, priv: encrypt(JSON.stringify(privateKey.export({ format: "jwk" }))) }, updatedAt: new Date() } }, { upsert: true, returnDocument: "after" }).lean();
    }
    const v = (row && row.value) || {}, jwk = decrypt(v.priv);
    // Unreadable (another DATA_KEY, for example a preview site on the same database): stay off, never overwrite the real key
    if (!jwk) { console.error("[push] the push key can't be read with this DATA_KEY, notifications are off"); return null; }
    _keys = { pub: v.pub, priv: crypto.createPrivateKey({ key: JSON.parse(jwk), format: "jwk" }) };
    return _keys;
}
const publicKey = async () => { const k = await keys(); return k ? k.pub : ""; };

/** The signed "who is sending this" header (VAPID). @param {{ pub: string, priv: crypto.KeyObject }} k @param {string} endpoint */
function signature(k, endpoint) {
    const site = process.env.BASE_URL || "", part = (/** @type {object} */ o) => b64(Buffer.from(JSON.stringify(o)));
    const text = part({ typ: "JWT", alg: "ES256" }) + "." + part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: /^https:/.test(site) ? site : "mailto:push@example.com" });
    return `vapid t=${text}.${b64(crypto.sign("sha256", Buffer.from(text), { key: k.priv, dsaEncoding: "ieee-p1363" }))}, k=${k.pub}`;
}

// ---------- browsers ----------
/** @param {{ user: any, session?: any, browser?: string, device?: string, sub: any }} p */
async function add({ user, session, browser, device, sub }) {
    const s = readSubscription(sub);
    if (!s) return false;
    // The address belongs to one account at a time: whoever turned it on last in this browser
    await PushDevice.updateOne({ hash: sha256(s.endpoint) }, { $set: { user, session, browser, device, data: encrypt(JSON.stringify(s)), fails: 0, usedAt: new Date() } }, { upsert: true });
    const extra = await PushDevice.find({ user }).sort({ updatedAt: -1 }).skip(MAX_DEVICES).select("_id").lean();
    if (extra.length) await PushDevice.deleteMany({ _id: { $in: extra.map(x => x._id) } });
    return true;
}
const mine = (/** @type {any} */ user, /** @type {any} */ endpoint) => ({ user, hash: sha256(typeof endpoint === "string" ? endpoint.slice(0, 1000) : "") });
const isOn = (/** @type {any} */ user, /** @type {any} */ session, /** @type {any} */ endpoint) => PushDevice.exists({ ...mine(user, endpoint), session }).then(Boolean);
const remove = (/** @type {any} */ user, /** @type {any} */ endpoint) => PushDevice.deleteOne(mine(user, endpoint));
/** Logged in again in a browser that had notifications on: they go on. @param {any} user @param {string} browser @param {any} session */
const relink = (user, browser, session) => PushDevice.updateMany({ user, browser }, { $set: { session, usedAt: new Date() } });

/** The call to the push service. Tests replace it. @type {{ post: (url: string, init: RequestInit) => Promise<{ status: number }> }} */
const net = { post: (url, init) => fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(6000) }) };

/**
 * Sends one notification to every browser of this user that is still logged in. Never throws. Returns how many took it.
 * @param {any} user  id
 * @param {{ title: string, body?: string, link?: string, tag?: string, id?: string }} n
 * @param {{ only?: string, soon?: boolean }} [opts] only: just this address (the "test" button); soon: wake the phone at once
 */
async function send(user, n, { only, soon = false } = {}) {
    try {
        const rows = await PushDevice.find(only ? mine(user, only) : { user }).sort({ _id: -1 }).limit(MAX_DEVICES).lean();
        if (!rows.length) return 0;
        const [live, active, k] = await Promise.all([
            LoginSession.distinct("_id", { _id: { $in: rows.map(r => r.session) }, user, revokedAt: null, expiresAt: { $gt: new Date() } }),
            User.exists({ _id: user, disabled: { $ne: true } }), keys()
        ]);
        if (!active || !k) return 0;
        const ok = new Set(live.map(String)), text = JSON.stringify({ title: n.title.slice(0, 120), body: (n.body || "").slice(0, 300), link: n.link || "/notifications", tag: n.tag || n.link || "stayora", id: n.id });
        const sent = await Promise.all(rows.filter(r => ok.has(String(r.session))).map(r => one(r, text, k, soon)));
        return sent.filter(Boolean).length;
    } catch (e) { console.error("[push]", e instanceof Error ? e.message : e); return 0; }
}

/** @param {any} row @param {string} text @param {{ pub: string, priv: crypto.KeyObject }} k @param {boolean} soon */
async function one(row, text, k, soon) {
    let status = 0;
    try {
        const to = readSubscription(toSubscription(decrypt(row.data)));
        if (!to) { await PushDevice.deleteOne({ _id: row._id }); return false; }
        const r = await net.post(to.endpoint, {
            method: "POST", body: new Uint8Array(seal(text, to)),
            headers: { Authorization: signature(k, to.endpoint), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: String(KEEP_SECONDS), Urgency: soon ? "high" : "normal" }
        });
        status = r.status;
    } catch (e) { console.error("[push] not sent:", e instanceof Error ? e.message : e); }
    if (status >= 200 && status < 300) { await PushDevice.updateOne({ _id: row._id }, { $set: { fails: 0, usedAt: new Date() } }); return true; }
    // 404 and 410: the browser took its permission back. Anything else may be over soon.
    if (status === 404 || status === 410 || row.fails + 1 >= MAX_FAILS) await PushDevice.deleteOne({ _id: row._id });
    else await PushDevice.updateOne({ _id: row._id }, { $inc: { fails: 1 } });
    return false;
}
/** @param {string} json */
function toSubscription(json) {
    try { const d = JSON.parse(json); return { endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }; } catch (e) { return null; }
}

module.exports = { readSubscription, seal, signature, publicKey, add, isOn, remove, relink, send, net, MAX_DEVICES };
