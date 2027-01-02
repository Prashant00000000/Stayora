// @ts-check
// A lease in MongoDB so a scheduled job runs in one place at a time, even when two cron calls overlap
// (Vercel cron, the GitHub Actions scheduler and a manual "run now" can all arrive together).
// The lease ends by itself after `ttlMs`, so a crashed run can't block the job forever.
// Every job must still be idempotent: a lease is a courtesy, not a guarantee (a slow run can outlive it).
const crypto = require("crypto");
const mongoose = require("mongoose");

const lockSchema = new mongoose.Schema({
    _id: String,                 // job name
    owner: String,
    until: Date,
    lastStartedAt: Date,
    lastFinishedAt: Date,
    lastResult: mongoose.Schema.Types.Mixed
}, { versionKey: false });
const JobLock = mongoose.models.JobLock || mongoose.model("JobLock", lockSchema);

async function acquire(name, ttlMs, now = new Date()) {
    const owner = crypto.randomBytes(8).toString("hex");
    try {
        const got = await JobLock.findOneAndUpdate(
            { _id: name, $or: [{ until: { $lte: now } }, { until: { $exists: false } }] },
            { $set: { owner, until: new Date(now.getTime() + ttlMs), lastStartedAt: now } },
            { upsert: true, returnDocument: "after" }
        ).lean();
        return got && got.owner === owner ? owner : null;
    } catch (e) {
        if (e.code === 11000) return null;   // another run created it first
        throw e;
    }
}

async function release(name, owner, result) {
    await JobLock.updateOne({ _id: name, owner }, { $set: { until: new Date(0), lastFinishedAt: new Date(), ...(result !== undefined ? { lastResult: result } : {}) } }).catch(() => { });
}

// Run fn() under the lease. Returns { skipped: true } when another run holds it.
async function withLock(name, ttlMs, fn) {
    const owner = await acquire(name, ttlMs);
    if (!owner) return { skipped: true };
    let result;
    try {
        result = await fn();
        return result;
    } finally {
        await release(name, owner, result && typeof result === "object" ? JSON.parse(JSON.stringify(result)) : result);
    }
}

/**
 * One at a time for the same name. Others wait for their turn, at most waitMs, then get { busy: true }.
 * Nothing stays in the database afterwards. Like above: the work itself must still be safe when two run at once.
 */
async function inTurn(name, fn, { ttlMs = 30000, waitMs = 8000 } = {}) {
    const _id = "turn:" + name, end = Date.now() + waitMs;
    let owner;
    while (!(owner = await acquire(_id, ttlMs))) {
        if (Date.now() >= end) return { busy: true };
        await new Promise(ok => setTimeout(ok, 50 + Math.random() * 100));
    }
    try { return await fn(); }
    finally { await JobLock.deleteOne({ _id, owner }).catch(() => { }); }
}

const lastRuns = () => JobLock.find({ _id: { $not: /^turn:/ } }).lean();

// Just record that a job ran (for jobs that don't need a lease, like the cron entry point itself)
const markRun = (name, now = new Date()) => JobLock.updateOne({ _id: name }, { $set: { lastStartedAt: now, lastFinishedAt: now } }, { upsert: true });

module.exports = { acquire, release, withLock, inTurn, lastRuns, markRun, JobLock };
