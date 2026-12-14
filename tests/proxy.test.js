// Vercel jaisa production setup: HTTPS proxy ke peeche, VERCEL=1, aur TRUST_PROXY set NAHI.
// Login cookie "secure" hai; proxy par bharosa na ho to Express use bhejta hi nahi aur koi login nahi kar pata.
// Run: npm run test:int (MongoDB chalu ho; database "stayora_test_proxy")
// node --test har file alag process mein chalata hai, isliye yahan ke env baaki tests ko nahi chhoote.
process.env.NODE_ENV = "production";
process.env.VERCEL = "1";
delete process.env.TRUST_PROXY;
process.env.SESSION_SECRET = "proxy-test-secret-0123456789abcdef";
process.env.MONGO_URL = process.env.MONGO_URL_TEST_PROXY || "mongodb://127.0.0.1:27017/stayora_test_proxy";
process.env.AUTH_RATE_LIMIT = "1000";
delete process.env.SESSION_STORE;
// Local .env ka asar nahi (aur koi asli email / SMS nahi)
process.env.SMTP_HOST = "";
process.env.SMS_PROVIDER = "console";
process.env.CLOUDINARY_URL = "";
// Production mode would ask haveibeenpwned.com about the signup password: no network calls in tests
process.env.HIBP_OFF = "true";
const realFetch = global.fetch;
global.fetch = (url, opts) => /^http:\/\/127\.0\.0\.1:/.test(String(url)) ? realFetch(url, opts)
  : Promise.reject(new Error("proxy.test.js: no network calls in tests (" + String(url).slice(0, 60) + ")"));

const { it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
// A slow database, every time: the session write made after the login (authAt, lsid) takes 300 ms. The answer to
// the signup must still wait for it, or the next page reads the session without authAt and is logged out
// (this once failed only now and then, on a busy CI machine).
const cm = require("connect-mongo");
const Store = [cm, cm.default, cm.MongoStore].find((c) => c && typeof c.create === "function");
const realSet = Store.prototype.set;
Store.prototype.set = function (sid, sess, cb) {
  if (sess && sess.lsid) return void setTimeout(() => realSet.call(this, sid, sess, cb), 300);
  return realSet.call(this, sid, sess, cb);
};
const { app, main } = require("../app.js");

let server, base;
before(async () => {
  await main();
  await mongoose.connection.dropDatabase();
  await new Promise((r) => { server = app.listen(0, r); });
  base = "http://127.0.0.1:" + server.address().port;
});
after(async () => {
  await mongoose.connection.dropDatabase();
  await new Promise((r) => server.close(r));
  await mongoose.disconnect();
  setImmediate(() => process.exit(0));   // session store ka apna DB connection band karo
});

it("on Vercel without TRUST_PROXY, signup sets a secure session cookie and the login sticks", async () => {
  const proxied = { "x-forwarded-proto": "https", "x-forwarded-for": "203.0.113.7", origin: base };
  const r = await fetch(base + "/signup", {
    method: "POST", redirect: "manual",
    headers: { ...proxied, "content-type": "application/x-www-form-urlencoded" },
    body: "username=vercelusr&email=vercel@example.com&password=Blue-Train-7pm!"
  });
  assert.equal(r.status, 302);
  const cookie = (r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get("set-cookie")]).find(c => /^sid=/.test(c || ""));   // (a "did" device cookie is set too)
  assert.ok(cookie, "a session cookie must be set");
  assert.match(cookie, /;\s*Secure/i);

  const p = await fetch(base + "/profile", { redirect: "manual", headers: { ...proxied, cookie: cookie.split(";")[0] } });
  assert.equal(p.status, 200, "still logged in on the next request");
});
