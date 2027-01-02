// Integration tests: real Express app + real MongoDB (test database).
// Run:  npm test      (MongoDB must be running; uses database "stayora_test", never your real data)
// Needs Node 20+.
process.env.NODE_ENV = "test";
process.env.SESSION_STORE = "memory";
process.env.ADMIN_MFA = "off";   // most admin tests log in with a password only; the admin 2-step tests turn it back on
process.env.AUTH_RATE_LIMIT = "1000";
process.env.SESSION_SECRET = "test-secret";
process.env.MONGO_URL = process.env.MONGO_URL_TEST || "mongodb://127.0.0.1:27017/stayora_test";
// Local .env tests par asar na kare (CI mein .env hota hi nahi): app ke asli defaults par test karo,
// aur kabhi asli email / SMS / Cloudinary upload mat karo. (dotenv pehle se set keys ko nahi badalta.)
process.env.REVIEW_POLICY = "stay";
process.env.REQUIRE_VERIFIED_EMAIL = "true";
process.env.SMTP_HOST = "";
process.env.SMS_PROVIDER = "console";
process.env.CLOUDINARY_URL = "";
process.env.CLOUDINARY_CLOUD_NAME = "";
delete process.env.ALLOW_UNOWNED_EDIT;
delete process.env.TRUST_PROXY;
delete process.env.VERCEL;

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { app, main } = require("../app.js");
const User = require("../Models/user.js");
const Listing = require("../Models/listing.js");
const Review = require("../Models/reviews.js");
const ContactMessage = require("../Models/contact.js");
const BookingNight = require("../Models/bookingNight.js");
const Booking = require("../Models/booking.js");
const pricing = require("../utils/pricing.js");
const fs = require("node:fs");

let server, base;

// Tiny HTTP client with its own cookie jar (one per "browser")
function client() {
  const jar = {};
  const req = async (method, path, form, headers = {}) => {
    const h = { cookie: Object.entries(jar).map(([k, v]) => k + "=" + v).join("; "), ...headers };
    let body;
    if (form instanceof FormData) body = form;
    else if (form) { h["content-type"] = "application/x-www-form-urlencoded"; body = new URLSearchParams(form); }
    const r = await fetch(base + path, { method, redirect: "manual", headers: h, body });
    (r.headers.getSetCookie ? r.headers.getSetCookie() : []).forEach((c) => {
      const [kv] = c.split(";"); const i = kv.indexOf("="); jar[kv.slice(0, i)] = kv.slice(i + 1);
    });
    return r;
  };
  return { get: (p, h) => req("GET", p, null, h), post: (p, f, h) => req("POST", p, f, h) };
}
const loc = (r) => r.headers.get("location");
// App mein listing/booking se pehle email verify karna zaroori hai (REQUIRE_VERIFIED_EMAIL). Tests mein email link
// click nahi ho sakta, isliye signup ke baad user ko seedha database mein verified mark karte hain.
// Har request par user DB se dobara load hota hai, isliye ye turant lagu ho jata hai.
const markVerified = (...usernames) => User.updateMany({ username: { $in: usernames } }, { emailVerified: true });
// Default REVIEW_POLICY=stay: review sirf wahi likh sakta hai jo wahan ruka ho. Test user ke liye ek poori ho chuki
// (confirmed, checkout beet chuka) booking seedha database mein banao.
let stayN = 0;
const giveCompletedStay = async (username, listingId) => {
  const u = await User.findOne({ username });
  const checkOut = pricing.todayIST(); checkOut.setUTCDate(checkOut.getUTCDate() - 1);
  const checkIn = new Date(checkOut); checkIn.setUTCDate(checkIn.getUTCDate() - 2);
  await Booking.create({
    code: "STY-TST" + String(++stayN).padStart(3, "0"), listing: listingId, guest: u._id, checkIn, checkOut, nights: 2, guests: 1,
    pricePerNight: 1000, subtotal: 2000, serviceFee: 0, taxRate: 0, tax: 0, total: 2000, status: "confirmed", paymentStatus: "paid"
  });
};

before(async () => {
  await main();
  await mongoose.connection.dropDatabase();
  await Promise.all([User.init(), Listing.init(), Review.init(), ContactMessage.init()]);
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = "http://127.0.0.1:" + server.address().port;
});

after(async () => {
  if (server) await new Promise((r) => server.close(r));
  await mongoose.connection.dropDatabase();
  await mongoose.connection.close();
});

describe("basics", () => {
  it("health check works", async () => {
    const r = await client().get("/healthz");
    assert.equal(r.status, 200);
  });
  it("unknown page gives 404 and a friendly page without stack trace", async () => {
    const r = await client().get("/no-such-page");
    const t = await r.text();
    assert.equal(r.status, 404);
    assert.ok(!t.includes("at Layer.handle") && !t.includes("node_modules"));
  });
  it("bad listing id gives 404, not 500", async () => {
    const r = await client().get("/listings/not-an-id");
    assert.equal(r.status, 404);
  });
  it("security headers are set and x-powered-by is hidden", async () => {
    const r = await client().get("/listings");
    assert.equal(r.headers.get("x-powered-by"), null);
    assert.ok(r.headers.get("x-content-type-options"));
  });
  it("all footer pages load", async () => {
    for (const p of ["help", "safety", "contact", "hosting", "community", "about", "careers", "news", "privacy", "terms"]) {
      const r = await client().get("/" + p);
      assert.equal(r.status, 200, p);
    }
  });
});

describe("authentication", () => {
  it("rejects a weak password", async () => {
    const r = await client().post("/signup", { username: "weakuser", email: "w@example.com", password: "short" });
    assert.ok(r.status >= 400 && r.status < 500);
    assert.equal(await User.countDocuments({ username: "weakuser" }), 0);
  });
  it("signs up, logs out, logs in; rejects wrong password; blocks duplicates", async () => {
    const c = client();
    let r = await c.post("/signup", { username: "alice", email: "alice@example.com", password: "Blue-Train-7pm!" });
    assert.equal(r.status, 302);
    // passwordHash select:false hai (normal query mein kabhi nahi aata), isliye maang ke padho
    const u = await User.findOne({ username: "alice" }).select("+passwordHash +hash +salt");
    assert.match(u.passwordHash, /^(argon2id|scrypt)\$\d\$/, "password must be stored as an Argon2id (or scrypt) hash");
    assert.ok(!u.passwordHash.includes("Blue-Train-7pm!") && !u.hash && !u.salt);
    await markVerified("alice");
    r = await c.post("/logout", {});
    assert.equal(r.status, 302);
    r = await c.post("/login", { username: "alice", password: "wrong-password1" });
    assert.equal(r.status, 401);
    r = await c.post("/login", { username: "alice", password: "Blue-Train-7pm!" });
    assert.equal(r.status, 302);
    r = await client().post("/signup", { username: "alice", email: "other@example.com", password: "Blue-Train-7pm!" });
    assert.equal(r.status, 409);
  });
  it("blocks cross-site POST requests", async () => {
    const r = await client().post("/login", { username: "alice", password: "Blue-Train-7pm!" }, { origin: "https://evil.example" });
    assert.equal(r.status, 403);
  });
  it("logged-out user is sent to login for protected pages", async () => {
    const r = await client().get("/listings/new");
    assert.equal(r.status, 302);
    assert.equal(loc(r), "/login");
  });
  it("changing the password logs out the user's other sessions, but not the current one", async () => {
    const laptop = client(), phone = client();
    await laptop.post("/signup", { username: "dave", email: "dave@example.com", password: "Blue-Train-7pm!" });
    await phone.post("/login", { username: "dave", password: "Blue-Train-7pm!" });
    assert.equal((await phone.get("/profile")).status, 200);

    const r = await laptop.post("/profile/password", { current: "Blue-Train-7pm!", password: "Green-Boat-9am!", confirm: "Green-Boat-9am!" });
    assert.equal(r.status, 302);
    assert.equal((await laptop.get("/profile")).status, 200, "the session that changed the password stays logged in");

    const old = await phone.get("/profile");
    assert.equal(old.status, 302, "the other session must be logged out");
    assert.equal(loc(old), "/login");
    assert.equal((await phone.post("/login", { username: "dave", password: "Green-Boat-9am!" })).status, 302);
    assert.equal((await phone.get("/profile")).status, 200, "logging in again with the new password works");
  });
});

describe("listings, ownership, reviews, cascade delete", () => {
  const alice = client(), bob = client(), carol = client(), anon = client();
  let lid, bobReviewId;

  it("owner creates a listing", async () => {
    await alice.post("/login", { username: "alice", password: "Blue-Train-7pm!" });
    await bob.post("/signup", { username: "bob", email: "bob@example.com", password: "Blue-Train-7pm!" });
    await markVerified("bob");
    const r = await alice.post("/listings", {
      "listing[title]": "Sea Villa", "listing[description]": "Nice view of the sea",
      "listing[price]": "5000", "listing[location]": "Goa", "listing[country]": "India",
    });
    assert.equal(r.status, 302);
    const l = await Listing.findOne({ title: "Sea Villa" });
    assert.ok(l);
    if (l.approval === "pending") await Listing.updateOne({ _id: l._id }, { approval: "approved" });   // admin approval is tested in features.test.js
    lid = String(l._id);
    assert.equal(String(l.owner), String((await User.findOne({ username: "alice" }))._id));
  });

  it("only the owner can edit or delete", async () => {
    assert.equal((await bob.get(`/listings/${lid}/edit`)).status, 403);
    assert.equal((await bob.post(`/listings/${lid}?_method=PUT`, { "listing[title]": "hacked" })).status, 403);
    assert.equal((await bob.post(`/listings/${lid}?_method=DELETE`, {})).status, 403);
    assert.ok(await Listing.findById(lid));
  });

  it("empty or logged-out reviews are rejected", async () => {
    assert.equal((await anon.post(`/listings/${lid}/reviews`, { "review[rating]": "5", "review[comment]": "Great place to stay!" })).status, 302);
    assert.equal((await bob.post(`/listings/${lid}/reviews`, { "review[rating]": "", "review[comment]": "" })).status, 400);
    assert.equal(await Review.countDocuments({ listing: lid }), 0);
  });

  it("only guests who stayed can review (default policy)", async () => {
    const r = await bob.post(`/listings/${lid}/reviews`, { "review[rating]": "5", "review[comment]": "Never been there but great!" });
    assert.equal(r.status, 403);
    assert.equal(await Review.countDocuments({ listing: lid }), 0);
  });

  it("a user can review once, and the author is taken from the session", async () => {
    await giveCompletedStay("bob", lid);
    let r = await bob.post(`/listings/${lid}/reviews`, { "review[rating]": "5", "review[comment]": "Great place to stay!", "review[name]": "Fake", "review[author]": "x" });
    assert.equal(r.status, 302);
    const rv = await Review.findOne({ listing: lid });
    assert.equal(rv.name, "bob");
    bobReviewId = String(rv._id);
    r = await bob.post(`/listings/${lid}/reviews`, { "review[rating]": "4", "review[comment]": "Trying to review twice" });
    assert.equal(r.status, 409);
    assert.equal(await Review.countDocuments({ listing: lid }), 1);
  });

  it("review text is escaped (no XSS)", async () => {
    // Owner (alice) apni listing review nahi kar sakti, isliye teesra user. Review sach mein save hona chahiye,
    // warna script page par dikhega hi nahi aur test bina kuch check kiye pass ho jayega.
    await carol.post("/signup", { username: "carol", email: "carol@example.com", password: "Blue-Train-7pm!" });
    await giveCompletedStay("carol", lid);
    const r = await carol.post(`/listings/${lid}/reviews`, { "review[rating]": "3", "review[comment]": "<script>alert(1)</script> hello there" });
    assert.equal(r.status, 302);
    assert.equal(await Review.countDocuments({ listing: lid, comment: /hello there/ }), 1);
    const t = await (await anon.get(`/listings/${lid}`)).text();
    assert.ok(t.includes("hello there"), "review should be on the page");
    assert.ok(!t.includes("<script>alert(1)</script>"));
  });

  it("only the author can delete a review", async () => {
    assert.equal((await alice.post(`/listings/${lid}/reviews/${bobReviewId}?_method=DELETE`, {})).status, 403);
    assert.ok(await Review.findById(bobReviewId));
    assert.equal((await bob.post(`/listings/${lid}/reviews/${bobReviewId}?_method=DELETE`, {})).status, 302);
    assert.equal(await Review.findById(bobReviewId), null);
    const l = await Listing.findById(lid);
    assert.ok(!l.reviews.map(String).includes(bobReviewId));
  });

  it("deleting a listing deletes all its reviews (cascade)", async () => {
    assert.ok((await Review.countDocuments({ listing: lid })) >= 1);
    const r = await alice.post(`/listings/${lid}?_method=DELETE`, {});
    assert.equal(r.status, 302);
    assert.equal(await Listing.findById(lid), null);
    assert.equal(await Review.countDocuments({ listing: lid }), 0);
  });
});

describe("one site address on Vercel production", () => {
  it("pages on another address go to BASE_URL; forms, cron and previews are left alone", async () => {
    const c = client();
    process.env.VERCEL_ENV = "production"; process.env.BASE_URL = "https://stayora-two.vercel.app";
    try {
      // the test server's address (127.0.0.1) is "another address" here
      let r = await c.get("/login?next=%2Fprofile");
      assert.equal(r.status, 302);
      assert.equal(loc(r), "https://stayora-two.vercel.app/login?next=%2Fprofile");
      assert.equal(loc(await c.get("//evil.example/x")).startsWith("https://stayora-two.vercel.app/"), true, "never leaves the site");
      assert.notEqual((await c.post("/contact", { name: "", email: "bad", topic: "x", message: "hi" })).status, 302, "POST is not redirected");
      assert.notEqual(loc(await c.get("/internal/cron")) || "", "https://stayora-two.vercel.app/internal/cron");
      process.env.VERCEL_ENV = "preview";
      assert.equal((await c.get("/login")).status, 200, "preview deployments keep their own address");
    } finally { delete process.env.VERCEL_ENV; delete process.env.BASE_URL; }
  });
});

describe("contact form", () => {
  it("rejects invalid input, saves valid input, ignores bots", async () => {
    const c = client();
    let r = await c.post("/contact", { name: "", email: "bad", topic: "x", message: "hi" });
    assert.equal(r.status, 400);
    assert.equal(await ContactMessage.countDocuments(), 0);
    r = await c.post("/contact", { name: "Test", email: "t@example.com", topic: "support", message: "I need some help please" });
    assert.equal(r.status, 302);
    assert.equal(await ContactMessage.countDocuments(), 1);
    r = await c.post("/contact", { name: "Bot", email: "b@example.com", topic: "support", message: "spam spam spam spam", website: "http://spam.example" });
    assert.equal(r.status, 302);
    assert.equal(await ContactMessage.countDocuments(), 1);
  });
});

describe("search, photos and wishlist", () => {
  const owner = client(), guest = client(), anon = client();
  const JSON_HDR = { "x-requested-with": "fetch", accept: "application/json" };
  const jpeg = () => new Blob([Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(300, 7)])], { type: "image/jpeg" });
  const fields = (extra = {}) => {
    const f = new FormData();
    const d = { title: "Hill Cottage", description: "Quiet cottage in the hills", price: "3200", location: "Manali", country: "India", category: "mountain", guests: "3", ...extra };
    Object.entries(d).forEach(([k, v]) => f.append("listing[" + k + "]", v));
    return f;
  };
  let lid, photo;

  it("creates a listing with a photo, category and amenities", async () => {
    await owner.post("/signup", { username: "host1", email: "host1@example.com", password: "Blue-Train-7pm!" });
    await guest.post("/signup", { username: "guest1", email: "guest1@example.com", password: "Blue-Train-7pm!" });
    await markVerified("host1", "guest1");
    const f = fields();
    f.append("listing[amenities][]", "wifi");
    f.append("listing[amenities][]", "pool");
    f.append("photos", jpeg(), "a.jpg");
    const r = await owner.post("/listings", f);
    assert.equal(r.status, 302);
    const l = await Listing.findOne({ title: "Hill Cottage" });
    assert.ok(l);
    assert.equal(l.approval, "pending", "a host's new listing waits for an admin");
    await Listing.updateOne({ _id: l._id }, { approval: "approved" });
    lid = String(l._id);
    assert.equal(l.images.length, 1);
    photo = l.images[0].url;
    assert.equal(l.images[0].category, "other");
    assert.equal(l.image, photo, "the old single-image field mirrors the cover");
    assert.ok(fs.existsSync("public" + photo), "photo file should exist");
    assert.deepEqual(l.amenities, ["wifi", "pool"]);
    assert.equal(l.category, "mountain");
  });

  it("rejects a fake image (wrong bytes) and a non-image file", async () => {
    let f = fields({ title: "Fake Photo Place" });
    f.append("photos", new Blob(["not an image"], { type: "image/jpeg" }), "fake.jpg");
    assert.equal((await owner.post("/listings", f)).status, 400);
    f = fields({ title: "Script Place" });
    f.append("photos", new Blob(["<?php ?>"], { type: "application/x-php" }), "x.php");
    assert.equal((await owner.post("/listings", f)).status, 400);
    assert.equal(await Listing.countDocuments({ title: { $in: ["Fake Photo Place", "Script Place"] } }), 0);
  });

  it("search, category and price filters work and junk parameters do not crash", async () => {
    const find = async (qs) => (await (await anon.get("/listings" + qs)).text());
    assert.ok((await find("?q=manali")).includes("Hill Cottage"));
    assert.ok((await find("?category=mountain")).includes("Hill Cottage"));
    assert.ok(!(await find("?category=beach")).includes("Hill Cottage"));
    assert.ok(!(await find("?min=5000")).includes("Hill Cottage"));
    assert.ok((await find("?max=4000&guests=2")).includes("Hill Cottage"));
    assert.equal((await anon.get("/listings?q[$ne]=x&min=abc&page=-3&sort=evil")).status, 200);
  });

  it("home page loads", async () => {
    const r = await anon.get("/");
    assert.equal(r.status, 200);
    assert.ok((await r.text()).includes("Find your place."));
  });

  it("host dashboard: payment holds don't count as occupancy, and blocking works over an expired hold", async () => {
    const day = (n) => { const d = pricing.todayIST(); d.setUTCDate(d.getUTCDate() + n); return d; };
    // Kisi guest ka 15 minute ka hold (abhi chal raha hai) aur ek hold jo khatam ho chuka par TTL ne abhi nahi hataya
    await BookingNight.create({ listing: lid, night: day(5), booking: new mongoose.Types.ObjectId(), expireAt: new Date(Date.now() + 10 * 60000) });
    await BookingNight.create({ listing: lid, night: day(3), booking: new mongoose.Types.ObjectId(), expireAt: new Date(Date.now() - 60000) });

    const html = await (await owner.get("/host")).text();
    assert.match(html, /Occupancy \(30d\)<\/span><b>0%<\/b>/, "an unpaid hold is not occupancy");

    const iso = pricing.toISO(day(3));
    assert.equal((await owner.post(`/host/listings/${lid}/block`, { from: iso, to: iso })).status, 302);
    const n = await BookingNight.findOne({ listing: lid, night: day(3) }).lean();
    assert.ok(n && n.blocked === true && !n.expireAt, "the night should now be blocked by the host");
    await BookingNight.deleteMany({ listing: lid });
  });

  it("photo gallery: category per photo, order, photo links, and bad input", async () => {
    const LINK = "https://images.unsplash.com/photo-1505693416388-ac5ce068fe85?w=800";
    const put = (f) => owner.post(`/listings/${lid}?_method=PUT`, f);
    // Uploaded photo becomes "bedroom", and a photo link is added after it
    let f = fields(); f.append("imageOrder[]", photo); f.append("imageCategory[]", "bedroom"); f.set("listing[image]", LINK);
    assert.equal((await put(f)).status, 302);
    let l = await Listing.findById(lid).lean();
    assert.deepEqual(l.images.map(p => [p.url, p.category]), [[photo, "bedroom"], [LINK, "other"]]);
    // Reorder (link photo becomes the cover) and change both categories; the same link again is not added twice
    f = fields(); f.append("imageOrder[]", LINK); f.append("imageCategory[]", "view"); f.append("imageOrder[]", photo); f.append("imageCategory[]", "bedroom"); f.set("listing[image]", LINK);
    assert.equal((await put(f)).status, 302);
    l = await Listing.findById(lid).lean();
    assert.deepEqual(l.images.map(p => [p.url, p.category]), [[LINK, "view"], [photo, "bedroom"]]);
    assert.equal(l.image, LINK);
    // The edit page lists both photos with their category picked, and the link box is empty
    const edit = await (await owner.get(`/listings/${lid}/edit`)).text();
    assert.equal((edit.match(/name="imageCategory\[\]"/g) || []).length, 2);
    assert.match(edit, /<option value="view" selected>View<\/option>/);
    assert.match(edit, /<option value="bedroom" selected>Bedroom<\/option>/);
    assert.match(edit, /id="lfUrl" name="listing\[image\]" type="url" maxlength="500" value=""/);
    // Saving without photo fields keeps every photo
    assert.equal((await put(fields())).status, 302);
    assert.equal((await Listing.findById(lid).lean()).images.length, 2);
    // Bad category, javascript: link, and a link that isn't a URL are refused; nothing changes
    f = fields(); f.append("imageOrder[]", LINK); f.append("imageCategory[]", "swimming");
    assert.equal((await put(f)).status, 400);
    assert.equal((await put(fields({ image: "javascript:alert(1)" }))).status, 400);
    assert.equal((await Listing.findById(lid).lean()).images.length, 2);
  });

  it("cards show a photo carousel and the listing page shows the whole gallery", async () => {
    const html = await (await anon.get("/listings?q=manali")).text();
    const card = html.slice(html.indexOf('<article class="lc">'), html.indexOf("</article>"));
    assert.match(card, /class="lc-media lc-multi"/);
    assert.match(card, /lc-prev[^>]*hidden/, "no 'previous' arrow on the first photo");
    assert.match(card, /class="lc-nav lc-next"/);
    assert.match(card, /<b>1<\/b> \/ 2/);
    assert.equal((card.match(/class="lc-slide"/g) || []).length, 2);
    assert.match(card, /data-src="/, "the second photo waits until it is needed");
    const link = card.slice(card.indexOf('class="lc-track"'), card.indexOf("</a>"));
    assert.ok(link.includes("lc-slide") && !link.includes("lc-nav"), "arrows are not inside the link");
    const page = await (await anon.get("/listings/" + lid)).text();
    assert.match(page, /sy-hero sy-hero-n2/);
    assert.equal((page.match(/class="sy-hero-cell"/g) || []).length, 2);
    assert.match(page, /Show all 2 photos/);
    assert.match(page, /data-photos="[^"]*View[^"]*Bedroom/);
  });

  it("listings saved before galleries (photo links as plain text, or only one image) still work", async () => {
    // Old shape straight in the database: images as plain links
    await Listing.collection.updateOne({ _id: new mongoose.Types.ObjectId(lid) }, { $set: { images: [photo, "https://example.com/old.jpg"] } });
    let l = await Listing.findById(lid);
    assert.deepEqual(l.images.map(p => p.url), [photo, "https://example.com/old.jpg"], "read as photos, not dropped");
    assert.equal((await anon.get("/listings/" + lid)).status, 200);
    assert.match(await (await anon.get("/listings?q=manali")).text(), /example\.com\/old\.jpg/);
    // Saving keeps both, now in the new shape
    assert.equal((await owner.post(`/listings/${lid}?_method=PUT`, fields())).status, 302);
    let raw = await Listing.collection.findOne({ _id: new mongoose.Types.ObjectId(lid) });
    assert.deepEqual(raw.images.map(p => typeof p === "object" && p.url), [photo, "https://example.com/old.jpg"]);
    // The start-up migration converts old rows too
    await Listing.collection.updateOne({ _id: raw._id }, { $set: { images: [photo] } });
    await require("../app.js").migratePhotos();
    raw = await Listing.collection.findOne({ _id: raw._id });
    assert.deepEqual(raw.images, [{ url: photo, category: "other" }]);
    // Very old listing: no images list, only `image`
    await Listing.collection.updateOne({ _id: raw._id }, { $set: { images: [], image: "https://example.com/only.jpg" } });
    assert.match(await (await anon.get("/listings/" + lid)).text(), /example\.com\/only\.jpg/);
    // put the uploaded photo back for the delete test below
    await Listing.collection.updateOne({ _id: raw._id }, { $set: { images: [{ url: photo, category: "bedroom" }], image: photo } });
  });

  it("demo listings get their checked photo gallery once; a host's own photos are never replaced", async () => {
    const { applyDemoGalleries, GALLERIES } = require("../init/galleries.js");
    const [key, photos] = GALLERIES.find(([, p]) => p.some(([, c]) => c === "pool"));
    const seedUrl = `https://images.unsplash.com/${key}?ixlib=rb-4.0.3&w=800`;
    const base = { description: "Demo listing for the gallery test", price: 1000, location: "Testville", country: "India", amenities: ["wifi"] };
    const { insertedIds } = await Listing.collection.insertMany([
      { ...base, title: "Demo Gallery A", image: seedUrl, images: [] },
      { ...base, title: "Demo Gallery B", image: { filename: "listingimage", url: seedUrl } },
      { ...base, title: "Host Photos C", image: seedUrl, images: [{ url: "/uploads/host-own.jpg", category: "bedroom" }] }
    ]);
    assert.equal(await applyDemoGalleries(Listing), 2);
    const [a, b, c] = await Promise.all(Object.values(insertedIds).map(id => Listing.findById(id).lean()));
    assert.equal(a.images.length, photos.length);
    assert.equal(a.image, a.images[0].url, "new cover");
    assert.deepEqual(a.images[0], { url: a.images[0].url, category: photos[0][1], credit: "Unsplash", creditUrl: "https://unsplash.com/license" });
    assert.ok(a.amenities.includes("pool") && a.amenities.includes("wifi"), "pool photo means the pool amenity is listed too");
    assert.equal(b.images.length, photos.length, "old {url} image shape is matched too");
    assert.deepEqual(c.images, [{ url: "/uploads/host-own.jpg", category: "bedroom" }], "host photos untouched");
    assert.equal(await applyDemoGalleries(Listing), 0, "running again changes nothing");
    await Listing.deleteMany({ _id: { $in: Object.values(insertedIds) } });
  });

  it("wishlist: needs login, toggles on and off, rejects bad ids", async () => {
    assert.equal(loc(await anon.post("/wishlist/" + lid, {})), "/login");
    let r = await guest.post("/wishlist/" + lid, {}, JSON_HDR);
    let j = await r.json();
    assert.equal(r.status, 200);
    assert.equal(j.wished, true);
    assert.ok((await (await guest.get("/wishlist")).text()).includes("Hill Cottage"));
    r = await guest.post("/wishlist/" + lid, {}, JSON_HDR);
    j = await r.json();
    assert.equal(j.wished, false);
    assert.equal((await guest.post("/wishlist/not-an-id", {}, JSON_HDR)).status, 404);
  });

  it("deleting the listing removes its photo file and its wishlist entries", async () => {
    await guest.post("/wishlist/" + lid, {}, JSON_HDR);
    assert.equal((await owner.post(`/listings/${lid}?_method=DELETE`, {})).status, 302);
    assert.equal(fs.existsSync("public" + photo), false);
    const u = await User.findOne({ username: "guest1" });
    assert.equal(u.wishlist.length, 0);
  });
});
describe("suspended hosts, wishlist double-click, unowned listings", () => {
  const admin = client(), host = client(), guest = client();
  let lid, hostId;
  const listingData = { title: "Quiet Pine Cabin", description: "A small cabin among the pines", price: 2500, location: "Shimla", country: "India", guests: 2 };

  it("a suspended host's listing is hidden and can't be booked; unsuspending brings it back", async () => {
    await admin.post("/signup", { username: "admin1", email: "admin1@example.com", password: "Blue-Train-7pm!" });
    await host.post("/signup", { username: "host2", email: "host2@example.com", password: "Blue-Train-7pm!" });
    await guest.post("/signup", { username: "guest2", email: "guest2@example.com", password: "Blue-Train-7pm!" });
    await markVerified("admin1", "host2", "guest2");
    await User.updateOne({ username: "admin1" }, { role: "admin" });
    hostId = (await User.findOne({ username: "host2" }))._id;
    lid = String((await Listing.create({ ...listingData, owner: hostId }))._id);

    const visible = async () => ({
      search: (await (await guest.get("/listings?q=Pine+Cabin")).text()).includes("Quiet Pine Cabin"),
      suggest: JSON.stringify(await (await guest.get("/api/suggest?q=Pine+Cab", { accept: "application/json" })).json()).includes("Quiet Pine Cabin")
    });
    assert.deepEqual(await visible(), { search: true, suggest: true });

    assert.equal((await admin.post(`/admin/users/${hostId}/toggle`, {})).status, 302);
    assert.equal((await Listing.findById(lid)).ownerSuspended, true);
    assert.deepEqual(await visible(), { search: false, suggest: false }, "hidden from search and suggestions");

    const page = await (await guest.get(`/listings/${lid}`)).text();
    assert.ok(page.includes("isn&#39;t taking bookings right now"), "listing page says it's not taking bookings");
    const day = (n) => { const d = pricing.todayIST(); d.setUTCDate(d.getUTCDate() + n); return pricing.toISO(d); };
    const r = await guest.post(`/listings/${lid}/book`, { checkIn: day(20), checkOut: day(22), guests: "2" });
    assert.equal(r.status, 302);
    assert.equal(loc(r), `/listings/${lid}`, "sent back to the listing, not to checkout");
    assert.equal(await Booking.countDocuments({ listing: lid }), 0, "no booking was created");

    assert.equal((await admin.post(`/admin/users/${hostId}/toggle`, {})).status, 302);
    assert.equal((await Listing.findById(lid)).ownerSuspended, false);
    assert.deepEqual(await visible(), { search: true, suggest: true });
  });

  it("double-clicking the wishlist heart never reports a full wishlist", async () => {
    const hdr = { "x-requested-with": "fetch", accept: "application/json" };
    for (let i = 0; i < 5; i++) {
      await User.updateOne({ username: "guest2" }, { $set: { wishlist: [] } });
      const res = await Promise.all([guest.post(`/wishlist/${lid}`, {}, hdr), guest.post(`/wishlist/${lid}`, {}, hdr)]);
      for (const x of res) {
        const j = await x.json();
        assert.notEqual(x.status, 409, `round ${i}: ${j.message}`);
        assert.ok(!j.message || !/full/i.test(j.message), `round ${i}: said the wishlist is full`);
      }
    }
  });

  it("a listing with no owner can't be edited or deleted by a random user (unless ALLOW_UNOWNED_EDIT=true in dev)", async () => {
    const orphan = await Listing.create({ ...listingData, title: "Ownerless Old Seed" });
    const del = await guest.post(`/listings/${orphan._id}?_method=DELETE`, {});
    assert.equal(del.status, 403);
    assert.ok(await Listing.findById(orphan._id), "the listing must still exist");
    await Listing.deleteOne({ _id: orphan._id });
  });

  it("a demo listing (no owner) is shown but can't be booked", async () => {
    const demo = await Listing.create({ ...listingData, title: "Seaside Demo Villa" });
    const day = (n) => { const d = pricing.todayIST(); d.setUTCDate(d.getUTCDate() + n); return pricing.toISO(d); };

    assert.ok((await (await guest.get("/listings?q=Seaside+Demo")).text()).includes("Seaside Demo Villa"), "still listed in search");
    assert.ok((await (await guest.get(`/listings/${demo._id}`)).text()).includes("demo listing and can&#39;t be booked"));
    const q = await (await guest.get(`/listings/${demo._id}/quote?checkIn=${day(10)}&checkOut=${day(12)}&guests=1`)).json();
    assert.equal(q.ok, false);

    const r = await guest.post(`/listings/${demo._id}/book`, { checkIn: day(10), checkOut: day(12), guests: "1" });
    assert.equal(r.status, 302);
    assert.equal(loc(r), `/listings/${demo._id}`, "sent back to the listing, not to checkout");
    assert.equal(await Booking.countDocuments({ listing: demo._id }), 0);
    assert.equal(await BookingNight.countDocuments({ listing: demo._id }), 0, "no dates held");
    await Listing.deleteOne({ _id: demo._id });
  });

  it("a listing price of ₹0 is rejected", async () => {
    const f = new FormData();
    Object.entries({ title: "Free Room", description: "A room that costs nothing", price: "0", location: "Pune", country: "India" })
      .forEach(([k, v]) => f.append("listing[" + k + "]", v));
    const r = await host.post("/listings", f);
    assert.equal(r.status, 400);
    assert.ok((await r.text()).includes("at least ₹1"));
    assert.equal(await Listing.countDocuments({ title: "Free Room" }), 0);
  });
});

describe("earnings after cancellations", () => {
  const host = client(), admin = client();
  let n = 0;
  const money = (html, re) => { const m = re.exec(html); assert.ok(m, "figure not found on the page"); return Number(m[1].replace(/,/g, "")); };
  const gmvOf = async () => { const h = await (await admin.get("/admin")).text(); return { gmv: money(h, /GMV \/ fees<\/span><b>₹([\d,]+)<\/b>/), fees: money(h, /<small>fees ₹([\d,]+)<\/small>/) }; };

  it("host earnings and admin GMV include money kept from late guest cancellations, and nothing refunded", async () => {
    await host.post("/signup", { username: "host3", email: "host3@example.com", password: "Blue-Train-7pm!" });
    await admin.post("/signup", { username: "admin3", email: "admin3@example.com", password: "Blue-Train-7pm!" });
    await markVerified("host3", "admin3");
    await User.updateOne({ username: "admin3" }, { role: "admin" });
    const h = await User.findOne({ username: "host3" });
    const guestId = new mongoose.Types.ObjectId();
    const l = await Listing.create({ title: "Earnings Test Flat", description: "Flat used for the earnings test", price: 2000, location: "Agra", country: "India", owner: h._id });
    const before = await gmvOf();

    // total = subtotal + 8% fee + 5% GST
    const mk = (subtotal, extra) => Booking.create({
      code: "STY-ERN" + String(++n).padStart(3, "0"), listing: l._id, guest: guestId, host: h._id,
      checkIn: new Date("2030-03-01"), checkOut: new Date("2030-03-03"), nights: 2, guests: 1,
      pricePerNight: subtotal / 2, subtotal, serviceFee: Math.round(subtotal * 0.08), taxRate: 0.05, tax: Math.round(subtotal * 0.05), total: subtotal + Math.round(subtotal * 0.08) + Math.round(subtotal * 0.05), ...extra
    });
    const cancel = (byRole, refundPercent, refundAmount) => ({ at: new Date(), byRole, refundPercent, refundAmount });
    await mk(10000, { status: "confirmed", paymentStatus: "paid" });                                                         // host 10,000 | kept 11,300, fee 800
    await mk(6000, { status: "cancelled", paymentStatus: "paid", cancel: cancel("guest", 0, 0) });                           // late, no refund: host 6,000 | kept 6,780, fee 480
    await mk(4000, { status: "cancelled", paymentStatus: "partially_refunded", cancel: cancel("guest", 50, 2100) });         // 50% of 4,200 back: host 2,000 | kept 2,420, fee 320
    await mk(3000, { status: "cancelled", paymentStatus: "refunded", cancel: cancel("host", 100, 3390) });                   // host cancelled, full refund: 0
    await mk(5000, { status: "cancelled", paymentStatus: "unpaid", cancel: cancel("guest", 0, 0) });                         // never paid: 0
    await mk(7000, { status: "cancelled", paymentStatus: "refunded", cancel: cancel("guest", 0, 0) });                       // paid after cancel, auto-refunded: 0

    const dash = await (await host.get("/host")).text();
    assert.equal(money(dash, /Total earned<\/span><b>₹([\d,]+)<\/b>/), 18000, "10,000 + 6,000 + 2,000");

    const after = await gmvOf();
    assert.equal(after.gmv - before.gmv, 11300 + 6780 + 2420, "GMV counts what the platform kept");
    assert.equal(after.fees - before.fees, 800 + 480 + 320, "fees count only fees that weren't refunded");
  });
});

describe("booking widget, JSON errors, help pages", () => {
  const guest = client(), anon = client();
  let lid, demoId;
  const data = { description: "A bright flat near the beach", price: 3000, location: "Goa", country: "India", guests: 2 };

  before(async () => {
    await guest.post("/signup", { username: "fresh1", email: "fresh1@example.com", password: "Blue-Train-7pm!" });
    await User.create({ username: "hostw", email: "hostw@example.com", emailVerified: true });
    const hostId = (await User.findOne({ username: "hostw" }))._id;
    lid = String((await Listing.create({ ...data, title: "Widget Beach Flat", owner: hostId }))._id);
    demoId = String((await Listing.create({ ...data, title: "Widget Demo Flat" }))._id);
  });

  it("an unverified user is told to verify email before booking, not after pressing Reserve", async () => {
    let page = await (await guest.get(`/listings/${lid}`)).text();
    assert.ok(page.includes('data-verify="1"'), "widget knows the user must verify");
    assert.ok(page.includes("Verify your email to book."), "note shown before the form");
    assert.ok(page.includes("/js/booking.js"), "dates and price can still be checked");
    await markVerified("fresh1");
    page = await (await guest.get(`/listings/${lid}`)).text();
    assert.ok(page.includes('data-verify="0"'));
    assert.ok(!page.includes("Verify your email to book."));
  });

  it("a listing that can't be booked doesn't load the booking script (it used to crash)", async () => {
    const page = await (await guest.get(`/listings/${demoId}`)).text();
    assert.ok(page.includes("demo listing and can&#39;t be booked"));
    assert.ok(!page.includes("/js/booking.js"));
    assert.ok(!page.includes('id="bwForm"'));
  });

  it("a logged-out fetch gets a 401 JSON answer with a login link, not an HTML redirect", async () => {
    const hdr = { "x-requested-with": "fetch", accept: "application/json" };
    const r = await anon.post(`/wishlist/${lid}`, {}, hdr);
    assert.equal(r.status, 401);
    const j = await r.json();
    assert.equal(j.ok, false);
    assert.equal(j.login, "/login");
    assert.equal(loc(await anon.post(`/wishlist/${lid}`, {})), "/login", "normal form posts still redirect");
  });

  it("errors on fetch requests come back as JSON; pages still get the HTML error page", async () => {
    const r = await guest.get("/listings/000000000000000000000000", { "x-requested-with": "fetch" });
    assert.equal(r.status, 404);
    assert.match(r.headers.get("content-type"), /json/);
    assert.equal((await r.json()).ok, false);
    const h = await guest.get("/listings/000000000000000000000000");
    assert.equal(h.status, 404);
    assert.match(h.headers.get("content-type"), /html/);
  });

  it("help, privacy and terms describe bookings with the real rules", async () => {
    const help = await (await guest.get("/help")).text();
    for (const s of ["How do I book a stay?", "Where is my ticket?", "Forgot password", `${Math.round(pricing.RULES.SERVICE_FEE_RATE * 100)}% service fee`])
      assert.ok(help.includes(s), "help mentions: " + s);
    assert.ok(!help.includes("on our roadmap"), "no outdated password-reset answer");
    assert.ok((await (await guest.get("/privacy")).text()).includes("last 4 digits"));
    assert.ok((await (await guest.get("/terms")).text()).includes("Bookings and payments"));
  });

  it("legal pages don't call the site a learning project; footer name and support email come from settings", async () => {
    for (const p of ["/terms", "/privacy", "/refund-policy", "/contact"]) {
      const html = await (await fetch(base + p)).text();
      assert.ok(!/learning project|not a legal contract|Private Limited|stayora\.example/i.test(html), p + " has no demo wording");
      assert.ok(html.includes(`&copy; ${new Date(Date.now() + 330 * 60000).getUTCFullYear()} Stayora<`), p + " footer uses the default name");
    }
    const contact = await (await fetch(base + "/contact")).text();
    assert.ok(contact.includes("Use the form below"), "no made-up email: the contact form is offered instead");
    // With the settings, the real email is shown (checked in a fresh process: the setting is read at start-up)
    const { execFileSync } = require("child_process");
    const probe = "const ejs=require('ejs'),path=require('path');const r=require('./routes/pages.js');" +
      "const layer=r.stack.find(l=>l.route&&l.route.path==='/contact');const res={status(){return this},render(v,o){console.log(JSON.stringify(o.page.blocks[0].items[0]))}};layer.route.stack[0].handle({},res)";
    const card = JSON.parse(execFileSync(process.execPath, ["-e", probe], { env: { ...process.env, STAYORA_SUPPORT_EMAIL: "help@example.com" } }).toString().trim().split("\n").at(-1));
    assert.equal(card.href, "mailto:help@example.com");
    const bad = JSON.parse(execFileSync(process.execPath, ["-e", probe], { env: { ...process.env, STAYORA_SUPPORT_EMAIL: "not an email" } }).toString().trim().split("\n").at(-1));
    assert.equal(bad.href, "#pgContact", "a broken setting falls back to the form");
  });

  it("PDF tickets and invoices only carry a test notice for test payments", async () => {
    const { buildSlip, buildInvoice } = require("../utils/pdf.js");
    const zlib = require("zlib");
    const textOf = (buf) => {   // pdfkit compresses page streams: inflate each one and join the text
      const s = buf.toString("latin1"); let out = "", i = 0;
      while ((i = s.indexOf(">>\nstream\n", i)) !== -1) {
        const start = i + 10, e = s.indexOf("\nendstream", start);
        if (e === -1) break;
        try { out += zlib.inflateSync(Buffer.from(s.slice(start, e), "latin1")).toString("latin1"); } catch (x) { }
        i = e + 10;
      }
      // Text is written as [<hex> kerning <hex> ...] TJ: join the hex pieces of each line back into words
      return (out.match(/\[[^\]]*\] TJ/g) || []).map(tj => (tj.match(/<([0-9a-f]+)>/gi) || []).map(h => Buffer.from(h.slice(1, -1), "hex").toString("latin1")).join("")).join("\n");
    };
    const b = { code: "STY-PDF001", checkIn: new Date(), checkOut: new Date(Date.now() + 86400000), nights: 1, guests: 1, subtotal: 1000, tax: 50, serviceFee: 80, total: 1130, taxRate: 0.05,
      status: "confirmed", paymentStatus: "paid", guestName: "Test Guest", snapshot: { title: "Room", location: "Pune", country: "India" }, createdAt: new Date() };
    for (const build of [buildSlip, buildInvoice]) {
      const test = textOf(await build(b, { test: true, method: "card", amount: 1130 }, { baseUrl: "http://x" }));
      const real = textOf(await build(b, { test: false, method: "card", amount: 1130 }, { baseUrl: "http://x" }));
      assert.ok(/Test mode/.test(test), build.name + ": test payment is marked");
      assert.ok(!/Test mode|learning project/.test(real), build.name + ": real payment has no test notice");
    }
  });

  it("the cancellation and refund policy is public, uses the real refund rules and is linked from every page", async () => {
    const anon = await fetch(base + "/refund-policy", { redirect: "manual" });
    assert.equal(anon.status, 200, "no login needed (payment providers check it)");
    const page = await anon.text();
    const R = pricing.RULES;
    for (const s of ["Cancellation and Refund Policy", `Cancel ${R.FULL_REFUND_HOURS / 24} days or more before check-in: full refund`,
      `Cancel between ${R.HALF_REFUND_HOURS / 24} days and ${R.FULL_REFUND_HOURS / 24} days before check-in: ${Math.round(R.PARTIAL_REFUND_RATE * 100)}% of the room charges`,
      "The service fee is not refunded", "If the host or Stayora cancels your booking: full refund", "Check-in time is 2 PM", "5 to 7 working days", "same card, UPI account"])
      assert.ok(page.includes(s.replace(/'/g, "&#39;")), "policy says: " + s);
    // The rules on the page are the ones the cancel button uses
    const b = { paymentStatus: "paid", total: 1000, subtotal: 800, tax: 40, checkIn: pricing.addDays(pricing.todayIST(), 4) };
    assert.equal(pricing.refundFor(b, "guest").amount, Math.round(840 * R.PARTIAL_REFUND_RATE));
    assert.equal(pricing.refundFor(b, "host").amount, 1000);
    assert.ok((await (await fetch(base + "/listings")).text()).includes('href="/refund-policy"'), "footer link");
  });
});
