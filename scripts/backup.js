// Encrypted backup of the whole Stayora database. READ-ONLY on the database: it only reads (find), never writes.
//
//   BACKUP_KEY=<64 hex> MONGO_URL=<source> node scripts/backup.js [--out ./backups]
//
// Writes backups/stayora-<UTC time>.stybk (encrypted) and a .json manifest (counts + SHA-256 of the file).
// Then check it:  node scripts/backup-verify.js backups/stayora-....stybk
// Sessions and short-lived rows are skipped (they expire anyway and logging everyone in again is harmless).
try { require("dotenv").config(); } catch (e) { /* optional */ }
const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const { EJSON } = mongoose.mongo.BSON;
const { keyFromEnv, createWriter, sha256File } = require("./lib/backupFormat.js");

const SKIP = new Set(["sessions", "notifystates", "joblocks"]);
const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : dflt; };

(async () => {
    const key = keyFromEnv();
    const url = process.env.MONGO_URL;
    if (!url) throw new Error("Set MONGO_URL to the database to back up.");
    const outDir = path.resolve(arg("--out", "backups"));
    fs.mkdirSync(outDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
    const file = path.join(outDir, `stayora-${stamp}.stybk`);

    // readPreference secondaryPreferred: on a replica set (Atlas), read from a secondary when there is one
    await mongoose.connect(url, { serverSelectionTimeoutMS: 15000, readPreference: "secondaryPreferred" });
    const db = mongoose.connection.db;
    const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map(c => c.name).filter(n => !n.startsWith("system.") && !SKIP.has(n)).sort();
    const collections = [];
    for (const name of names) collections.push({ name, count: await db.collection(name).estimatedDocumentCount() });

    const w = createWriter(file, key);
    await w.line({ format: "stayora-backup", version: 1, createdAt: new Date().toISOString(), database: db.databaseName, collections });
    const exact = {};
    for (const { name } of collections) {
        let n = 0;
        for await (const doc of db.collection(name).find({}, { batchSize: 500 })) {
            await w.line({ c: name, d: EJSON.serialize(doc, { relaxed: false }) });
            n++;
        }
        exact[name] = n;
        console.log(`  ${name}: ${n}`);
    }
    await w.close();
    await mongoose.disconnect();

    const manifest = { file: path.basename(file), createdAt: new Date().toISOString(), database: db.databaseName, counts: exact, bytes: fs.statSync(file).size, sha256: await sha256File(file) };
    fs.writeFileSync(file.replace(/\.stybk$/, ".json"), JSON.stringify(manifest, null, 2));
    console.log(`Backup written: ${file} (${(manifest.bytes / 1024).toFixed(0)} KB). Now run: node scripts/backup-verify.js "${file}"`);
})().catch(e => { console.error("Backup failed:", e.message); process.exit(1); });
