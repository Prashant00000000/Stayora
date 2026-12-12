// Rate-limit counts kept in MongoDB, shared by every server.
// On Vercel each request can land on a different (or brand new) server instance. The default in-memory count
// lives inside one instance, so an attacker spreading tries over instances would get a fresh limit on each.
// Here every limiter keeps one small document per key (IP) in the "ratelimits" collection:
//   { _id: "<prefix>:<key>", hits, resetAt }   and a TTL index deletes it once its window is over.
// If the database can't be reached the request is let through (passOnStoreError in app.js): the per-account
// lock in services/auth.js still stops password guessing on one account.
const mongoose = require("mongoose");

const COLLECTION = "ratelimits";
let indexed = null;
const col = () => mongoose.connection.collection(COLLECTION);
const ensureIndex = () => indexed || (indexed = col().createIndex({ resetAt: 1 }, { expireAfterSeconds: 0 }).catch((e) => { indexed = null; throw e; }));

class MongoRateLimitStore {
    constructor(prefix) {
        this.prefix = String(prefix);
        this.localKeys = false;
        this.windowMs = 60 * 1000;
    }

    init(options) { this.windowMs = options.windowMs; }

    id(key) { return this.prefix + ":" + key; }

    // One atomic update: inside the window add 1, otherwise start a new window at 1.
    async increment(key) {
        await ensureIndex();
        const now = new Date();
        const live = { $gt: ["$resetAt", now] };
        const update = [{ $set: {
            hits: { $cond: [live, { $add: ["$hits", 1] }, 1] },
            resetAt: { $cond: [live, "$resetAt", new Date(now.getTime() + this.windowMs)] }
        } }];
        for (let attempt = 1; ; attempt++) {
            try {
                const doc = await col().findOneAndUpdate({ _id: this.id(key) }, update, { upsert: true, returnDocument: "after" });
                const d = doc && doc.value !== undefined && doc.hits === undefined ? doc.value : doc;   // driver with or without result metadata
                return { totalHits: d.hits, resetTime: d.resetAt };
            } catch (e) {
                // Two first requests at the same moment both try to create the document: the second one just retries
                if (e.code !== 11000 || attempt >= 3) throw e;
            }
        }
    }

    async decrement(key) {
        await col().updateOne({ _id: this.id(key), hits: { $gt: 0 } }, { $inc: { hits: -1 } });
    }

    async resetKey(key) {
        await col().deleteOne({ _id: this.id(key) });
    }
}

module.exports = { MongoRateLimitStore, COLLECTION };
