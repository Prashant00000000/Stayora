// Passwords: hashing, the strength policy and the breached-password check, in one place.
//
// Hashing: Argon2id (memory-hard, OWASP recommended: 19 MiB memory, 2 passes, 1 lane) from Node's own crypto,
// so there is no native package to build. If this Node has no Argon2, scrypt is used instead.
// PASSWORD_PEPPER (env) is mixed in as Argon2's secret key. It lives only in the server's settings, never in the
// database, so a leaked database alone can't be cracked offline.
//
// Stored format:   argon2id$<pepper version>$m=19456,t=2,p=1$<salt base64>$<hash base64>
//                  scrypt$<pepper version>$N=32768,r=8,p=1$<salt base64>$<hash base64>
// Pepper version 0 = no pepper, 1 = PASSWORD_PEPPER. A hash made without the pepper is upgraded at the next login.
// Old accounts (passport-local-mongoose, PBKDF2-SHA256) are checked the old way once, then rehashed to Argon2id.
const crypto = require("crypto");
const { promisify } = require("util");

const ARGON = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 };
const SCRYPT = { N: 32768, r: 8, p: 1, keylen: 32 };
const hasArgon2 = typeof crypto.argon2 === "function";
const argon2 = hasArgon2 ? promisify(crypto.argon2) : null;
/** @type {(password: any, salt: any, keylen: number, options: any) => Promise<Buffer>} */
const scrypt = promisify(crypto.scrypt);
const pbkdf2 = promisify(crypto.pbkdf2);

const pepper = () => {
    const p = process.env.PASSWORD_PEPPER || "";
    return p.length >= 16 ? Buffer.from(p, "utf8") : null;
};
const pepperVersion = () => (pepper() ? 1 : 0);

async function derive(algo, password, salt, pv) {
    const msg = Buffer.from(String(password).normalize("NFC"), "utf8");
    const key = pv === 1 ? pepper() : null;
    if (pv === 1 && !key) throw new Error("PASSWORD_PEPPER is missing");
    if (algo === "argon2id") {
        if (!argon2) throw new Error("argon2 not available");
        /** @type {any} */
        const params = { message: msg, nonce: salt, ...ARGON };
        if (key) params.secret = key;
        return argon2("argon2id", params);
    }
    // scrypt has no secret input: mix the pepper in with HMAC first
    const input = key ? crypto.createHmac("sha256", key).update(msg).digest() : msg;
    return scrypt(input, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: 64 * 1024 * 1024 });
}

async function hashPassword(password) {
    const algo = hasArgon2 ? "argon2id" : "scrypt";
    const pv = pepperVersion();
    const salt = crypto.randomBytes(16);
    const out = await derive(algo, password, salt, pv);
    const params = algo === "argon2id" ? `m=${ARGON.memory},t=${ARGON.passes},p=${ARGON.parallelism}` : `N=${SCRYPT.N},r=${SCRYPT.r},p=${SCRYPT.p}`;
    return [algo, pv, params, salt.toString("base64"), Buffer.from(out).toString("base64")].join("$");
}

const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);

// Checks a password against what the account has. Returns { ok, rehash }: rehash = true when the stored hash
// should be replaced (old PBKDF2, no pepper yet, or older settings).
async function verifyPassword(password, user) {
    if (typeof password !== "string" || !password || password.length > 128 || !user) return { ok: false };
    const stored = user.passwordHash;
    if (stored) {
        const [algo, pvRaw, params, saltB64, hashB64] = String(stored).split("$");
        const pv = Number(pvRaw);
        if (!saltB64 || !hashB64 || (algo !== "argon2id" && algo !== "scrypt")) return { ok: false };
        if (algo === "argon2id" && !hasArgon2) return { ok: false };
        let out;
        try { out = Buffer.from(await derive(algo, password, Buffer.from(saltB64, "base64"), pv)); } catch (e) { return { ok: false }; }
        const ok = same(out, Buffer.from(hashB64, "base64"));
        const current = algo === (hasArgon2 ? "argon2id" : "scrypt") && pv === pepperVersion()
            && params === (algo === "argon2id" ? `m=${ARGON.memory},t=${ARGON.passes},p=${ARGON.parallelism}` : `N=${SCRYPT.N},r=${SCRYPT.r},p=${SCRYPT.p}`);
        return { ok, rehash: ok && !current };
    }
    // Old account from passport-local-mongoose: PBKDF2-SHA256, 25000 rounds, 512 bytes, hex salt used as text
    if (user.hash && user.salt) {
        const out = await pbkdf2(password, user.salt, 25000, 512, "sha256");
        const ok = same(out, Buffer.from(String(user.hash), "hex"));
        return { ok, rehash: ok };
    }
    return { ok: false };
}

// Spends about the same time as a real check, so "no such user" and "wrong password" take equally long
let dummy = null;
async function dummyVerify(password) {
    if (!dummy) dummy = await hashPassword("dummy-password-for-timing");
    await verifyPassword(String(password || "x").slice(0, 128), { passwordHash: dummy });
}

// ---------- Strength policy (the browser shows the same list, see public/js/password.js) ----------
const MIN = 10, MAX = 64;
const RULES = [
    { id: "length", text: `${MIN} to ${MAX} characters`, test: (p) => p.length >= MIN && p.length <= MAX },
    { id: "upper", text: "An uppercase letter (A-Z)", test: (p) => /[A-Z]/.test(p) },
    { id: "lower", text: "A lowercase letter (a-z)", test: (p) => /[a-z]/.test(p) },
    { id: "number", text: "A number (0-9)", test: (p) => /[0-9]/.test(p) },
    { id: "symbol", text: "A symbol, like ! @ # $ % & *", test: (p) => /[^A-Za-z0-9\s]/.test(p) },
    { id: "spaces", text: "No spaces at the start or end", test: (p) => p.length > 0 && p === p.trim() }
];
// Very common passwords and patterns (the breached-password check below catches the rest)
const COMMON = /^(pass(word)?|qwerty|admin|welcome|letmein|iloveyou|stayora|india|abc|123)/i;

// Returns the first problem as a sentence, or null when the password is fine
function policyError(password, { username = "", email = "" } = {}) {
    const p = typeof password === "string" ? password : "";
    if (!p) return "Please choose a password";
    for (const r of RULES) if (!r.test(p)) return "Password needs: " + r.text.charAt(0).toLowerCase() + r.text.slice(1);
    const low = p.toLowerCase();
    const name = String(username || "").toLowerCase(), mail = String(email || "").toLowerCase().split("@")[0];
    if ((name.length >= 3 && low.includes(name)) || (mail.length >= 3 && low.includes(mail))) return "Password must not contain your username or email";
    if (/(.)\1{3,}/.test(p)) return "Password must not repeat the same character 4 times in a row";
    if (COMMON.test(p.replace(/[^A-Za-z0-9]/g, "")) && p.length < 14) return "That password is too easy to guess. Please choose another one";
    return null;
}

// Have I Been Pwned (k-anonymity): only the first 5 characters of the SHA-1 hash leave the server, never the password.
// If the service is slow or down, the password is allowed (we don't block signups because of it).
async function isBreached(password) {
    if (process.env.NODE_ENV === "test" || process.env.HIBP_OFF === "true") return false;
    const sha1 = crypto.createHash("sha1").update(String(password), "utf8").digest("hex").toUpperCase();
    const prefix = sha1.slice(0, 5), suffix = sha1.slice(5);
    try {
        const r = await fetch("https://api.pwnedpasswords.com/range/" + prefix, { headers: { "Add-Padding": "true", "User-Agent": "Stayora-password-check" }, signal: AbortSignal.timeout(2500) });
        if (!r.ok) return false;
        const body = await r.text();
        return body.split("\n").some((line) => { const [s, n] = line.trim().split(":"); return s === suffix && Number(n) > 0; });
    } catch (e) { return false; }
}

// Full check for a new password: policy first, then the breach list
async function newPasswordError(password, who) {
    const e = policyError(password, who);
    if (e) return e;
    if (await isBreached(password)) return "This password has appeared in a data breach, so attackers try it first. Please choose a different one";
    return null;
}

module.exports = { hashPassword, verifyPassword, dummyVerify, policyError, newPasswordError, isBreached, RULES, MIN, MAX, hasArgon2 };
