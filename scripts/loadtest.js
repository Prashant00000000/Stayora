// Small load test with Node's own fetch (no k6 / Artillery needed). GET requests only.
//
//   node scripts/loadtest.js --url http://127.0.0.1:8099 --vus 20 --seconds 30
//
// SAFETY: it refuses any target that is not this machine (localhost / 127.0.0.1) unless you pass
// --allow-remote AND the host is not the production site. Never point it at https://stayora-two.vercel.app:
// Vercel bills the invocations, Atlas M0 has a small connection limit, and real guests would feel it.
// Run it against a local server on a test database, or a Vercel Preview whose database is a copy.
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const base = String(arg("--url", "http://127.0.0.1:8099")).replace(/\/$/, "");
const vus = Math.min(200, Math.max(1, Number(arg("--vus", 10))));
const seconds = Math.min(600, Math.max(5, Number(arg("--seconds", 20))));
const host = new URL(base).hostname;
const PROD = ["stayora-two.vercel.app"];
if (PROD.includes(host)) { console.error("Refusing: that is the production site."); process.exit(1); }
if (!["localhost", "127.0.0.1", "::1"].includes(host) && !process.argv.includes("--allow-remote")) { console.error("Refusing a remote target without --allow-remote (and written permission to load-test it)."); process.exit(1); }

const PATHS = ["/healthz", "/listings", "/listings?q=goa", "/listings?category=beach", "/", "/help"];
const lat = [], byStatus = {};
let errors = 0;
const stopAt = Date.now() + seconds * 1000;

async function vu(i) {
    let k = i;
    while (Date.now() < stopAt) {
        const p = PATHS[k++ % PATHS.length];
        const t = performance.now();
        try {
            const r = await fetch(base + p, { redirect: "manual", signal: AbortSignal.timeout(15000) });
            await r.arrayBuffer();
            byStatus[r.status] = (byStatus[r.status] || 0) + 1;
            if (r.status >= 500) errors++;
        } catch (e) { errors++; byStatus.network = (byStatus.network || 0) + 1; }
        lat.push(performance.now() - t);
    }
}

(async () => {
    console.log(`Load test: ${base}, ${vus} virtual users, ${seconds}s, GET only`);
    await Promise.all(Array.from({ length: vus }, (_, i) => vu(i)));
    lat.sort((a, b) => a - b);
    const pct = (q) => lat.length ? lat[Math.min(lat.length - 1, Math.floor(q * lat.length))].toFixed(0) : "-";
    console.log(`requests ${lat.length} (${(lat.length / seconds).toFixed(1)}/s), errors ${errors} (${(100 * errors / Math.max(1, lat.length)).toFixed(2)}%)`);
    console.log(`latency ms: p50 ${pct(0.5)}  p95 ${pct(0.95)}  p99 ${pct(0.99)}  max ${lat.length ? lat.at(-1).toFixed(0) : "-"}`);
    console.log("status codes:", JSON.stringify(byStatus));
    // Thresholds (CI-style): fail if more than 1% errors or p95 above 1.5 s
    if (errors / Math.max(1, lat.length) > 0.01 || Number(pct(0.95)) > 1500) { console.log("THRESHOLDS FAILED"); process.exitCode = 2; }
})();
