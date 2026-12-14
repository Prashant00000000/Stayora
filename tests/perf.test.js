// Tests for the speed work: work after the response (afterResponse), startup once per deployment (runBoot),
// the Server-Timing header and the cache headers on static files.
// Run: npm run test:int (MongoDB running; database "stayora_test_perf", never real data). No network calls.
process.env.NODE_ENV = "test";
process.env.SESSION_STORE = "memory";
process.env.ADMIN_MFA = "off";
process.env.SESSION_SECRET = "test-secret";
process.env.MONGO_URL = process.env.MONGO_URL_TEST_PERF || "mongodb://127.0.0.1:27017/stayora_test_perf";
process.env.SMTP_HOST = "";
process.env.SMS_PROVIDER = "console";
process.env.CLOUDINARY_URL = ""; process.env.CLOUDINARY_CLOUD_NAME = "";
process.env.RAZORPAY_KEY_ID = ""; process.env.RAZORPAY_KEY_SECRET = "";
process.env.GOOGLE_CLIENT_ID = ""; process.env.GITHUB_CLIENT_ID = "";
process.env.BASE_URL = "";
process.env.OPS_ALERT_EMAIL = ""; process.env.SUPPORT_NOTIFY_EMAIL = "";
process.env.SENTRY_DSN = "";
process.env.TURNSTILE_SITE_KEY = ""; process.env.TURNSTILE_SECRET_KEY = "";
delete process.env.VERCEL;

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { app, main } = require("../app.js");
const { afterResponse, vercelWaitUntil } = require("../utils/afterResponse.js");
const { runBoot } = require("../utils/boot.js");
const { JobLock } = require("../utils/jobLock.js");
const BookingNight = require("../Models/bookingNight.js");

let server, base;
before(async () => {
    await main();
    await mongoose.connection.dropDatabase();
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    base = "http://127.0.0.1:" + server.address().port;
});
after(async () => {
    await mongoose.connection.dropDatabase();
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
});

/** Runs fn with some env values changed, then puts them back. */
async function withEnv(vals, fn) {
    const old = {};
    for (const k of Object.keys(vals)) { old[k] = process.env[k]; if (vals[k] === undefined) delete process.env[k]; else process.env[k] = vals[k]; }
    try { return await fn(); } finally { for (const k of Object.keys(old)) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } }
}
const CONTEXT = Symbol.for("@vercel/request-context");

describe("afterResponse: work after the response", () => {
    it("in tests the work is finished before it returns", async () => {
        let done = false;
        await afterResponse("t", async () => { await new Promise((r) => setTimeout(r, 20)); done = true; });
        assert.equal(done, true);
    });

    it("on Vercel with waitUntil it returns at once and hands the work to waitUntil", async () => {
        const given = [];
        globalThis[CONTEXT] = { get: () => ({ waitUntil: (p) => given.push(p) }) };
        try {
            await withEnv({ NODE_ENV: "production", VERCEL: "1" }, async () => {
                assert.ok(vercelWaitUntil());
                let done = false;
                await afterResponse("t", async () => { await new Promise((r) => setTimeout(r, 50)); done = true; });
                assert.equal(done, false, "the response is not held up");
                assert.equal(given.length, 1);
                await given[0];
                assert.equal(done, true, "the work still finishes");
            });
        } finally { delete globalThis[CONTEXT]; }
    });

    it("on Vercel without waitUntil it waits for the work (nothing can be lost)", async () => {
        assert.equal(vercelWaitUntil(), null);
        await withEnv({ NODE_ENV: "production", VERCEL: "1" }, async () => {
            let done = false;
            await afterResponse("t", async () => { await new Promise((r) => setTimeout(r, 20)); done = true; });
            assert.equal(done, true);
        });
    });

    it("a failing task never throws into the request", async () => {
        const origError = console.error; const logged = [];
        console.error = (...a) => logged.push(a.join(" "));
        try {
            await afterResponse("boom test", () => { throw new Error("smtp down"); });
            await withEnv({ NODE_ENV: "production", VERCEL: undefined }, async () => {
                await afterResponse("boom later", async () => { throw new Error("smtp down"); });
                await new Promise((r) => setTimeout(r, 10));
            });
        } finally { console.error = origError; }
        assert.ok(logged.some((l) => l.includes("[after-response] boom test")));
        assert.ok(logged.some((l) => l.includes("[after-response] boom later")));
    });
});

describe("runBoot: startup work once per deployment", () => {
    const uniqueNightIndex = async () => (await BookingNight.collection.indexes().catch(() => []))
        .some((i) => i.unique && i.key && i.key.listing === 1 && i.key.night === 1);

    it("serverless: the first cold start builds the indexes (double-booking guard first), later ones skip", async () => {
        await BookingNight.collection.drop().catch(() => { });
        assert.equal(await uniqueNightIndex(), false, "index removed for the test");
        let tasks = 0;
        const opts = { serverless: true, deployId: "dep-one", critical: ["BookingNight", "Booking", "Payment"], tasks: async () => { tasks++; } };

        const first = await runBoot(opts);
        assert.deepEqual(first, { ran: true, marker: "boot:dep-one" });
        assert.equal(await uniqueNightIndex(), true, "the one-booking-per-night index exists");
        assert.equal(tasks, 1);
        assert.ok(await JobLock.exists({ _id: "boot:dep-one", lastFinishedAt: { $exists: true } }));

        const second = await runBoot(opts);
        assert.deepEqual(second, { ran: false, marker: "boot:dep-one" });
        assert.equal(tasks, 1, "same deployment: nothing repeated");

        const next = await runBoot({ ...opts, deployId: "dep-two" });
        assert.equal(next.ran, true, "a new deployment runs it again");
        assert.equal(tasks, 2);
    });

    it("a failed startup is not recorded, so the next cold start tries again", async () => {
        const opts = { serverless: true, deployId: "dep-fail", critical: ["BookingNight"], tasks: async () => { throw new Error("db hiccup"); } };
        await assert.rejects(runBoot(opts), /db hiccup/);
        assert.equal(await JobLock.exists({ _id: "boot:dep-fail" }), null);
    });

    it("a long-running server runs it every start, with no record", async () => {
        let tasks = 0;
        const r1 = await runBoot({ serverless: false, deployId: "x", critical: ["BookingNight"], tasks: async () => { tasks++; } });
        const r2 = await runBoot({ serverless: false, deployId: "x", critical: ["BookingNight"], tasks: async () => { tasks++; } });
        assert.deepEqual([r1.ran, r2.ran, tasks], [true, true, 2]);
        assert.equal(await JobLock.exists({ _id: "boot:x" }), null);
    });
});

describe("headers", () => {
    it("pages carry a Server-Timing header with only timings", async () => {
        const r = await fetch(base + "/listings");
        const st = r.headers.get("server-timing") || "";
        assert.match(st, /(^|, )app;dur=\d+(\.\d+)?/);
        assert.doesNotMatch(st, /[a-z0-9._%+-]+@|token|secret/i);
    });

    it("versioned and vendor files may be cached for a year; others are not immutable", async () => {
        const html = await (await fetch(base + "/listings")).text();
        const css = (html.match(/\/css\/style\.css\?v=[\w-]+/) || [])[0];
        assert.ok(css, "page links the versioned stylesheet");
        const cc = async (p) => (await fetch(base + p)).headers.get("cache-control") || "";
        assert.match(await cc(css), /max-age=31536000.*immutable/);
        assert.match(await cc("/vendor/bootstrap-5.3.3/bootstrap.min.css"), /max-age=31536000.*immutable/);
        assert.doesNotMatch(await cc("/css/style.css"), /immutable/);
        assert.equal(await cc("/sw.js"), "no-cache");
    });
});
