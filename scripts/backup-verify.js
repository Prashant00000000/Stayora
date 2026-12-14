// Checks a backup without touching any database: decrypts it, checks the GCM tag (not changed, not cut short),
// parses every document, and compares the counts with the manifest.
//   BACKUP_KEY=<64 hex> node scripts/backup-verify.js backups/stayora-....stybk
const fs = require("fs");
const { keyFromEnv, readLines, sha256File } = require("./lib/backupFormat.js");

(async () => {
    const file = process.argv[2];
    if (!file || !fs.existsSync(file)) throw new Error("Usage: node scripts/backup-verify.js <file.stybk>");
    const key = keyFromEnv();
    const manifestPath = file.replace(/\.stybk$/, ".json");
    const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, "utf8")) : null;
    if (manifest && manifest.sha256 !== await sha256File(file)) throw new Error("The file's SHA-256 doesn't match its manifest.");
    /** @type {any} */
    let header = null;
    const counts = {};
    await readLines(file, key, (o, i) => {
        if (i === 0) { if (o.format !== "stayora-backup") throw new Error("Not a Stayora backup"); header = o; return; }
        if (!o.c || !o.d) throw new Error("Bad line " + i);
        counts[o.c] = (counts[o.c] || 0) + 1;
    });
    if (manifest) for (const [c, n] of Object.entries(manifest.counts)) if ((counts[c] || 0) !== n) throw new Error(`Count mismatch in ${c}: manifest ${n}, file ${counts[c] || 0}`);
    if (!header) throw new Error("Not a Stayora backup (no header line)");
    const total = Object.values(counts).reduce((a, n) => a + n, 0);
    console.log(`OK: ${file}\n  made ${header.createdAt} from "${header.database}", ${Object.keys(counts).length} collections, ${total} documents${manifest ? ", matches its manifest" : " (no manifest found)"}`);
})().catch(e => { console.error("Verify FAILED:", e.message); process.exit(1); });
