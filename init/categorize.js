// Purani listings (jinki category khaali hai) ko automatically category do.
// Chalao:  node init/categorize.js
// Dobara chalane se koi nuksan nahi: sirf wahi listings badlengi jinki category khaali hai.
try { require("dotenv").config(); } catch (e) { /* dotenv optional */ }
const mongoose = require("mongoose");
const Listing = require("../Models/listing.js");
const { inferCategory } = require("../utils/constants.js");

const MONGO_URL = process.env.MONGO_URL || "mongodb://127.0.0.1:27017/Stayora";

(async () => {
    await mongoose.connect(MONGO_URL, { serverSelectionTimeoutMS: 10000 });
    const rows = await Listing.find({ $or: [{ category: { $exists: false } }, { category: null }, { category: "" }] })
        .select("title description location country price").lean();

    const tally = {};
    const ops = rows.map(r => {
        const category = inferCategory(r);
        tally[category] = (tally[category] || 0) + 1;
        return { updateOne: { filter: { _id: r._id }, update: { $set: { category } } } };
    });
    if (ops.length) await Listing.bulkWrite(ops, { ordered: false });

    console.log(`Updated ${ops.length} listing(s).`, tally);
    await mongoose.disconnect();
})().catch(err => { console.error(err); process.exit(1); });