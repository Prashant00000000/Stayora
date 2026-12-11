// Password login and password changes. Every route that checks or sets a password goes through here.
const User = require("../Models/user.js");
const pw = require("../utils/password.js");

// Wrong passwords: after LOCK_AFTER misses in a row the account waits 1 minute, then 2, 4, 8... up to 1 hour.
// A correct password or a password reset clears it. Per-IP rate limits (app.js) stop wide guessing on top of this.
const LOCK_AFTER = 5, MAX_LOCK_MIN = 60;
const lockMinutes = (fails) => Math.min(MAX_LOCK_MIN, 2 ** Math.max(0, fails - LOCK_AFTER));

const SECRET_FIELDS = "+passwordHash +hash +salt +failedLogins +lockUntil";

// Username or email, case does not matter
function findByLogin(id) {
    const v = String(id || "").trim().toLowerCase().slice(0, 254);
    if (!v) return Promise.resolve(null);
    return User.findOne(v.includes("@") ? { email: v } : { username: v }).select(SECRET_FIELDS);
}

// Returns { user } on success, otherwise { error: "bad" } or { error: "locked", minutes }.
// The answer for "no such user" and "wrong password" is the same, and takes the same time.
async function login(id, password) {
    const user = await findByLogin(id);
    if (!user) { await pw.dummyVerify(password); return { error: "bad" }; }
    if (user.lockUntil && user.lockUntil > new Date()) {
        return { error: "locked", minutes: Math.ceil((user.lockUntil - Date.now()) / 60000) };
    }
    const r = await pw.verifyPassword(password, user);
    if (!r.ok) {
        const fails = (user.failedLogins || 0) + 1;
        const set = { failedLogins: fails };
        if (fails >= LOCK_AFTER) set.lockUntil = new Date(Date.now() + lockMinutes(fails) * 60000);
        await User.updateOne({ _id: user._id }, { $set: set });
        return fails >= LOCK_AFTER ? { error: "locked", minutes: lockMinutes(fails) } : { error: "bad" };
    }
    const update = { $set: { failedLogins: 0 }, $unset: { lockUntil: 1 } };
    // Old PBKDF2 account, or pepper added later: quietly upgrade to the current Argon2id hash
    if (r.rehash) {
        update.$set.passwordHash = await pw.hashPassword(password);
        update.$unset.hash = 1; update.$unset.salt = 1;
    }
    await User.updateOne({ _id: user._id }, update);
    return { user };
}

// Checks the password of a logged-in user (for sensitive actions like turning 2-step off). Counts as a try.
async function checkPassword(userId, password) {
    const u = await User.findById(userId).select("username email");
    return u ? (await login(u.username, password)).user ? true : false : false;
}

// New password (signup, reset, change). Clears the lock and the old PBKDF2 fields.
async function setPassword(userId, password) {
    await User.updateOne({ _id: userId }, {
        $set: { passwordHash: await pw.hashPassword(password), passwordSet: true, failedLogins: 0, passwordChangedAt: new Date() },
        $unset: { hash: 1, salt: 1, lockUntil: 1 }
    });
}

// Does this account have a password? (Google/GitHub accounts may not, until they set one.)
const hasPassword = (u) => !!u && u.passwordSet !== false;

module.exports = { login, checkPassword, setPassword, findByLogin, hasPassword, LOCK_AFTER, lockMinutes };
