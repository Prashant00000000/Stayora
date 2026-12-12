// Stayora backup file format (no extra packages: Node's zlib + crypto, and the BSON/EJSON that ships with mongoose).
//
//   file      = "STYBK1" (6 bytes) | iv (12 bytes) | AES-256-GCM ciphertext | auth tag (16 bytes)
//   plaintext = gzip( JSON lines )
//   line 1    = { format: "stayora-backup", version: 1, createdAt, database, collections: [{ name, count }] }
//   each next = { c: <collection>, d: <document as canonical Extended JSON> }   (ObjectIds, dates, decimals kept exactly)
//
// The key is BACKUP_KEY (64 hex characters), kept OUTSIDE the database and outside the backup's storage.
// Without the key a backup can't be read; a changed or cut file fails the GCM check and is rejected.
const crypto = require("crypto");
const zlib = require("zlib");
const fs = require("fs");
const MAGIC = Buffer.from("STYBK1");

function keyFromEnv() {
    const k = String(process.env.BACKUP_KEY || "");
    if (!/^[a-f0-9]{64}$/i.test(k)) throw new Error("BACKUP_KEY must be 64 hex characters. Make one with: node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"  and keep it in a password manager, not next to the backups.");
    return Buffer.from(k, "hex");
}

// Returns a writable stream of lines (strings); the encrypted file is written to `path`.
function createWriter(path, key) {
    const iv = crypto.randomBytes(12);
    const out = fs.createWriteStream(path, { mode: 0o600 });
    out.write(Buffer.concat([MAGIC, iv]));
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    const gz = zlib.createGzip({ level: 6 });
    gz.pipe(cipher);
    cipher.on("data", (c) => out.write(c));
    const finished = new Promise((resolve, reject) => {
        cipher.on("end", () => { out.end(cipher.getAuthTag(), () => resolve()); });
        cipher.on("error", reject); gz.on("error", reject); out.on("error", reject);
    });
    const line = (obj) => new Promise((resolve) => { if (gz.write(JSON.stringify(obj) + "\n")) resolve(); else gz.once("drain", resolve); });
    return { line, close: () => { gz.end(); return finished; } };
}

// Reads every line (parsed JSON) of a backup file, calling onLine for each. Rejects if the key is wrong or the file was changed.
async function readLines(path, key, onLine) {
    const st = fs.statSync(path);
    if (st.size < MAGIC.length + 12 + 16) throw new Error("Not a Stayora backup (too small)");
    const fd = fs.openSync(path, "r");
    const head = Buffer.alloc(MAGIC.length + 12), tag = Buffer.alloc(16);
    fs.readSync(fd, head, 0, head.length, 0);
    fs.readSync(fd, tag, 0, 16, st.size - 16);
    fs.closeSync(fd);
    if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("Not a Stayora backup (bad header)");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, head.subarray(MAGIC.length));
    decipher.setAuthTag(tag);
    const src = fs.createReadStream(path, { start: head.length, end: st.size - 17 });
    const gunzip = zlib.createGunzip();
    let buf = "", n = 0;
    await new Promise((resolve, reject) => {
        const fail = (e) => reject(new Error(/auth|decrypt/i.test(e.message) ? "The backup can't be read: wrong BACKUP_KEY, or the file was changed or cut short." : e.message));
        src.on("error", fail); decipher.on("error", fail); gunzip.on("error", fail);
        gunzip.on("data", (chunk) => {
            buf += chunk.toString("utf8");
            let i;
            while ((i = buf.indexOf("\n")) >= 0) {
                const s = buf.slice(0, i); buf = buf.slice(i + 1);
                if (s) { try { onLine(JSON.parse(s), n++); } catch (e) { src.destroy(); return reject(e); } }
            }
        });
        gunzip.on("end", resolve);
        src.pipe(decipher).pipe(gunzip);
    });
    return n;
}

const sha256File = (path) => new Promise((resolve, reject) => {
    const h = crypto.createHash("sha256");
    fs.createReadStream(path).on("data", (c) => h.update(c)).on("end", () => resolve(h.digest("hex"))).on("error", reject);
});

module.exports = { keyFromEnv, createWriter, readLines, sha256File, MAGIC };
