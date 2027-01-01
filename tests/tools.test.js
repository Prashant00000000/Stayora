// Integration tests: host calendar and earnings chart, shared lists, browser notifications, date changes that cost more or
// less, host payouts. Run: npm run test:int (MongoDB running; its own database, never real data)
process.env.NODE_ENV = "test";
process.env.SESSION_STORE = "memory";
process.env.ADMIN_MFA = "off";
process.env.AUTH_RATE_LIMIT = "1000";
process.env.SESSION_SECRET = "test-secret";
process.env.MONGO_URL = process.env.MONGO_URL_TEST_TOOLS || "mongodb://127.0.0.1:27017/stayora_test_tools";
process.env.REQUIRE_VERIFIED_EMAIL = "true";
for (const k of ["SMTP_HOST", "CLOUDINARY_URL", "CLOUDINARY_CLOUD_NAME", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_LIVE", "GOOGLE_CLIENT_ID", "GITHUB_CLIENT_ID", "BASE_URL"]) process.env[k] = "";
process.env.SMS_PROVIDER = "console";
process.env.GEOCODE = "off";
delete process.env.TRUST_PROXY;
delete process.env.VERCEL;

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { app, main } = require("../app.js");
const User = require("../Models/user.js");
const Listing = require("../Models/listing.js");
const Booking = require("../Models/booking.js");
const Night = require("../Models/bookingNight.js");
const Notification = require("../Models/notification.js");
const SharedList = require("../Models/sharedList.js");
const pricing = require("../utils/pricing.js");
const { outbox } = require("../utils/mailer.js");

let server, base;
function client() {
  const jar = {};
  const req = async (method, path, form, headers = {}) => {
    const h = { cookie: Object.entries(jar).map(([k, v]) => k + "=" + v).join("; "), ...headers };
    let body;
    if (typeof form === "string") { h["content-type"] = "application/json"; body = form; }
    else if (form) { h["content-type"] = "application/x-www-form-urlencoded"; body = new URLSearchParams(form); }
    const r = await fetch(base + path, { method, redirect: "manual", headers: h, body });
    r.headers.getSetCookie().forEach((c) => { const [kv] = c.split(";"), i = kv.indexOf("="); jar[kv.slice(0, i)] = kv.slice(i + 1); });
    return r;
  };
  return { get: (p, h) => req("GET", p, null, h), post: (p, f = {}, h) => req("POST", p, f, h), jar };
}
const text = async (p) => (await p).text();
const loc = (r) => r.headers.get("location");
const today = () => pricing.todayIST();
const day = (n) => pricing.toISO(pricing.addDays(today(), n));
const signup = async (c, name) => {
  await c.post("/signup", { username: name, email: name + "@example.com", password: "Blue-Train-7pm!" });
  await User.updateOne({ username: name }, { emailVerified: true });
  return User.findOne({ username: name });
};
const mailsTo = (email, re) => outbox.filter(m => m.to === email && (!re || re.test(m.subject)));
const makeStay = (owner, more = {}) => Listing.create({ title: "Calendar Cottage", description: "A quiet cottage for the tests", price: 2000, location: "Manali", country: "India", guests: 4, owner, approval: "approved", ...more });
let n = 0;
/** A paid booking written straight into the database, with its nights. */
async function paidBooking(l, guest, offset, nights, more = {}) {
  const checkIn = pricing.addDays(today(), offset), q = pricing.quoteFor(l, { checkIn, nights });
  const b = await Booking.create({ ...q, code: "STY-T" + String(++n).padStart(5, "0"), listing: l._id, host: l.owner, guest: guest._id, guestName: guest.username, guestEmail: guest.email, checkIn, checkOut: pricing.addDays(checkIn, nights), guests: 1,
    status: "confirmed", paymentStatus: "paid", snapshot: { title: l.title, location: l.location, country: l.country }, ...more });
  if (b.status === "confirmed") await Night.insertMany(pricing.enumerateNights(checkIn, nights).map(night => ({ listing: l._id, night, booking: b._id })));
  return b;
}

before(async () => {
  await main();
  await mongoose.connection.dropDatabase();
  await Promise.all([User, Listing, Booking, Night, Notification, SharedList, require("../Models/payment.js"), require("../Models/paymentWebhookEvent.js")].map(m => m.init()));
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = "http://127.0.0.1:" + server.address().port;
});
after(async () => {
  if (server) await new Promise((r) => server.close(r));
  await mongoose.connection.dropDatabase();
  await mongoose.connection.close();
});

const host = client(), guest = client(), friend = client(), anon = client();
let hostU, guestU, friendU, stay;

describe("host calendar and earnings by month", () => {
  before(async () => {
    hostU = await signup(host, "thost"); guestU = await signup(guest, "tguest"); friendU = await signup(friend, "tfriend");
    stay = await makeStay(hostU._id, { weekendPrice: 2600 });
  });
  const month = (d) => pricing.toISO(d).slice(0, 7);

  it("needs a login, and says so when there is no listing yet", async () => {
    assert.equal(loc(await anon.get("/host/calendar")), "/login");
    assert.match(await text(guest.get("/host/calendar")), /haven&#39;t listed a property yet/);
  });

  it("shows booked, held, closed and open nights of one month", async () => {
    const b = await paidBooking(stay, guestU, 40, 2), at = month(b.checkIn);
    const held = pricing.addDays(b.checkIn, -1), gone = pricing.addDays(b.checkIn, 2);
    await Night.create({ listing: stay._id, night: held, booking: new mongoose.Types.ObjectId(), expireAt: new Date(Date.now() + 600000) });
    await Night.create({ listing: stay._id, night: gone, booking: new mongoose.Types.ObjectId(), expireAt: new Date(Date.now() - 1000) });
    const cal = await require("../services/hostCalendar.js").month(stay, at);
    const of = (d) => cal.cells.find(c => c.iso === pricing.toISO(d));
    assert.equal(of(b.checkIn).state, "booked"); assert.equal(of(b.checkIn).booking.code, b.code); assert.equal(of(b.checkIn).first, true);
    if (month(held) === at) assert.equal(of(held).state, "held");
    if (month(gone) === at) assert.equal(of(gone).state, "open", "a hold that ran out is open again");
    for (const c of cal.cells) assert.equal(c.price, pricing.isWeekendNight(new Date(c.iso)) ? 2600 : 2000, c.iso);
    const page = await text(host.get(`/host/calendar?listing=${stay._id}&month=${at}`));
    assert.ok(page.includes(`href="/bookings/${b._id}"`) && page.includes("tguest"));
  });

  it("closes and opens nights, comes back to the same month, and never touches a booked night", async () => {
    const b = await Booking.findOne({ host: hostU._id }), from = pricing.addDays(b.checkOut, 2), to = pricing.addDays(from, 2), next = `/host/calendar?listing=${stay._id}&month=${month(from)}`;
    let r = await host.post(`/host/listings/${stay._id}/block`, { from: pricing.toISO(from), to: pricing.toISO(to), next });
    assert.equal(loc(r), next); assert.equal(await Night.countDocuments({ listing: stay._id, blocked: true }), 3);
    r = await host.post(`/host/listings/${stay._id}/unblock`, { night: pricing.toISO(from), next });
    assert.equal(loc(r), next); assert.equal(await Night.countDocuments({ listing: stay._id, blocked: true }), 2);
    await host.post(`/host/listings/${stay._id}/block`, { from: pricing.toISO(b.checkIn), to: pricing.toISO(b.checkIn), next });
    await host.post(`/host/listings/${stay._id}/unblock`, { night: pricing.toISO(b.checkIn), next });
    assert.equal(await Night.countDocuments({ listing: stay._id, night: b.checkIn, booking: b._id, blocked: { $ne: true } }), 1, "the guest's night is still there");
    for (const bad of ["//evil.com", "https://evil.com", "/host/calendar?\\evil", "/logout"]) assert.ok(!/evil|logout/.test(loc(await host.post(`/host/listings/${stay._id}/unblock`, { night: pricing.toISO(to), next: bad }))), bad);
    assert.equal((await guest.post(`/host/listings/${stay._id}/block`, { from: pricing.toISO(from), to: pricing.toISO(to) })).status, 403);
  });

  it("another host's listing and odd months are never shown", async () => {
    const other = await makeStay(friendU._id, { title: "Somebody else's place" });
    const page = await text(host.get(`/host/calendar?listing=${other._id}`));
    assert.ok(!page.includes("Somebody else") && page.includes("Calendar Cottage"));
    for (const q of ["month=1990-01", "month=2999-12", "month=2027-13", "month=abc", "month[$gt]=1", "listing[$ne]=1"]) assert.equal((await host.get("/host/calendar?" + q)).status, 200, q);
    const { at, min, max } = require("../services/hostCalendar.js").monthOf("1990-01", today()); assert.equal(+at, +min); assert.ok(max > min);
  });

  it("the chart, the totals and the CSV count the same money", async () => {
    const money = require("../services/hostMoney.js");
    await paidBooking(stay, guestU, -35, 3);
    await paidBooking(stay, guestU, 20, 2, { status: "cancelled", paymentStatus: "partially_refunded", cancel: { byRole: "guest", refundPercent: 50 } });
    await paidBooking(stay, guestU, 21, 2, { status: "cancelled", paymentStatus: "refunded", cancel: { byRole: "host", refundPercent: 100 } });
    await paidBooking(stay, guestU, 22, 2, { status: "pending_payment", paymentStatus: "unpaid" });
    const all = await Booking.find({ host: hostU._id }).lean(), want = all.reduce((s, b) => s + money.hostShare(b), 0);
    const months = await money.byMonth(hostU._id, today());
    assert.equal(months.length, 12); assert.equal(months.filter(m => m.now).length, 1); assert.equal(months.filter(m => m.ahead).length, 2);
    assert.equal(months.reduce((s, m) => s + m.earned, 0), want);
    const half = all.find(b => b.paymentStatus === "partially_refunded"); assert.equal(money.hostShare(half), Math.round(half.subtotal / 2));
    const csv = (await text(host.get("/host/bookings.csv"))).trim().split(/\r?\n/).slice(1).map(l => Number(l.split(",").map(x => x.replace(/"/g, ""))[9]));
    assert.equal(csv.reduce((s, x) => s + x, 0), want);
    const page = await text(host.get("/host")); assert.ok(page.includes('id="earnings"') && page.includes("₹" + want.toLocaleString("en-IN")));
    const fresh = client(); await signup(fresh, "tfresh"); assert.match(await text(fresh.get("/host")), /after your first booking/);
  });
});

describe("shared lists", () => {
  let id, token, b2, c2;
  const list = () => SharedList.findById(id).lean();
  before(async () => {
    b2 = await makeStay(hostU._id, { title: "Beach Hut Two" }); c2 = await makeStay(hostU._id, { title: "City Loft Three" });
    await User.updateOne({ _id: guestU._id }, { wishlist: [stay._id, b2._id] });
  });

  it("starts from the wishlist, and needs a name", async () => {
    assert.equal(loc(await anon.post("/lists", { name: "x" })), "/login");
    await guest.post("/lists", { name: "   " }); assert.equal(await SharedList.countDocuments(), 0);
    const r = await guest.post("/lists", { name: "  Goa   <b>trip</b> ", copy: "1" }); id = loc(r).split("/").pop();
    const l = await list(); token = l.token; assert.equal(l.name, "Goa <b>trip</b>"); assert.equal(l.stays.length, 2); assert.match(token, /^[a-f0-9]{32}$/);
    const page = await text(guest.get(`/lists/${id}`)); assert.ok(page.includes("Calendar Cottage") && page.includes(`/lists/join/${token}`) && !page.includes("<b>trip"));
    assert.ok((await text(guest.get("/wishlist"))).includes(`/lists/${id}`));
  });

  it("outsiders see nothing and can change nothing", async () => {
    for (const [m, p] of [["get", ""], ["post", "/add"], ["post", `/stays/${stay._id}/vote`], ["post", `/stays/${stay._id}/remove`], ["post", "/link"], ["post", `/members/${guestU._id}/remove`], ["post", "/delete"]]) {
      assert.equal((await friend[m](`/lists/${id}${p}`, m === "get" ? undefined : { listing: String(c2._id) })).status, 404, p);
    }
    assert.equal((await list()).stays.length, 2); assert.equal((await guest.get("/lists/nope")).status, 404);
  });

  it("the invite shows the name only, and joining is a button press", async () => {
    assert.equal(loc(await anon.get(`/lists/join/${token}`)), "/login");
    const page = await text(friend.get(`/lists/join/${token}`));
    assert.ok(page.includes("tguest") && !page.includes("tguest@example.com") && !page.includes("Calendar Cottage"));
    assert.equal((await list()).members.length, 1, "opening the link does not join");
    for (const bad of ["x", "0".repeat(32)]) assert.equal((await friend.get(`/lists/join/${bad}`)).status, 404);
    await Promise.all([friend.post(`/lists/join/${token}`), friend.post(`/lists/join/${token}`)]);
    assert.equal((await list()).members.length, 2, "two clicks, one member");
    assert.equal(await Notification.countDocuments({ user: guestU._id, title: "A friend joined your list" }), 1);
    assert.equal(loc(await friend.get(`/lists/join/${token}`)), `/lists/${id}`);
  });

  it("both add and vote; each stay is there once and each person has one vote", async () => {
    await Promise.all([friend.post(`/lists/${id}/add`, { listing: String(c2._id) }), guest.post(`/lists/${id}/add`, { listing: String(c2._id) })]);
    assert.equal((await list()).stays.length, 3);
    const vote = (c) => c.post(`/lists/${id}/stays/${c2._id}/vote`), of = async () => (await list()).stays.find(s => String(s.listing) === String(c2._id)).votes.length;
    await vote(friend); await vote(guest); assert.equal(await of(), 2); await vote(guest); assert.equal(await of(), 1, "a second press takes the vote back");
    const page = await text(guest.get(`/lists/${id}`)); assert.ok(page.indexOf("City Loft Three") < page.indexOf("Beach Hut Two"), "most votes first");
    assert.equal((await friend.post(`/lists/${id}/add`, { listing: "abc" })).status, 404);
  });

  it("only who added a stay, or the owner, can take it off", async () => {
    assert.equal((await friend.post(`/lists/${id}/stays/${stay._id}/remove`)).status, 403); assert.equal((await list()).stays.length, 3);
    await guest.post(`/lists/${id}/stays/${stay._id}/remove`); assert.equal((await list()).stays.length, 2);
  });

  it("a hidden stay is not shown, a deleted one leaves the list", async () => {
    await Listing.updateOne({ _id: b2._id }, { hidden: true }); assert.ok(!(await text(friend.get(`/lists/${id}`))).includes("Beach Hut Two"));
    await require("../services/listingDelete.js").deleteListing(b2._id); assert.equal((await list()).stays.length, 1);
  });

  it("only the owner changes the link or takes people out; the old link stops working", async () => {
    for (const p of ["/link", "/delete", `/members/${guestU._id}/remove`]) assert.equal((await friend.post(`/lists/${id}${p}`)).status, 403, p);
    await guest.post(`/lists/${id}/members/${friendU._id}/remove`);
    const l = await list(); assert.equal(l.members.length, 1); assert.notEqual(l.token, token); assert.equal(l.stays[0].votes.length, 0, "the vote goes too");
    assert.equal((await friend.get(`/lists/${id}`)).status, 404); assert.equal((await friend.get(`/lists/join/${token}`)).status, 404);
    assert.equal((await guest.post(`/lists/${id}/members/${guestU._id}/remove`)).status, 400, "the owner can't leave their own list");
    await friend.post(`/lists/join/${l.token}`); await friend.post(`/lists/${id}/members/${friendU._id}/remove`); assert.equal((await list()).members.length, 1, "leaving works");
  });

  it("has limits, and goes away with the account", async () => {
    const l = await list(); await SharedList.updateOne({ _id: id }, { $push: { members: { $each: Array.from({ length: 9 }, () => new mongoose.Types.ObjectId()) } } });
    await friend.post(`/lists/join/${l.token}`); assert.equal((await list()).members.length, 10); assert.match(await text(friend.get(`/lists/join/${l.token}`)), /This list is full/);
    await SharedList.insertMany(Array.from({ length: 9 }, (_, i) => ({ name: "n", owner: guestU._id, members: [guestU._id], token: "t" + i }))); await guest.post("/lists", { name: "One too many" });
    assert.equal(await SharedList.countDocuments({ owner: guestU._id }), 10); await SharedList.deleteMany({ token: /^t/ });
    const c = client(), u = await signup(c, "tleaver"); await c.post("/lists", { name: "Mine" });
    await SharedList.updateOne({ _id: id }, { $set: { members: [guestU._id, u._id] }, $push: { stays: { listing: stay._id, by: u._id, votes: [u._id, guestU._id] } } });
    assert.equal((await require("../services/accountDelete.js").remove(u)).ok, true);
    assert.equal(await SharedList.countDocuments({ owner: u._id }), 0); const left = await list(); assert.equal(left.members.length, 1); assert.deepEqual(left.stays.at(-1).votes.map(String), [String(guestU._id)]);
    assert.match(await text(guest.get(`/lists/${id}`)), /Deleted user/);
    await guest.post(`/lists/${id}/delete`); assert.equal(await list(), null);
  });
});

describe("notifications on the phone or computer (web push)", () => {
  const crypto = require("node:crypto"), push = require("../services/push.js"), PushDevice = require("../Models/pushDevice.js"), LoginSession = require("../Models/loginSession.js"), { notify } = require("../services/notify.js");
  const post = push.net.post, sent = [];
  let answer = 201, a, b, aU, n0 = 0;
  /** A pretend browser: its own key pair, so the test can open what it is sent. */
  const browser = (host = "fcm.googleapis.com") => {
    const e = crypto.createECDH("prime256v1"); e.generateKeys(); const auth = crypto.randomBytes(16);
    return { e, auth, sub: { endpoint: `https://${host}/send/${crypto.randomBytes(12).toString("hex")}`, keys: { p256dh: e.getPublicKey().toString("base64url"), auth: auth.toString("base64url") } } };
  };
  const open = (br, buf) => {
    const salt = buf.subarray(0, 16), idlen = buf[20], theirs = buf.subarray(21, 21 + idlen), ct = buf.subarray(21 + idlen), h = (k, s, i, l) => Buffer.from(crypto.hkdfSync("sha256", k, s, i, l));
    const ikm = h(br.e.computeSecret(theirs), br.auth, Buffer.concat([Buffer.from("WebPush: info\0"), br.e.getPublicKey(), theirs]), 32);
    const d = crypto.createDecipheriv("aes-128-gcm", h(ikm, salt, "Content-Encoding: aes128gcm\0", 16), h(ikm, salt, "Content-Encoding: nonce\0", 12)); d.setAuthTag(ct.subarray(-16));
    return JSON.parse(Buffer.concat([d.update(ct.subarray(0, -16)), d.final()]).subarray(0, -1).toString("utf8"));
  };
  const J = (c, path, body) => c.post(path, JSON.stringify(body), { accept: "application/json", "x-requested-with": "fetch" });
  before(async () => {
    push.net.post = async (url, init) => { sent.push({ url, init }); return { status: answer }; };
    await PushDevice.init(); a = client(); b = client(); aU = await signup(a, "pusher");
  });
  after(() => { push.net.post = post; });

  it("encrypts exactly like the example in the standard (RFC 8291, appendix A)", () => {
    const B = (s) => Buffer.from(s, "base64url");
    const out = push.seal("When I grow up, I want to be a watermelon", { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" },
      { salt: B("DGv6ra1nlYgDCS1FRnbzlw"), key: B("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw") });
    assert.equal(out.toString("base64url"), "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
  });

  it("takes only real push services and real keys", async () => {
    const ok = browser();
    for (const host of ["updates.push.services.mozilla.com", "wns2-pn1p.notify.windows.com", "web.push.apple.com"]) assert.ok(push.readSubscription(browser(host).sub), host);
    const bad = ["http://fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x", "https://a:b@fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.com/x", "https://evil.com/fcm.googleapis.com", "https://127.0.0.1/x", "https://169.254.169.254/latest", "file:///etc/passwd", "x", ""];
    for (const endpoint of bad) assert.equal((await J(a, "/push/subscribe", { ...ok.sub, endpoint })).status, 400, endpoint);
    for (const keys of [{}, { p256dh: "AAAA", auth: ok.sub.keys.auth }, { ...ok.sub.keys, auth: "AA" }, { ...ok.sub.keys, p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString("base64url") }]) assert.equal((await J(a, "/push/subscribe", { ...ok.sub, keys })).status, 400);
    assert.equal((await J(anon, "/push/subscribe", ok.sub)).status, 401); assert.equal(await PushDevice.countDocuments(), 0);
  });

  const mineB = browser();
  it("a new bell reaches the browser: encrypted, signed with our key, once", async () => {
    assert.equal((await J(a, "/push/subscribe", mineB.sub)).status, 200);
    assert.equal((await (await J(a, "/push/state", { endpoint: mineB.sub.endpoint })).json()).on, true);
    const row = await PushDevice.findOne().lean(); assert.ok(!JSON.stringify(row).includes(mineB.sub.endpoint) && !JSON.stringify(row).includes(mineB.sub.keys.auth), "stored encrypted");
    const ev = { kind: "booking", title: "Booking confirmed", body: "STY-AAAAAA · हिल", link: "/bookings/1" };
    await Promise.all([notify(aU._id, "push:1", ev), notify(aU._id, "push:1", ev)]); assert.equal(sent.length, 1, "the same event is sent once");
    const { url, init } = sent[0]; assert.equal(url, mineB.sub.endpoint);
    const d = open(mineB, Buffer.from(init.body)); assert.equal(d.title, ev.title); assert.equal(d.body, ev.body); assert.equal(d.link, ev.link);
    const bell = await Notification.findOne({ user: aU._id, key: "push:1" }).lean(); assert.equal(d.id, String(bell._id));
    assert.ok(!Buffer.from(init.body).includes(Buffer.from("Booking confirmed")));
    const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(init.headers.Authorization), [h, p, s] = jwt.split("."), raw = Buffer.from(k, "base64url"), key = (await (await a.get("/push/key", { accept: "application/json" })).json()).key;
    assert.equal(k, key); const pub = crypto.createPublicKey({ key: { kty: "EC", crv: "P-256", x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33).toString("base64url") }, format: "jwk" });
    assert.ok(crypto.verify("sha256", Buffer.from(h + "." + p), { key: pub, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url")));
    const claims = JSON.parse(Buffer.from(p, "base64url").toString()); assert.equal(claims.aud, "https://fcm.googleapis.com"); assert.ok(claims.exp * 1000 > Date.now() && claims.exp * 1000 < Date.now() + 24 * 3600e3); assert.ok(!claims.sub.includes("pusher"));
    assert.ok(!JSON.stringify(await require("../Models/setting.js").findOne({ key: "push-keys" }).lean()).includes('"d":'), "the private key is stored encrypted");
    sent.length = 0;
  });

  it("stops when the login ends, and goes on after a new login in that browser", async () => {
    const ping = async () => { sent.length = 0; await notify(aU._id, "push:s" + (++n0), { title: "Hi" }); return sent.length; };
    assert.equal(await ping(), 1);
    await a.post("/logout"); assert.equal(await ping(), 0, "nothing after logging out");
    assert.equal(loc(await a.post("/login", { username: "pusher", password: "Blue-Train-7pm!" })), "/listings"); assert.equal(await ping(), 1, "same browser, logged in again");
    const other = client(); await other.post("/login", { username: "pusher", password: "Blue-Train-7pm!" }); await other.post("/account/sessions/end-others"); assert.equal(await ping(), 0, "logged out from another device");
    await a.get("/login"); await a.post("/login", { username: "pusher", password: "Blue-Train-7pm!" }); assert.equal(await ping(), 1, "logged in again there");
    await User.updateOne({ _id: aU._id }, { disabled: true }); assert.equal(await ping(), 0, "a paused account gets nothing"); await User.updateOne({ _id: aU._id }, { disabled: false });
  });

  it("the next person in the same browser doesn't get the other one's notifications", async () => {
    const bU = await signup(b, "pushb"); assert.equal((await (await J(b, "/push/state", { endpoint: mineB.sub.endpoint })).json()).on, false);
    await J(b, "/push/unsubscribe", { endpoint: mineB.sub.endpoint }); assert.equal(await PushDevice.countDocuments({ user: aU._id }), 1, "can't turn off somebody else's");
    await J(b, "/push/subscribe", mineB.sub); sent.length = 0;
    await notify(aU._id, "push:x", { title: "For A" }); assert.equal(sent.length, 0); await notify(bU._id, "push:x", { title: "For B" }); assert.equal(open(mineB, Buffer.from(sent[0].init.body)).title, "For B");
    await J(b, "/push/unsubscribe", { endpoint: mineB.sub.endpoint }); assert.equal(await PushDevice.countDocuments(), 0);
  });

  it("forgets a browser that took its permission back, keeps one that only failed", async () => {
    await J(a, "/push/subscribe", browser().sub);
    answer = 500; await notify(aU._id, "push:f1", { title: "x" }); assert.equal((await PushDevice.findOne()).fails, 1);
    push.net.post = async () => { throw new Error("offline"); }; assert.equal(await notify(aU._id, "push:f2", { title: "x" }), true, "the bell is there anyway"); assert.equal((await PushDevice.findOne()).fails, 2);
    push.net.post = async (url, init) => { sent.push({ url, init }); return { status: answer }; };
    answer = 410; await notify(aU._id, "push:f3", { title: "x" }); assert.equal(await PushDevice.countDocuments(), 0); answer = 201;
  });

  it("chat messages come too, the test button works, and a user has at most 10 browsers", async () => {
    const br = browser(); await J(host, "/push/subscribe", br.sub); sent.length = 0;
    const bk = await paidBooking(stay, guestU, 120, 2);
    await guest.post(`/bookings/${bk._id}/messages`, { body: "Is the heater working?" });
    const d = open(br, Buffer.from(sent[0].init.body)); assert.equal(d.title, "Message from tguest"); assert.equal(d.body, "Is the heater working?"); assert.equal(d.link, `/bookings/${bk._id}#chat`);
    sent.length = 0; const r = await guest.post(`/listings/${c0()}/ask`, { body: "Is there a lift?", guests: "1" }); const q = loc(r);
    assert.equal(sent.length, 1, "a first question: one, not two"); await guest.post(`${q}/messages`, { body: "And parking?" }); assert.equal(sent.length, 2); assert.equal(open(br, Buffer.from(sent[1].init.body)).body, "And parking?");
    sent.length = 0; assert.equal((await J(host, "/push/test", { endpoint: br.sub.endpoint })).status, 200); assert.equal(sent.length, 1); assert.equal((await J(guest, "/push/test", { endpoint: br.sub.endpoint })).status, 502);
    for (let i = 0; i < 11; i++) await J(a, "/push/subscribe", browser().sub); assert.equal(await PushDevice.countDocuments({ user: aU._id }), push.MAX_DEVICES);
    assert.equal((await require("../services/accountDelete.js").remove(await User.findById(aU._id))).ok, true); assert.equal(await PushDevice.countDocuments({ user: aU._id }), 0);
    for (const p of ["/notifications", "/profile"]) assert.match(await text(host.get(p)), /data-push /);
  });
  const c0 = () => otherStay; let otherStay;
  before(async () => { otherStay = (await makeStay(hostU._id, { title: "Lift House" }))._id; });
});
