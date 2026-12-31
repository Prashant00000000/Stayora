// Map positions of the first sample stays. They were added before listings had a position, so the map view left them out.
// Only fills in what is missing: a listing that already has a position is never changed.
const PLACES = {
    "Malibu|United States": [34.0259, -118.7798], "New York City|United States": [40.7233, -74.003], "Aspen|United States": [39.1911, -106.8175],
    "Florence|Italy": [43.7696, 11.2558], "Portland|United States": [45.5152, -122.6784], "Cancun|Mexico": [21.1619, -86.8515],
    "Lake Tahoe|United States": [39.1677, -120.1452], "Los Angeles|United States": [34.0522, -118.2437], "Verbier|Switzerland": [46.0961, 7.2286],
    "Serengeti National Park|Tanzania": [-2.3333, 34.8333], "Amsterdam|Netherlands": [52.3702, 4.8952], "Fiji|Fiji": [-17.6186, 177.4386],
    "Cotswolds|United Kingdom": [51.8858, -1.7586], "Boston|United States": [42.3588, -71.0707], "Bali|Indonesia": [-8.6478, 115.1385],
    "Banff|Canada": [51.1784, -115.5708], "Miami|United States": [25.7814, -80.1318], "Phuket|Thailand": [7.8804, 98.3923],
    "Scottish Highlands|United Kingdom": [57.4778, -4.2247], "Dubai|United Arab Emirates": [25.2048, 55.2708], "Montana|United States": [45.6793, -111.0373],
    "Mykonos|Greece": [37.4467, 25.3289], "Costa Rica|Costa Rica": [9.6167, -84.6283], "Charleston|United States": [32.7765, -79.9311],
    "Tokyo|Japan": [35.6595, 139.7005], "New Hampshire|United States": [43.6051, -71.3529], "Maldives|Maldives": [4.1755, 73.5093]
};

async function addMapPositions(Listing) {
    const missing = await Listing.find({ lat: null, $or: Object.keys(PLACES).map(k => { const [location, country] = k.split("|"); return { location, country }; }) })
        .select("location country").sort({ _id: 1 }).lean();
    const seen = {};
    const ops = missing.map(l => {
        const key = `${l.location}|${l.country}`, [lat, lng] = PLACES[key], n = seen[key] = (seen[key] ?? -1) + 1;
        // Two stays in the same town: a little apart, so both pins can be pressed
        return { updateOne: { filter: { _id: l._id, lat: null }, update: { $set: { lat: lat + n * 0.015, lng: lng + n * 0.02 } } } };
    });
    return ops.length ? (await Listing.bulkWrite(ops, { timestamps: false })).modifiedCount : 0;
}

module.exports = { addMapPositions, PLACES };
