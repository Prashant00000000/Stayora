// Makes utils/climate.json: the usual weather of every month at the places of the sample stays, for the map.
//   node init/build-climate.js <file with [{ lat, lng }]>
// Temperature and rain: NASA POWER climatology (2001-2025). One NASA grid cell is about 50 km wide, so in the mountains its average
// height can be far above the village. The height of the place itself (Open-Meteo elevation) corrects that: 6.5 °C per 1,000 m.
const fs = require("fs");
const path = require("path");
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const get = async (url, tries = 4) => {
    for (let i = 1; ; i++) {
        try { const r = await fetch(url, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); }
        catch (e) { if (i >= tries) throw e; await new Promise(r => setTimeout(r, 1500 * i)); }
    }
};
(async () => {
    const seen = new Map();
    for (const p of JSON.parse(fs.readFileSync(process.argv[2], "utf8"))) seen.set(p.lat.toFixed(2) + "," + p.lng.toFixed(2), [Number(p.lat.toFixed(2)), Number(p.lng.toFixed(2))]);
    const places = [...seen.values()], out = [];
    const high = [];
    for (let i = 0; i < places.length; i += 80) {
        const part = places.slice(i, i + 80);
        high.push(...(await get(`https://api.open-meteo.com/v1/elevation?latitude=${part.map(p => p[0])}&longitude=${part.map(p => p[1])}`)).elevation);
    }
    let next = 0;
    await Promise.all(Array.from({ length: 5 }, async () => {
        while (next < places.length) {
            const i = next++, [lat, lng] = places[i];
            const j = await get(`https://power.larc.nasa.gov/api/temporal/climatology/point?parameters=T2M,PRECTOTCORR&community=RE&longitude=${lng}&latitude=${lat}&format=JSON`);
            const warmer = 6.5 * (j.geometry.coordinates[2] - high[i]) / 1000, { T2M, PRECTOTCORR } = j.properties.parameter;
            out[i] = [lat, lng, MONTHS.map(m => Math.round(T2M[m] + warmer)), MONTHS.map(m => Math.round(PRECTOTCORR[m] * 10) / 10)];
        }
    }));
    fs.writeFileSync(path.join(__dirname, "../utils/climate.json"), "[\n" + out.map(o => JSON.stringify(o)).join(",\n") + "\n]\n");
    console.log(out.length, "places");
})();
