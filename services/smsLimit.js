// @ts-check
// Every SMS code costs money, so there is a limit per person and for the whole site per day (India time).
// One small record in the Setting collection holds today's list; the next day starts an empty one.
const mongoose = require("mongoose");
const Setting = require("../Models/setting.js");

const PER_USER = 5;
// A fixed _id: always unique, so two first codes at once can't make two lists (the index on "key" may still be building)
const ROW = { _id: new mongoose.Types.ObjectId("736d732d746f646179000000"), key: "sms-today" };
const perDay = () => { const n = Number(process.env.SMS_DAILY_MAX); return Number.isInteger(n) && n > 0 && n <= 1000 ? n : 20; };
const today = (now = new Date()) => new Date(now.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

/** Takes one place for a code. One atomic update, so parallel requests can't get past the limit.
 *  @param {any} userId @param {Date} [now] @returns {Promise<"ok" | "user" | "site">} */
async function takeSms(userId, now) {
    const id = String(userId), day = today(now), mine = { $size: { $filter: { input: "$$ids", cond: { $eq: ["$$this", id] } } } };
    const update = [{
        $set: {
            value: {
                $let: {
                    vars: { ids: { $cond: [{ $eq: ["$value.day", day] }, { $ifNull: ["$value.ids", []] }, []] } },
                    in: {
                        $let: {
                            vars: { last: { $cond: [{ $gte: [mine, PER_USER] }, "user", { $cond: [{ $gte: [{ $size: "$$ids" }, perDay()] }, "site", "ok"] }] } },
                            in: { day, last: "$$last", ids: { $cond: [{ $eq: ["$$last", "ok"] }, { $concatArrays: ["$$ids", [id]] }, "$$ids"] } }
                        }
                    }
                }
            },
            updatedAt: "$$NOW"
        }
    }];
    const run = () => Setting.findOneAndUpdate(ROW, update, /** @type {any} */ ({ upsert: true, returnDocument: "after", updatePipeline: true })).lean();
    /** @type {any} */
    const row = await run().catch((/** @type {any} */ e) => { if (e.code === 11000) return run(); throw e; });   // two first codes at once
    return row.value.last;
}

module.exports = { takeSms, PER_USER };
