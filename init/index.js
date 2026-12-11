// Seed data: database khaali ho to demo listings daalo. Chalao:  node init/index.js
// Database ka address .env ke MONGO_URL se (baaki scripts ki tarah). Data daalne ke baad script khud band ho jati hai.
// Demo listings ka koi owner nahi hota: wo dikhti hain par book nahi hoti.
try { require("dotenv").config(); } catch (e) { /* dotenv optional */ }
const mongoose = require('mongoose');
const initdata = require('./data.js');
const Listing = require('../Models/listing.js');
const { applyDemoGalleries } = require('./galleries.js');

const MONGO_URL = process.env.MONGO_URL || "mongodb://127.0.0.1:27017/Stayora";

async function initDB() {
    const count = await Listing.countDocuments();

    if (count === 0) {
        const formattedData = initdata.data.map((obj) => ({
            ...obj,
            image: typeof obj.image === 'string'
                ? obj.image
                : obj.image?.url || ''
        }));

        await Listing.insertMany(formattedData);

        console.log(`Data was initialized successfully (${formattedData.length} listings).`);
        console.log(`Photo galleries added to ${await applyDemoGalleries(Listing)} listings.`);
    } else {
        console.log('Listings already exist. Seed data was not inserted again.');
    }
}

(async () => {
    try {
        await mongoose.connect(MONGO_URL, { serverSelectionTimeoutMS: 10000 });
        // Password ke bina sirf host dikhao (Atlas URL mein password hota hai)
        console.log('Connected to MongoDB:', MONGO_URL.replace(/\/\/[^@/]*@/, "//***@"));
        await initDB();
    } catch (err) {
        console.error('Seeding failed:', err.message);
        process.exitCode = 1;
    } finally {
        await mongoose.disconnect();
    }
})();
