// The usual weather of a place, month by month (utils/climate.json, made by init/build-climate.js).
/** @type {[number, number, number[], number[]][]} */
// @ts-ignore (a plain data file)
const POINTS = require("../utils/climate.json");

const rad = Math.PI / 180;
const kmBetween = (a, b, c, d) => {
    const x = Math.sin((c - a) * rad / 2) ** 2 + Math.cos(a * rad) * Math.cos(c * rad) * Math.sin((d - b) * rad / 2) ** 2;
    return 12742 * Math.asin(Math.min(1, Math.sqrt(x)));
};
const NEAR_KM = 60;

/** { c: average temperature (°C) x 12, r: rain or snow (mm a day) x 12 } of the nearest known place, or null when none is near. */
function climateAt(lat, lng) {
    let best = null, km = NEAR_KM;
    for (const p of POINTS) {
        if (Math.abs(p[0] - lat) > 1) continue;
        const d = kmBetween(lat, lng, p[0], p[1]);
        if (d <= km) { km = d; best = p; }
    }
    return best && { c: best[2], r: best[3] };
}

module.exports = { climateAt, kmBetween };
