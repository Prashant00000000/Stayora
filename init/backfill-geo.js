// Purani listings ke lat/lng bharta hai (Nominatim, 1 request/second). Chalao: node init/backfill-geo.js
require("dotenv").config();
const mongoose = require("mongoose");
const Listing = require("../Models/listing.js");
const geocode = require("../utils/geocode.js");
const fn = typeof geocode === "function" ? geocode : geocode.geocode;
(async () => {
    await mongoose.connect(process.env.MONGO_URL || "mongodb://127.0.0.1:27017/Stayora");
    const list = await Listing.find({ $or: [{ lat: null }, { lat: { $exists: false } }] });
    let ok = 0;
    for (const l of list) {
        const g = await fn(l.location, l.country);
        if (g && g.lat != null) { l.lat = g.lat; l.lng = g.lng; await l.save(); ok++; }
        await new Promise(r => setTimeout(r, 1100));
    }
    console.log(`Geocoded ${ok}/${list.length}`);
    await mongoose.disconnect();
})();
