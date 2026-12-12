// @ts-check
// A small background job queue stored in MongoDB (no Redis needed on Vercel Hobby).
//
//   enqueue(kind, payload, { runAt, key })  saves a job. `key` makes it idempotent: the same key is queued once.
//   runDue({ limit })                       claims due jobs one by one (a lease, so two workers never run the same job),
//                                           runs its handler, and on failure retries with backoff
//                                           (1 min, 5, 30, 2 h, 12 h). After MAX_ATTEMPTS it is "dead" and the team is told.
//
// Payloads are encrypted (AES-256-GCM, utils/crypto.js), because an email job holds the email text, which can contain
// a sign-in or reset link. Finished jobs are deleted after 7 days, dead ones after 30.
//
// Runs from the cron (/internal/cron) and every minute in a long-running server. Handlers must be idempotent:
// a job can run twice if a worker stops after doing the work but before marking it done.
const mongoose = require("mongoose");
const { encrypt, decrypt } = require("../utils/crypto.js");

const jobSchema = new mongoose.Schema({
    kind: { type: String, required: true, maxlength: 40 },
    key: { type: String, maxlength: 200 },
    data: { type: String },                                 // encrypted JSON
    status: { type: String, enum: ["queued", "running", "done", "dead"], default: "queued" },
    attempts: { type: Number, default: 0 },
    runAt: { type: Date, default: Date.now },
    lockedUntil: Date,
    lastError: { type: String, maxlength: 300 },
    expiresAt: Date
}, { timestamps: true });
jobSchema.index({ status: 1, runAt: 1 });
jobSchema.index({ key: 1 }, { unique: true, partialFilterExpression: { key: { $type: "string" } } });
jobSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
const Job = mongoose.models.Job || mongoose.model("Job", jobSchema);

const MIN = 60 * 1000;
const BACKOFF = [1 * MIN, 5 * MIN, 30 * MIN, 120 * MIN, 720 * MIN];
const MAX_ATTEMPTS = BACKOFF.length + 1;
const LEASE = 2 * MIN;

const handlers = {};
const register = (kind, fn) => { handlers[kind] = fn; };

/**
 * @param {string} kind
 * @param {object} payload
 * @param {{ runAt?: Date, key?: string }} [opts]
 */
async function enqueue(kind, payload, { runAt = new Date(), key } = {}) {
    try {
        return await Job.create({ kind, key, data: encrypt(JSON.stringify(payload || {})), runAt });
    } catch (e) {
        if (e.code === 11000) return null;   // already queued with this key
        throw e;
    }
}

async function runOne(now = new Date()) {
    const job = await Job.findOneAndUpdate(
        { $or: [{ status: "queued", runAt: { $lte: now } }, { status: "running", lockedUntil: { $lte: now } }] },
        { $set: { status: "running", lockedUntil: new Date(now.getTime() + LEASE) }, $inc: { attempts: 1 } },
        { sort: { runAt: 1 }, returnDocument: "after" }
    );
    if (!job) return null;
    const fn = handlers[job.kind];
    try {
        if (!fn) throw new Error("No handler for job kind " + job.kind);
        let payload = {};
        try { payload = JSON.parse(decrypt(job.data) || "{}"); } catch (e) { throw new Error("Job data can't be read (was DATA_KEY changed?)"); }
        await fn(payload, job);
        await Job.updateOne({ _id: job._id, status: "running" }, { $set: { status: "done", expiresAt: new Date(Date.now() + 7 * 24 * 60 * MIN), data: "" }, $unset: { lockedUntil: 1, lastError: 1 } });
        return { id: job._id, ok: true };
    } catch (e) {
        const dead = job.attempts >= MAX_ATTEMPTS;
        const msg = String(e && e.message || e).slice(0, 300);
        await Job.updateOne({ _id: job._id, status: "running" }, {
            $set: { status: dead ? "dead" : "queued", lastError: msg, runAt: new Date(now.getTime() + (BACKOFF[job.attempts - 1] || BACKOFF.at(-1))), ...(dead ? { expiresAt: new Date(Date.now() + 30 * 24 * 60 * MIN) } : {}) },
            $unset: { lockedUntil: 1 }
        });
        if (dead) {
            const monitor = require("../utils/monitor.js");
            await monitor.alert("job-dead:" + job.kind, `A background job (${job.kind}) gave up`, `After ${job.attempts} tries: ${msg}. See Admin > Operations.`, { area: "job" });
        }
        return { id: job._id, ok: false, dead };
    }
}

/** @param {{ limit?: number, now?: Date }} [opts] */
async function runDue({ limit = 25, now } = {}) {
    const out = { ran: 0, failed: 0, dead: 0 };
    for (let i = 0; i < limit; i++) {
        const r = await runOne(now || new Date());
        if (!r) break;
        out.ran++;
        if (!r.ok) out.failed++;
        if (r.dead) out.dead++;
    }
    return out;
}

const stats = async () => Object.fromEntries((await Job.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }])).map(s => [s._id, s.n]));

module.exports = { Job, register, enqueue, runOne, runDue, stats, BACKOFF, MAX_ATTEMPTS };
