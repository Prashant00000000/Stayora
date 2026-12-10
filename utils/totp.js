// 2-step verification ke 6 digit codes (TOTP, RFC 6238), Google Authenticator / Microsoft Authenticator / Authy ke saath.
// Sirf Node ka built-in crypto: koi extra package nahi.
const crypto = require("crypto");

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP = 30;   // har 30 second naya code

function base32Encode(buf) {
    let bits = 0, value = 0, out = "";
    for (const byte of buf) {
        value = (value << 8) | byte; bits += 8;
        while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
    }
    if (bits > 0) out += B32[(value << (5 - bits)) & 31];
    return out;
}

function base32Decode(str) {
    const s = String(str).toUpperCase().replace(/[^A-Z2-7]/g, "");
    let bits = 0, value = 0;
    const out = [];
    for (const ch of s) {
        value = (value << 5) | B32.indexOf(ch); bits += 5;
        if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
    }
    return Buffer.from(out);
}

const newSecret = () => base32Encode(crypto.randomBytes(20));

// Ek time-step ka code
function codeAt(secret, step) {
    const msg = Buffer.alloc(8);
    msg.writeBigUInt64BE(BigInt(step));
    const h = crypto.createHmac("sha1", base32Decode(secret)).update(msg).digest();
    const off = h[h.length - 1] & 15;
    const n = ((h[off] & 127) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
    return String(n % 1000000).padStart(6, "0");
}

const stepNow = (now = Date.now()) => Math.floor(now / 1000 / STEP);

// Code sahi hai? Phone ki ghadi thodi aage-peeche ho to ek step idhar-udhar bhi maan lete hain.
// Return: jis step ka code mila (dobara use rokne ke liye), ya null.
function verify(secret, code, { now = Date.now(), lastStep = -1 } = {}) {
    const c = String(code || "").replace(/\s+/g, "");
    if (!/^\d{6}$/.test(c)) return null;
    const cur = stepNow(now);
    for (const s of [cur, cur - 1, cur + 1]) {
        if (s <= lastStep) continue;                         // ye code pehle hi use ho chuka
        const want = codeAt(secret, s);
        if (crypto.timingSafeEqual(Buffer.from(want), Buffer.from(c))) return s;
    }
    return null;
}

// Authenticator app ke QR mein ye link hota hai
const otpauthUrl = (secret, account, issuer = "Stayora") =>
    `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP}`;

// Phone kho jaye to: 8 backup codes (har ek sirf ek baar), jaise "k7m2-9qxp"
function backupCodes(n = 8) {
    const chars = "abcdefghjkmnpqrstuvwxyz23456789";
    return Array.from({ length: n }, () => {
        let s = "";
        for (let i = 0; i < 8; i++) s += chars[crypto.randomInt(0, chars.length)];
        return s.slice(0, 4) + "-" + s.slice(4);
    });
}
const normBackup = (c) => String(c || "").toLowerCase().replace(/[^a-z0-9]/g, "");

module.exports = { newSecret, codeAt, stepNow, verify, otpauthUrl, backupCodes, normBackup, base32Encode, base32Decode };
