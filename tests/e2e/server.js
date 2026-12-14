// Test server for the browser (end-to-end) tests. Playwright starts it (see playwright.config.js).
// It runs the real app against a throwaway local database and never talks to a real service:
// no SMTP (emails go to the console), no SMS, no Razorpay keys (the built-in test checkout is used),
// no Cloudinary, no Turnstile, and NODE_ENV=test turns off the breached-password lookup.
process.env.NODE_ENV = "test";
process.env.SESSION_STORE = "memory";
process.env.ADMIN_MFA = "off";
process.env.AUTH_RATE_LIMIT = "1000";
process.env.SESSION_SECRET = "e2e-secret";
process.env.MONGO_URL = process.env.MONGO_URL_TEST_E2E || "mongodb://127.0.0.1:27017/stayora_test_e2e";
process.env.REQUIRE_VERIFIED_EMAIL = "true";
process.env.REVIEW_POLICY = "stay";
process.env.SMTP_HOST = ""; process.env.SMTP_USER = ""; process.env.SMTP_PASS = ""; process.env.MAIL_FROM = "";
process.env.DATA_KEY = "e2e0".repeat(16);   // a fixed test key, never a real one
process.env.SMS_PROVIDER = "console";
process.env.CLOUDINARY_URL = "";
process.env.CLOUDINARY_CLOUD_NAME = "";
process.env.RAZORPAY_KEY_ID = "";
process.env.RAZORPAY_KEY_SECRET = "";
process.env.RAZORPAY_LIVE = "";
process.env.TURNSTILE_SITE_KEY = "";
process.env.TURNSTILE_SECRET_KEY = "";
process.env.GOOGLE_CLIENT_ID = ""; process.env.GOOGLE_CLIENT_SECRET = "";
process.env.GITHUB_CLIENT_ID = ""; process.env.GITHUB_CLIENT_SECRET = "";
process.env.BASE_URL = "";
process.env.SENTRY_DSN = "";
process.env.OPS_ALERT_EMAIL = "";
delete process.env.TRUST_PROXY;
delete process.env.VERCEL;

const PORT = Number(process.env.E2E_PORT) || 4317;
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(process.env.MONGO_URL) || !/_e2e$/.test(new URL(process.env.MONGO_URL).pathname)) {
    console.error("E2E tests run only on a local database whose name ends in _e2e.");
    process.exit(1);
}

const mongoose = require("mongoose");
const { app, main } = require("../../app.js");
const User = require("../../Models/user.js");
const Listing = require("../../Models/listing.js");

(async () => {
    // Start from an empty database every run, so tests don't depend on each other's leftovers
    await mongoose.connect(process.env.MONGO_URL);
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
    await main();
    // A host with one bookable listing. The host never logs in here; guests sign up through the browser.
    const host = await User.create({ username: "e2ehost", email: "e2ehost@example.com", emailVerified: true });
    await Listing.create({
        title: "Playwright Lake House", description: "A quiet lake house used by the browser tests.",
        price: 2500, location: "Udaipur", country: "India", owner: host._id,
    });
    app.listen(PORT, "127.0.0.1", () => console.log(`E2E server on http://127.0.0.1:${PORT}`));
})().catch((e) => { console.error("E2E server failed:", e); process.exit(1); });
