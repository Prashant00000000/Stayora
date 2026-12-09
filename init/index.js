const mongoose = require('mongoose');
const initdata = require('./data.js');
const Listing = require('../Models/listing.js');

const PORT = 3000;
const express = require('express');
const app = express();

const MONGO_URL = "mongodb://127.0.0.1:27017/Stayora";

main()
    .then(async () => {
        await initDB();

        app.listen(PORT, () => {
            console.log(`Server is running on port ${PORT}`);
        });
    })
    .catch((err) => {
        console.log('Database connection failed:', err);
    });

async function main() {
    await mongoose.connect(MONGO_URL);
    console.log('Connected to MongoDB');
}

const initDB = async () => {
    const count = await Listing.countDocuments();

    if (count === 0) {
        const formattedData = initdata.data.map((obj) => ({
            ...obj,
            image: typeof obj.image === 'string'
                ? obj.image
                : obj.image?.url || ''
        }));

        await Listing.insertMany(formattedData);

        console.log('Data was initialized successfully');
    } else {
        console.log('Listings already exist. Seed data was not inserted again.');
    }
};
