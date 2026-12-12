// Restores a backup into an EMPTY database (for a restore drill, or a new cluster after a disaster).
// It never drops or overwrites anything: it refuses if the target database already has documents.
//
//   BACKUP_KEY=<64 hex> node scripts/restore.js <file.stybk> --to "mongodb://127.0.0.1:27017/stayora_restore_test"
//
// Then start the app against the restored database and check a few bookings and logins.
// Indexes are created by the app on start (Model.init), so they are not part of the backup.
try { require("dotenv").config(); } catch (e) { /* optional */ }
const fs = require("fs");
const mongoose = require("mongoose");
const { EJSON } = mongoose.mongo.BSON;
const { keyFromEnv, readLines } = require("./lib/backupFormat.js");

const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };

(async () => {
    const file = process.argv[2];
    const to = arg("--to");
    if (!file || !fs.existsSync(file) || !to) throw new Error("Usage: node scripts/restore.js <file.stybk> --to <mongodb url of an EMPTY database>");
    if (process.env.MONGO_URL && to.trim() === process.env.MONGO_URL.trim()) throw new Error("Refusing: --to is the same as MONGO_URL (the live database). Restore into a new, empty database.");
    const key = keyFromEnv();
    await mongoose.connect(to, { serverSelectionTimeoutMS: 15000 });
    const db = mongoose.connection.db;
    for (const c of await db.listCollections({}, { nameOnly: true }).toArray()) {
        if (!c.name.startsWith("system.") && await db.collection(c.name).estimatedDocumentCount() > 0) throw new Error(`Refusing: the target database already has data (${c.name}). Restore only into an empty database.`);
    }
    const batch = {};
    let total = 0;
    const flush = async (name) => { const docs = batch[name]; if (docs && docs.length) { batch[name] = []; await db.collection(name).insertMany(docs, { ordered: false }); total += docs.length; } };
    // Collect in memory per batch, then insert (readLines is synchronous per line)
    const pending = [];
    await readLines(file, key, (o, i) => {
        if (i === 0) return;
        (batch[o.c] = batch[o.c] || []).push(EJSON.deserialize(o.d, { relaxed: false }));
        if (batch[o.c].length >= 500) pending.push(flush(o.c));
    });
    await Promise.all(pending);
    for (const name of Object.keys(batch)) await flush(name);
    await mongoose.disconnect();
    console.log(`Restored ${total} documents into ${to.replace(/\/\/[^@]*@/, "//***@")}.`);
})().catch(e => { console.error("Restore failed:", e.message); process.exit(1); });
