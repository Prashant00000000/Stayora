// Kisi user ko admin banao:   node scripts/make-admin.js <username>                 (super admin)
// With a narrower role:       node scripts/make-admin.js <username> --role finance  (super | finance | support | operations)
// Wapas normal user:          node scripts/make-admin.js <username> --remove
// Account unlock (galat password se lock):  node scripts/make-admin.js <username> --unlock
// 2-step reset:               node scripts/make-admin.js <username> --reset-2fa
try { require("dotenv").config(); } catch (e) { /* optional */ }
const mongoose = require("mongoose");
const User = require("../Models/user.js");
const { ROLES } = require("../utils/roles.js");

const [username, flag, value] = [process.argv[2], process.argv[3], process.argv[4]];
if (!username) { console.error("Usage: node scripts/make-admin.js <username> [--role super|finance|support|operations|--remove|--unlock|--reset-2fa]"); process.exit(1); }
if (flag === "--role" && !ROLES.includes(value)) { console.error("Role must be one of: " + ROLES.join(", ")); process.exit(1); }

(async () => {
    await mongoose.connect(process.env.MONGO_URL || "mongodb://127.0.0.1:27017/Stayora", { serverSelectionTimeoutMS: 10000 });
    const u = await User.findOne({ username: username.toLowerCase() });
    if (!u) { console.error("User not found:", username); process.exit(1); }
    if (flag === "--reset-2fa") { await User.updateOne({ _id: u._id }, { $set: { totpEnabled: false }, $unset: { totpSecretEnc: 1, totpPendingEnc: 1, totpLastStep: 1, totpBackup: 1 } }); console.log(`${u.username}: 2-step verification turned off. Log in and set it up again.`); }
    else if (flag === "--unlock") { await User.updateOne({ _id: u._id }, { $set: { failedLogins: 0 }, $unset: { lockUntil: 1 } }); console.log(`${u.username} unlocked.`); }
    else if (flag === "--remove") { u.role = "user"; u.adminRole = undefined; await u.save(); console.log(`${u.username} is now: user`); }
    else { u.role = "admin"; u.adminRole = flag === "--role" ? value : (u.adminRole || "super"); await u.save(); console.log(`${u.username} is now: admin (${u.adminRole})`); }
    await mongoose.disconnect();
})().catch(e => { console.error(e); process.exit(1); });
