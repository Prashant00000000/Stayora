// @ts-check
// Startup work: database indexes and the small idempotent data fixes in app.js (photo format, demo flags,
// suspended-host flags).
//
// A long-running server (npm start, cluster.js) does this every time it starts, as before.
// On Vercel every cold start used to repeat it (about 30 index commands and a few updates before the first
// page could be served). Now it runs once per deployment: the first cold start of a new deployment does all of
// it and records "boot:<deployment id>" in the joblocks collection; later cold starts of the same deployment
// only read that record. Indexes are never dropped here (createIndexes only adds missing ones).
//
// The booking indexes (one document per booked night, unique: the double-booking guard) are always
// created first and awaited before any request is served, exactly like before.
const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");

/** Loads every model, so each one's indexes are known (some are otherwise loaded only when first used). */
function loadAllModels() {
    const dir = path.join(__dirname, "..", "Models");
    for (const f of fs.readdirSync(dir)) if (f.endsWith(".js")) require(path.join(dir, f));
    require("../services/jobs.js");
    require("./jobLock.js");
}

/**
 * @param {{ serverless: boolean, deployId?: string, critical: string[], tasks: () => Promise<any> }} opts
 *   critical: model names whose indexes must exist before traffic (the booking guard)
 *   tasks: the data fixes to run after the indexes
 * @returns {Promise<{ ran: boolean, marker?: string }>}
 */
async function runBoot({ serverless, deployId, critical, tasks }) {
    const marker = serverless && deployId ? "boot:" + String(deployId).slice(0, 80) : null;
    const { JobLock } = require("./jobLock.js");
    if (marker && await JobLock.exists({ _id: marker, lastFinishedAt: { $exists: true } })) return { ran: false, marker };

    if (serverless) {
        // autoIndex is off on serverless (see app.js main), so build the indexes here: critical ones first
        loadAllModels();
        await Promise.all(critical.map((n) => mongoose.model(n).createIndexes()));
        const rest = mongoose.modelNames().filter((n) => !critical.includes(n));
        await Promise.all(rest.map((n) => mongoose.model(n).createIndexes().catch((e) => console.error(`[index] ${n}:`, e.message))));
    } else {
        // autoIndex is on: init() waits for the indexes mongoose is already building
        await Promise.all(critical.map((n) => mongoose.model(n).init()));
        await Promise.all(["User", "Listing", "Review"].filter((n) => mongoose.modelNames().includes(n)).map((n) => mongoose.model(n).init()))
            .catch((e) => console.error("[index] kuch index ban nahi paye:", e.message));
    }
    await tasks();
    if (marker) await JobLock.updateOne({ _id: marker }, { $set: { lastStartedAt: new Date(), lastFinishedAt: new Date() } }, { upsert: true });
    return { ran: true, marker: marker || undefined };
}

module.exports = { runBoot, loadAllModels };
