// Encryption, hashing aur token helpers (sirf Node ka built-in "crypto", koi extra package nahi).
//
//  * encrypt / decrypt : AES-256-GCM. Phone number jaisi private cheezein database mein encrypted rehti hain.
//  * sha256            : reset / verify tokens ka hash. DB leak ho to bhi token se kuch nahi ho sakta.
//  * hmac              : OTP aur booking QR ke signature ke liye.
//  * safeEqual         : timing attack se bachne ke liye constant-time compare.
//
// DATA_KEY (64 hex characters) .env mein rakho:
//   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
// Na ho to SESSION_SECRET se key banti hai (development ke liye theek, production mein DATA_KEY do).
const crypto = require("crypto");

let _key = null;
function key() {
    if (_key) return _key;
    const raw = process.env.DATA_KEY;
    if (raw && /^[a-f0-9]{64}$/i.test(raw)) {
        _key = Buffer.from(raw, "hex");
    } else {
        if (process.env.NODE_ENV === "production" && !raw) {
            console.warn("[warn] DATA_KEY set nahi hai: key SESSION_SECRET se bani hai. Production mein DATA_KEY set karo.");
        }
        _key = crypto.createHash("sha256").update("stayora-data-key:" + (raw || process.env.SESSION_SECRET || "dev-only-secret-change-me")).digest();
    }
    return _key;
}

// "v1:<iv>:<tag>:<ciphertext>" (sab base64url)
function encrypt(plain) {
    if (plain === undefined || plain === null || plain === "") return "";
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
    const ct = Buffer.concat([c.update(String(plain), "utf8"), c.final()]);
    return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), ct.toString("base64url")].join(":");
}

function decrypt(packed) {
    if (!packed || typeof packed !== "string") return "";
    const parts = packed.split(":");
    if (parts.length !== 4 || parts[0] !== "v1") return "";
    try {
        const d = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(parts[1], "base64url"));
        d.setAuthTag(Buffer.from(parts[2], "base64url"));
        return Buffer.concat([d.update(Buffer.from(parts[3], "base64url")), d.final()]).toString("utf8");
    } catch (e) {
        return "";   // key badli ya data kharab: error ki jagah khaali
    }
}

const sha256 = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const hmac = (s) => crypto.createHmac("sha256", key()).update(String(s)).digest("hex");
const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString("hex");

function safeEqual(a, b) {
    const x = Buffer.from(String(a)), y = Buffer.from(String(b));
    return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// 6 digit OTP (crypto-secure) aur uska HMAC (DB mein OTP kabhi plain nahi rakhte)
const makeOtp = () => String(crypto.randomInt(0, 1000000)).padStart(6, "0");
const hashOtp = (userId, otp) => hmac("otp:" + userId + ":" + otp);

// Booking code: STY-XXXXXX (O/0/I/1 jaise confusing akshar nahi)
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function bookingCode() {
    let s = "";
    for (let i = 0; i < 6; i++) s += CODE_CHARS[crypto.randomInt(0, CODE_CHARS.length)];
    return "STY-" + s;
}
// QR / verify link ka signature: code se banta hai, bina secret key ke koi nakli link nahi bana sakta
const codeSig = (code) => hmac("booking-code:" + code).slice(0, 10);

module.exports = { encrypt, decrypt, sha256, hmac, randomToken, safeEqual, makeOtp, hashOtp, bookingCode, codeSig };
