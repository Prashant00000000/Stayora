// Kisi user ko admin banao:   node scripts/make-admin.js <username>
// Wapas normal user:          node scripts/make-admin.js <username> --remove
// Account unlock (galat password se lock):  node scripts/make-admin.js <username> --unlock
try { require("dotenv").config(); } catch (e) { /* optional */ }
const mongoose = require("mongoose");
const User = require("../Models/user.js");

const [username, flag] = [process.argv[2], process.argv[3]];
if (!username) { console.error("Usage: node scripts/make-admin.js <username> [--remove|--unlock|--reset-2fa]"); process.exit(1); }

(async () => {
    await mongoose.connect(process.env.MONGO_URL || "mongodb://127.0.0.1:27017/Stayora", { serverSelectionTimeoutMS: 10000 });
    const u = await User.findOne({ username: username.toLowerCase() });
    if (!u) { console.error("User not found:", username); process.exit(1); }
    if (flag === "--reset-2fa") { await User.updateOne({ _id: u._id }, { $set: { totpEnabled: false }, $unset: { totpSecretEnc: 1, totpPendingEnc: 1, totpLastStep: 1, totpBackup: 1 } }); console.log(`${u.username}: 2-step verification turned off. Log in and set it up again.`); }
    else if (flag === "--unlock") { await User.updateOne({ _id: u._id }, { $set: { failedLogins: 0 }, $unset: { lockUntil: 1 } }); console.log(`${u.username} unlocked.`); }
    else { u.role = flag === "--remove" ? "user" : "admin"; await u.save(); console.log(`${u.username} is now: ${u.role}`); }
    await mongoose.disconnect();
})().catch(e => { console.error(e); process.exit(1); });
