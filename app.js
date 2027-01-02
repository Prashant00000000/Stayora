// .env file se settings padho (npm i dotenv). Agar nahi hai to defaults chalenge.
try { require("dotenv").config(); } catch (e) { }

const express = require('express');
const app = express();
const mongoose = require('mongoose');
const path = require('path');
const methodOverride = require('method-override');
const ejsmate = require('ejs-mate');
const session = require("express-session");
const passport = require("passport");
const crypto = require("crypto");
const passwords = require("./utils/password.js");
const authService = require("./services/auth.js");
const security = require("./services/security.js");

const Listing = require('./Models/listing.js');
const Review = require("./Models/reviews.js");
const { notify } = require("./services/notify.js");
const User = require("./Models/user.js");
const wrapAsync = require("./utils/wrapAsync.js");
const Expresserror = require("./utils/ExpressError.js");
const { listingSchema } = require("./schema.js");
const { reviewSchema } = require("./reviewSchema.js");
const { signupSchema, loginSchema } = require("./authSchema.js");
const { uploadPhotos, uploadReviewPhotos, removeFiles } = require("./utils/upload.js");
const { persistFiles, persistAll, removeStored } = require("./utils/storage.js");
const { afterResponse } = require("./utils/afterResponse.js");
const { geocode } = require("./utils/geocode.js");
const Booking = require("./Models/booking.js");
const BookingNight = require("./Models/bookingNight.js");
const Payment = require("./Models/payment.js");
const ContactMessage = require("./Models/contact.js");
const bookingService = require("./services/bookingService.js");
const { deleteListing } = require("./services/listingDelete.js");
const alerts = require("./services/alerts.js");
const pricing = require("./utils/pricing.js");
const { CATEGORIES, AMENITIES, HOUSE_RULES, CATEGORY_KEYS, MAX_PHOTOS, MAX_UPLOAD, MAX_REVIEW_PHOTOS, PHOTO_CATEGORIES, inferCategory } = require("./utils/constants.js");
const photoUtil = require("./utils/photos.js");
const { applyDemoGalleries, markDemoListings } = require("./init/galleries.js");
const seo = require("./routes/seo.js");
const { addMapPositions } = require("./init/places.js");
const availability = require("./services/availability.js");
const { wordsOf, wordRx, wordConditions } = require("./utils/searchWords.js");
const { addMoreListings, upgradeListings, giveDemoHost } = require("./init/more-listings.js");
const search = require("./utils/search.js");
const i18n = require("./utils/i18n.js");
const Message = require("./Models/message.js");
const SupportTicket = require("./Models/supportTicket.js");
const announcementsSvc = require("./services/announcements.js");
const notifySvc = require("./services/notify.js");
const alternatives = require("./services/alternatives.js");
const stayGuide = require("./services/stayGuide.js");
const { cached, clearCache } = require("./utils/cache.js");

// Optional packages: install nahi hon to app chalegi, bas wo protection band rahegi
// Har package ka naam seedha require("...") mein likha hai: Vercel sirf aise likhe packages hi saath le jata hai
// (require(name) jaisa variable wala naam wo dekh nahi pata, aur package deploy mein chhut jata hai).
const optional = (name, hint, load) => {
    try { return load(); } catch (e) { console.warn(`[warn] "${name}" installed nahi hai (${hint}).`); return null; }
};
const rateLimit = optional("express-rate-limit", "npm i express-rate-limit", () => require("express-rate-limit"));
const helmet = optional("helmet", "npm i helmet", () => require("helmet"));
const compression = optional("compression", "npm i compression", () => require("compression"));
// connect-mongo ke har version (v4, v5, v6) ke saath chalta hai
const connectMongo = process.env.SESSION_STORE === "memory" ? null : optional("connect-mongo", "npm i connect-mongo", () => require("connect-mongo"));
const MongoStore = connectMongo
    ? [connectMongo, connectMongo.default, connectMongo.MongoStore].find(c => c && typeof c.create === "function") || null
    : null;


// ---------- CONFIG ----------
const isProd = process.env.NODE_ENV === "production";
const PORT = process.env.PORT || 3000;
const MONGO_URL = process.env.MONGO_URL || "mongodb://127.0.0.1:27017/Stayora";
const SESSION_SECRET = process.env.SESSION_SECRET || "dev-only-secret-change-me";

if (isProd && !process.env.SESSION_SECRET) {
    console.error("Production mein SESSION_SECRET environment variable set karna zaroori hai.");
    process.exit(1);
}

// Bina owner wali (purani seed) listings/reviews ko koi bhi logged-in user edit/delete kar sake? Default BAND.
// Pehle ye production ke alawa apne aap chalu tha: NODE_ENV bhoolne par live site par bhi khula reh jata.
// Development mein chahiye to .env mein ALLOW_UNOWNED_EDIT=true likho (production mein kabhi nahi).
const ALLOW_UNOWNED = !isProd && process.env.ALLOW_UNOWNED_EDIT === "true";

// Review control: "stay" = sirf checked-in ya poora ruke hue guest review kar sakte hain (default), "open" = koi bhi logged-in user
const REVIEW_POLICY = process.env.REVIEW_POLICY === "open" ? "open" : "stay";
const hasCompletedStay = (userId, listingId) => Booking.exists({
    listing: listingId, guest: userId, status: "confirmed",
    $or: [{ checkedInAt: { $exists: true } }, { checkOut: { $lte: pricing.todayIST() } }]
});

const MAX_REVIEWS_PER_LISTING = 5000;   // ek listing par max reviews
const REVIEWS_PAGE_SIZE = 6;            // page par itne reviews dikhenge
const REVIEWS_MAX_VISIBLE = 120;        // "Show more" se itne tak

// Listing model mein owner field hona zaroori hai, warna owner save hi nahi hoga (security hole)
if (!Listing.schema.path("owner") || !Listing.schema.path("reviews")) {
    console.error(
        "\n[ERROR] Models/listing.js mein 'owner' (aur 'reviews') field nahi mila.\n" +
        "Listing schema mein ye add karo:\n" +
        "    owner: { type: Schema.Types.ObjectId, ref: \"User\" },\n" +
        "    reviews: [{ type: Schema.Types.ObjectId, ref: \"Review\" }],\n"
    );
    process.exit(1);
}


// ---------- BASIC MIDDLEWARE ----------

app.disable("x-powered-by");
if (compression) app.use(compression());   // responses chhote (gzip)

// Monitoring: every request gets an id (X-Request-Id), used in logs, Admin > Operations and Sentry (utils/monitor.js)
const monitor = require("./utils/monitor.js");
app.use(monitor.requestId());
// Server-Timing header, to measure the live site from a browser or curl (only times, nothing private):
//   app;dur=   time this request spent in the app until the headers were sent
//   cold;dur=  only on the first request of a new server instance: time since the process started (cold start)
//   wu         the platform lets work finish after the response (Vercel waitUntil, see utils/afterResponse.js)
let firstRequest = true;
app.use((req, res, next) => {
    const t = performance.now(), cold = firstRequest;
    firstRequest = false;
    const writeHead = res.writeHead;
    res.writeHead = function (...args) {
        if (!res.headersSent) {
            const parts = [`app;dur=${(performance.now() - t).toFixed(1)}`];
            if (cold) parts.push(`cold;dur=${Math.round(process.uptime() * 1000)}`);
            if (require("./utils/afterResponse.js").vercelWaitUntil()) parts.push("wu");
            res.setHeader("Server-Timing", parts.join(", "));
        }
        return writeHead.apply(this, args);
    };
    next();
});
// A fresh random nonce per response. Only <script nonce="..."> blocks with it may run (see the CSP below).
app.locals.cspNonce = "";
app.use((req, res, next) => { res.locals.cspNonce = crypto.randomBytes(16).toString("base64"); next(); });

// Proxy ke peeche deploy karo (Render, Nginx, Heroku...) to TRUST_PROXY=1 set karo.
// Vercel hamesha proxy ke peeche hota hai (aur khud VERCEL=1 set karta hai), isliye wahan apne aap chalu.
// Iske bina: production ki "secure" login cookie set hi nahi hoti (koi login nahi kar pata),
// aur rate limiter ko sab users ka IP ek hi (proxy ka) dikhta hai.
const TRUST_PROXY = process.env.TRUST_PROXY ? (Number(process.env.TRUST_PROXY) || 1) : (process.env.VERCEL ? 1 : 0);
if (TRUST_PROXY) app.set("trust proxy", TRUST_PROXY);

// Ek hi pakka address. Vercel par production ki har deployment ka apna alag link bhi hota hai
// (stayora-xxxx.vercel.app). Passkey, Google login aur login cookie sab BASE_URL wale address se bandhe hain:
// doosre address par browser passkey mana kar deta hai. Isliye production mein page kisi aur address par khule
// to main site par bhej do. Sirf GET/HEAD (form/webhook POST nahi), aur Vercel cron (/internal/) nahi.
// Path hamesha "/" se shuru hota hai aur address BASE_URL se aata hai, isliye ye kisi bahar ki site par nahi bhej sakta.
app.use((req, res, next) => {
    if (process.env.VERCEL_ENV !== "production" || !process.env.BASE_URL) return next();
    if ((req.method !== "GET" && req.method !== "HEAD") || req.path.startsWith("/internal/")) return next();
    let main;
    try { main = new URL(process.env.BASE_URL); } catch (e) { return next(); }
    if (req.hostname === main.hostname) return next();
    res.redirect(302, main.origin + req.originalUrl);
});

// Security headers + Content Security Policy (strict nonce-based CSP; CSP_MODE=report-only to trial it): utils/csp.js
const CSP_MODE = require("./utils/csp.js").install(app, helmet);

// Null byte (\0) kisi kaam ka nahi, aur MongoDB use query mein reject karta hai (500 error). URL aur form dono se hatao.
// Keys that start with "$" (like user[$ne]=x) are MongoDB operators, never a real form field: they are dropped, so a
// form value can't turn into a query operator even where a route forgets to check its input (NoSQL injection).
const stripNul = (v) => typeof v === "string" ? v.replace(/\0/g, "")
    : Array.isArray(v) ? v.map(stripNul)
    : (v && typeof v === "object") ? Object.fromEntries(Object.entries(v).filter(([k]) => !String(k).startsWith("$")).map(([k, x]) => [stripNul(k), stripNul(x)])) : v;
const qs = require("querystring");
app.set("query parser", (str) => stripNul(qs.parse(str)));

// Form data (bade bodies reject)
app.use(express.urlencoded({ extended: true, limit: "20kb" }));
app.use((req, res, next) => { if (req.body && typeof req.body === "object") req.body = stripNul(req.body); next(); });

// ?_method=PUT/DELETE
app.use(methodOverride('_method'));

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.engine('ejs', ejsmate);

// Har template mein milne wale helpers
app.locals.CATEGORIES = CATEGORIES;
app.locals.STAY_CATEGORIES = CATEGORIES;   // same list; pages like /support pass their own CATEGORIES, the footer reads this one
app.locals.AMENITIES = AMENITIES;
app.locals.HOUSE_RULES = HOUSE_RULES;
app.locals.MAX_PHOTOS = MAX_PHOTOS;
app.locals.MAX_UPLOAD = MAX_UPLOAD;
app.locals.MAX_REVIEW_PHOTOS = MAX_REVIEW_PHOTOS;
app.locals.PHOTO_CATEGORIES = PHOTO_CATEGORIES;
// Photos: imgOf = cover, photosOf = saari (purani listings bhi), sized/srcsetOf = utni badi photo jitni dikhani hai
app.locals.imgOf = photoUtil.coverOf;
app.locals.photosOf = photoUtil.photosOf;
app.locals.sized = photoUtil.sized;
app.locals.srcsetOf = photoUtil.srcsetOf;
app.locals.avatarImg = photoUtil.avatarImg;
app.locals.photoLabel = photoUtil.labelOf;
app.locals.inr = (n) => "\u20B9" + (Number(n) || 0).toLocaleString("en-IN");
// First and last day the calendar of the search offers
app.locals.searchDays = () => ({ today: pricing.toISO(pricing.todayIST()), max: pricing.toISO(pricing.addDays(pricing.todayIST(), pricing.RULES.MAX_ADVANCE_DAYS)) });
Object.assign(app.locals, i18n.formats("en"));   // fmtDate, fmtDay, fmtDateTime, nightsText...; in Hindi for a page in Hindi (below)
app.locals.thisYear = () => pricing.todayIST().getUTCFullYear();   // footer
app.locals.CANCELLATION_POLICY = pricing.cancellationPolicyText();   // utils/pricing.js ke RULES se
// Bhasha: har request apni (cookie se) set karti hai; ye default un pages ke liye jo middleware se pehle error dein
app.locals.t = i18n.translator("en");
app.locals.lang = "en";
app.locals.LANGS = i18n.LANGS;
app.locals.unreadMessages = 0;
app.locals.supportUnread = 0;
// WhatsApp support button: sirf tab dikhe jab SUPPORT_WHATSAPP (sirf digits, jaise 919876543210) set ho
// Name in the footer: the business name from KYC/GST (STAYORA_LEGAL_NAME, also printed on invoices)
app.locals.LEGAL_NAME = String(process.env.STAYORA_LEGAL_NAME || "").trim().slice(0, 120) || "Stayora";
// Public support email for the footer (same setting and check as routes/pages.js); empty: the footer links to the contact form
app.locals.SUPPORT_EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(String(process.env.STAYORA_SUPPORT_EMAIL || "").trim()) ? String(process.env.STAYORA_SUPPORT_EMAIL).trim() : "";
app.locals.SUPPORT_WHATSAPP = String(process.env.SUPPORT_WHATSAPP || "").replace(/\D/g, "").slice(0, 15) || null;
app.locals.asset = require("./utils/assets.js").assetHelper(path.join(__dirname, "public"));   // /css/x.css?v=<hash>
app.locals.icon = require("./utils/icons.js").iconHelper(path.join(__dirname, "public"));     // <%- icon("heart") %>: SVG from /icons/sprite.svg
app.locals.categoryIcon = require("./utils/icons.js").categoryIconHelper(app.locals.icon);   // <%- categoryIcon(c) %> for CATEGORIES
app.locals.HOST_DUTIES = require("./utils/duties.js").HOST_DUTIES;
app.locals.announcements = [];
app.locals.currentPath = "/";
app.locals.REPORT_REASONS = require("./Models/report.js").REASONS;
app.locals.accountWarning = null;
app.locals.can = () => false;
app.locals.botSiteKey = null;   // set per request by services/botCheck.js when a login / signup looks risky
app.locals.STAGES = {
    pending_payment: { label: "Awaiting payment", cls: "warn" }, confirmed: { label: "Confirmed", cls: "ok" }, checked_in: { label: "Checked in", cls: "ok" },
    completed: { label: "Completed", cls: "done" }, cancelled: { label: "Cancelled", cls: "bad" }, expired: { label: "Expired", cls: "bad" }
};

// Service worker hamesha taaza (warna naya version users tak der se pahunchta)
app.get("/sw.js", (req, res) => {
    res.set({ "Cache-Control": "no-cache", "Content-Type": "text/javascript; charset=utf-8" });
    res.sendFile(path.join(__dirname, "public", "sw.js"));
});

// Static files (session se pehle, taaki CSS/JS par session na bane)
// Static files. A file asked for with its content version (/css/site.css?v=<hash>, see utils/assets.js) or from
// public/vendor (the version is in the folder name) never changes at that URL, so browsers may keep it for a year
// without asking again. Everything else: 7 days in production. (On Vercel the CDN serves these; vercel.json has the same rules.)
app.use(express.static(path.join(__dirname, '/public'), {
    maxAge: isProd ? '7d' : 0,
    setHeaders: (res, filePath) => {
        const req = res.req;
        const versioned = req && ((req.query && req.query.v) || /^\/vendor\//.test(req.path));
        if (versioned) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        else if (/[\\/]sw\.js$/.test(filePath)) res.setHeader("Cache-Control", "no-cache");
    }
}));

// Health check (hosting platforms ke liye)
app.get("/healthz", (req, res) => res.json({ ok: true }));
// Readiness: load balancer tabhi traffic bheje jab database connected ho
app.get("/readyz", (req, res) => mongoose.connection.readyState === 1 ? res.json({ ok: true }) : res.status(503).json({ ok: false }));

// Browser reports: CSP violations and JavaScript errors from our pages (routes/reports.js)
app.use(require("./routes/reports.js")({ rateLimit, CSP_MODE }));


// ---------- SESSION + PASSPORT ----------
const sessionConfig = {
    name: "sid",
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,                       // JS cookie nahi padh sakti
        sameSite: "lax",                      // cross-site POST par cookie nahi jati (CSRF se bachav)
        secure: isProd,                       // production (HTTPS) mein sirf secure cookie
        maxAge: 1000 * 60 * 60 * 24 * 14      // 14 din
    }
};

if (MongoStore) {
    // Sessions MongoDB mein: server restart ya multiple servers par bhi login bana rehta hai
    // The session store uses mongoose's own database connection, not a second one of its own.
    // (On Vercel a second connection could time out while the function was paused; its failed promise then had
    // no handler, and Vercel stops the whole process on that, so the user got a 500 page.)
    // This promise never fails: it simply waits until mongoose is connected (main() retries on the next request).
    const clientPromise = new Promise((resolve) => {
        if (mongoose.connection.readyState === 1) return resolve(mongoose.connection.getClient());
        mongoose.connection.once("connected", () => resolve(mongoose.connection.getClient()));
    });
    sessionConfig.store = MongoStore.create({ clientPromise, touchAfter: 24 * 3600, ttl: 14 * 24 * 3600 });
} else if (isProd) {
    console.error("Production mein connect-mongo zaroori hai: npm i connect-mongo");
    process.exit(1);
} else {
    console.warn("[warn] MemoryStore use ho raha hai (sirf development ke liye).");
}

app.use(session(sessionConfig));
app.use(passport.initialize());
app.use(passport.session());

// Session mein sirf user ki id. (Purane sessions mein username tha: wo bhi chalte rahenge.)
passport.serializeUser((user, done) => done(null, String(user._id)));
passport.deserializeUser((key, done) => {
    const q = mongoose.isValidObjectId(key) && /^[a-f0-9]{24}$/i.test(String(key)) ? User.findById(key) : User.findOne({ username: String(key).toLowerCase() });
    q.then((u) => done(null, u || false), done);
});

// Flash message helper (ek baar dikhta hai, phir hat jata hai)
const setFlash = (req, type, msg) => { req.session.flash = { type, msg }; };

// Every logged-in request: is this login still allowed? (ended from another device, unused too long, too old)
app.use(security.checkSession({ setFlash, wantsJson: (r) => wantsJson(r) }));

// Har template mein: currentUser aur flash
app.use((req, res, next) => {
    // Admin ne suspend kiya hua user turant logout ho jata hai
    if (req.user && req.user.disabled) {
        return req.logout(() => {
            setFlash(req, "error", "Your account has been suspended. Please contact support.");
            res.redirect("/login");
        });
    }
    // Password login ke BAAD badla (reset/change) to ye purana session band. Warna chori hua login
    // password badalne ke baad bhi chalta rehta. (Jo session khud password badalta hai uska authAt update hota hai.)
    const changedAt = req.user && req.user.passwordChangedAt && new Date(req.user.passwordChangedAt).getTime();
    if (changedAt && !(req.session.authAt >= changedAt)) {
        return req.logout(() => {
            setFlash(req, "error", "Your password was changed. Please log in again.");
            res.redirect("/login");
        });
    }
    res.locals.currentUser = req.user || null;
    res.locals.can = (perm) => require("./utils/roles.js").can(req.user, perm);   // admin permissions, for showing only what this admin may use
    res.locals.PAYMENTS_LIVE = require("./services/payments.js").LIVE;
    res.locals.flash = req.session.flash || null;
    res.locals.lang = i18n.langOf(req);
    res.locals.currentPath = req.method === "GET" ? safePath(req.originalUrl.slice(0, 500)) : "/";
    res.locals.t = i18n.translator(res.locals.lang);
    if (res.locals.lang !== "en" && !/^\/admin(\/|$)/.test(req.path)) Object.assign(res.locals, i18n.formats(res.locals.lang));   // the admin pages are in English
    if (res.locals.lang !== "en") {   // short messages that a page shows after a fetch
        const json = res.json.bind(res), tr = (v) => typeof v === "string" ? res.locals.t(v) : v;
        res.json = (body) => json(body && typeof body === "object" && (body.message || body.couponError) ? { ...body, message: tr(body.message), couponError: tr(body.couponError) } : body);
    }
    res.locals.siteUrl = seo.baseUrl(req);
    // Admin ki nayi warning (jo user ne abhi "I understand" nahi kiya)
    const ws = (req.user && req.user.warnings) || [];
    const lastW = ws.length ? ws[ws.length - 1] : null;
    res.locals.accountWarning = (lastW && (!req.user.warningSeenAt || new Date(lastW.at) > new Date(req.user.warningSeenAt))) ? lastW : null;
    res.locals.devVerifyLink = (!isProd && req.user && !req.user.emailVerified && req.session.devVerifyLink) || null;
    if (req.session.flash) delete req.session.flash;
    next();
});

// Navbar ke liye unread messages (sirf logged-in user ke HTML pages par, ek chhoti indexed count query)
app.use((req, res, next) => {
    if (!req.user || req.method !== "GET" || req.get("x-requested-with") === "fetch" || req.path.startsWith("/api/")) return next();
    Promise.all([
        Message.countDocuments({ to: req.user._id, readAt: null }),
        SupportTicket.countDocuments({ user: req.user._id, unreadUser: true }),
        req.user.role === "admin" ? SupportTicket.countDocuments({ $or: [{ status: { $in: ["open", "escalated"] } }, { status: { $in: SupportTicket.ACTIVE }, unreadAdmin: true }] }) : 0,
        // New listings waiting for approval (admins), and whether this user hosts anything (shows "Host dashboard")
        req.user.role === "admin" ? Listing.countDocuments({ approval: "pending" }) : 0,
        req.user.role === "admin" ? true : Listing.exists({ owner: req.user._id }),
        notifySvc.unreadCount(req.user._id)
    ])
        .then(([n, s, w, lw, host, nu]) => { res.locals.unreadMessages = n; res.locals.supportUnread = s; res.locals.supportWaiting = w; res.locals.listingsWaiting = lw; res.locals.isHost = !!host; res.locals.unreadNotes = nu; })
        .catch(() => { })
        .then(() => next());
});

// Admin ke announcements (har HTML page ke upar patti). Active list 30s cache hoti hai, to lakh users par bhi halka.
app.use((req, res, next) => {
    if (req.method !== "GET" || req.get("x-requested-with") === "fetch" || req.path.startsWith("/api/")) return next();
    announcementsSvc.forRequest(req, { Listing, Booking })
        .then(list => { res.locals.announcements = list; })
        .catch(() => { })
        .then(() => next());
});

// CSRF se bachav: dusri website se aayi POST/PUT/DELETE request reject
// (Origin ya Referer ka host hamare host se match hona chahiye).
// Cookie vaise bhi sameSite=lax hai, to cross-site request mein login cookie jaati hi nahi.
app.use((req, res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();

    // Modern browsers say where a request came from. Another site (or a sibling subdomain) is never allowed to POST here.
    const fetchSite = req.get("sec-fetch-site");
    if (fetchSite === "cross-site" || fetchSite === "same-site") {
        console.warn(`[csrf] blocked ${req.method} ${req.path.replace(/\/(reset|verify-email)\/[^/]+/, "/$1/…")} | sec-fetch-site ${fetchSite}`);
        return next(new Expresserror("Cross-site request blocked", 403));
    }

    const origin = req.get("origin");
    // Origin: "null" ka matlab browser ne batane se mana kiya (privacy), to Referer dekho
    const source = (origin && origin !== "null") ? origin : req.get("referer");

    // Kuch bhi verify karne ko nahi mila: allow (cookie sameSite=lax se safe)
    if (!source) return next();

    const ourHost = TRUST_PROXY ? (req.get("x-forwarded-host") || req.get("host")) : req.get("host");

    try {
        if (new URL(source).host !== ourHost) throw new Error("cross-site");
    } catch (e) {
        // (tokens in /reset/... and /verify-email/... links are not written to the log)
        console.warn(`[csrf] blocked ${req.method} ${req.path.replace(/\/(reset|verify-email)\/[^/]+/, "/$1/…")} | from "${String(source).slice(0, 200)}" | our host "${ourHost}"`);
        return next(new Expresserror("Cross-site request blocked", 403));
    }
    next();
});


// ---------- RATE LIMITERS ----------
// On Vercel (or with RATE_LIMIT_STORE=mongo) the counts live in MongoDB, shared by every server instance;
// otherwise in this process's memory. RATE_LIMIT_STORE=memory forces memory.
const { MongoRateLimitStore } = require("./utils/rateLimitStore.js");
const SHARED_LIMITS = process.env.RATE_LIMIT_STORE === "mongo" || (!!process.env.VERCEL && process.env.RATE_LIMIT_STORE !== "memory");
let limiterNo = 0;   // every limiter gets its own counts (same order on every instance: the code creates them in order)
const makeLimiter = (max, windowMs) => rateLimit
    ? rateLimit({
        windowMs,
        max,
        standardHeaders: true,
        legacyHeaders: false,
        ...(SHARED_LIMITS ? { store: new MongoRateLimitStore(`rl${++limiterNo}-${max}-${windowMs}`), passOnStoreError: true } : {}),
        handler: (req, res, next) => next(new Expresserror("Too many requests. Please try again in a few minutes.", 429))
    })
    : (req, res, next) => next();

const authLimiter = makeLimiter(Number(process.env.AUTH_RATE_LIMIT) || 10, 15 * 60 * 1000);   // login/signup: 15 min mein 10 / IP (AUTH_RATE_LIMIT se badlo)
const reviewPostLimiter = makeLimiter(5, 10 * 60 * 1000);     // 10 min mein 5 reviews / IP
const reviewDeleteLimiter = makeLimiter(20, 10 * 60 * 1000);  // 10 min mein 20 deletes / IP
const writeLimiter = makeLimiter(60, 10 * 60 * 1000);         // listing create/update/delete
const suggestLimiter = makeLimiter(240, 60 * 1000);           // search suggestions: 1 min mein 240 / IP


// ---------- DATABASE ----------
async function main() {
    // Connection pool: on Vercel every running function instance has its own pool, and Atlas M0 allows about 500
    // connections in total, so instances keep a small pool (5) and close idle connections after a minute.
    // A long-running server (node app.js / cluster.js) keeps 20. DB_POOL overrides both.
    const serverless = !!process.env.VERCEL;
    // autoIndex off on serverless: indexes are built once per deployment by utils/boot.js, not on every cold start
    await mongoose.connect(MONGO_URL, { serverSelectionTimeoutMS: 10000, maxPoolSize: Number(process.env.DB_POOL) || (serverless ? 5 : 20), minPoolSize: 0, maxIdleTimeMS: 60000, autoIndex: !serverless });
    console.log('Connected to MongoDB');
    monitor.watchDatabase(mongoose);
    // Indexes and the one-off data fixes: every start on a long-running server, once per deployment on Vercel.
    // Booking ka UNIQUE index (double-booking guard) pehle ban jana chahiye, tabhi traffic lo (utils/boot.js).
    await require("./utils/boot.js").runBoot({
        serverless,
        deployId: process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA,
        critical: ["BookingNight", "Booking", "Payment"],
        tasks: async () => {
            // Suspended hosts ki listings ka flag sync (jo is feature se pehle suspend hue the unke liye bhi)
            const suspended = await User.find({ disabled: true }).distinct("_id");
            await Listing.updateMany({ ownerSuspended: true, owner: { $nin: suspended } }, { $set: { ownerSuspended: false } });
            if (suspended.length) await Listing.updateMany({ owner: { $in: suspended }, ownerSuspended: { $ne: true } }, { $set: { ownerSuspended: true } });
            await migratePhotos().catch(e => console.error("[photos] migration:", e.message));
        }
    });
}

// Ek baar ka kaam (dobara chalne par kuch nahi badalta, kuch delete nahi karta):
// 1) purani listings ki photos ["url"] -> [{ url, category }]
// 2) demo listings jinki koi photo list nahi, unhe jaanchi hui photo gallery (init/galleries.js)
// 3) aur sample listings (init/more-listings.js), har database mein sirf ek baar
async function migratePhotos() {
    const r = await Listing.collection.updateMany({ images: { $type: "string" } }, [{ $set: { images: { $map: {
        input: "$images", as: "p",
        in: { $cond: [{ $eq: [{ $type: "$$p" }, "string"] }, { url: "$$p", category: "other" }, "$$p"] }
    } } } }]);
    const g = await applyDemoGalleries(Listing);
    if (r.modifiedCount || g) { console.log(`[photos] ${r.modifiedCount} listings converted, ${g} demo galleries added`); clearCache(); }
    // mark the seed listings as demo first: the steps below look for demo listings
    const d = await markDemoListings(Listing);
    if (d) console.log(`[listings] ${d} sample listings marked as demo (not bookable when real payments are on)`);
    const more = await addMoreListings(Listing);
    if (more) { console.log(`[listings] ${more} more sample listings added`); clearCache(); }
    const up = await upgradeListings(Listing);
    if (up.upgraded || up.toppedUp || up.added) { console.log(`[listings] ${up.upgraded} galleries upgraded, ${up.toppedUp} topped up, ${up.added} new sample listings added`); clearCache(); }
    const hosted = await giveDemoHost(Listing);
    if (hosted) { console.log(`[listings] ${hosted} sample listings given the demo host (bookable with the test checkout)`); clearCache(); }
    const placed = await addMapPositions(Listing);
    if (placed) console.log(`[listings] ${placed} sample listings given a map position`);
}

// Public jagah (home, search, suggestions) sirf ye listings dikhti hain
// (approval: listings from before approvals have no value and count as approved)
const VISIBLE = { ownerSuspended: { $ne: true }, hidden: { $ne: true }, approval: { $nin: ["pending", "rejected"] } };


// ---------- LISTING CARD HELPERS ----------
const LISTINGS_PER_PAGE = 12;

// Cards ke liye listings + har ek ka average rating (sirf is page ke listings par $lookup chalta hai)
const fetchCards = (filter, sort, skip, limit) => Listing.aggregate([
    { $match: { ...filter, ...VISIBLE } },
    { $sort: sort },
    { $skip: skip },
    { $limit: limit },
    { $lookup: { from: Review.collection.name, localField: "reviews", foreignField: "_id", as: "rv" } },
    { $addFields: {
        ratingCount: { $size: "$rv" },
        ratingAvg: { $cond: [{ $gt: [{ $size: "$rv" }, 0] }, { $avg: "$rv.rating" }, 0] }
    } },
    { $project: { rv: 0, description: 0, reviews: 0 } }
]);

// Logged-in user ki saved listings ki IDs (cards par heart bharne ke liye)
const wishIdsOf = (req) => (req.user && Array.isArray(req.user.wishlist)) ? req.user.wishlist.map(String) : [];


// ---------- AUTH HELPERS ----------

// Sirf apni site ke andar ke path par redirect (open redirect attack se bachav)
// Browsers ignore tabs/newlines inside URLs and treat "\" like "/", so "/\t/evil.com" or "/\evil.com" would leave the site.
// Only a plain path on our site is allowed.
const safePath = (u) => (typeof u === "string" && u.length <= 2000 && /^\/(?![\/\\])/.test(u) && !/[\\\u0000-\u001F\u007F]/.test(u)) ? u : "/listings";

// Login zaroori hai
// Browser ki fetch() call (JSON chahiye) hai ya normal page?
const wantsJson = (req) => req.get("x-requested-with") === "fetch" || req.xhr || req.accepts(["html", "json"]) === "json";

const isLoggedIn = (req, res, next) => {
    if (req.isAuthenticated()) return next();
    // fetch() ko login page ka HTML nahi, saaf JSON jawab (page "Please log in" dikha sake)
    if (wantsJson(req)) return res.status(401).json({ ok: false, message: "Please log in to continue", login: "/login" });
    if (req.method === "GET") req.session.returnTo = req.originalUrl;
    setFlash(req, "error", "Please log in to continue");
    res.redirect("/login");
};

// Email verified aur admin guards
const { requireVerified, requireAdmin, requirePermission, needVerified } = require("./utils/guards.js")({ setFlash, Expresserror });
app.locals.NEED_VERIFIED_EMAIL = needVerified;   // booking box "pehle email verify karo" dikhaye ya nahi

// Login ke baad session regenerate hota hai, isliye returnTo pehle bacha lo
const storeReturnTo = (req, res, next) => {
    if (req.session.returnTo) res.locals.returnTo = req.session.returnTo;
    next();
};

// Kya ye user is listing ka malik hai?
const ownsListing = (listing, user) => {
    if (!user) return false;
    if (!listing.owner) return ALLOW_UNOWNED;
    return String(listing.owner._id || listing.owner) === String(user._id);
};

// Sirf listing ka owner
const isListingOwner = wrapAsync(async (req, res, next) => {
    const listing = await Listing.findById(req.params.id).select("owner");

    if (!listing) {
        throw new Expresserror("Listing Not Found", 404);
    }
    if (!ownsListing(listing, req.user)) {
        throw new Expresserror("You don't have permission to do that", 403);
    }
    next();
});


// ---------- VALIDATION MIDDLEWARES ----------

// Listing validation (Joi). Fail hone par upload ki hui photos bhi hata do
const validateListing = (req, res, next) => {
    const { error, value } = listingSchema.validate(req.body, { abortEarly: true, stripUnknown: true });

    if (error) {
        removeFiles(req.files);
        throw new Expresserror(error.details[0].message, 400);
    }
    req.body = value;
    next();
};

// Review validation (Joi): galat/extra fields reject ya remove
const validateReview = (req, res, next) => {
    const { error, value } = reviewSchema.validate(req.body, { abortEarly: true, stripUnknown: true });

    if (error) {
        removeFiles(req.files);
        throw new Expresserror(error.details[0].message, 400);
    }

    // Hidden/control characters hatao
    const comment = String(value.review.comment)
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
        .replace(/\n{3,}/g, "\n\n")
        .trim();

    if (comment.length < 10) {
        removeFiles(req.files);
        throw new Expresserror("Review must be at least 10 characters", 400);
    }

    req.body.review = { rating: value.review.rating, comment };
    next();
};

// Signup validation: galti par wahi page dobara dikhta hai (error ke saath)
const validateSignup = (req, res, next) => {
    const { error, value } = signupSchema.validate(req.body, { abortEarly: true, stripUnknown: true });

    if (error) {
        return res.status(400).render("users/signup.ejs", {
            error: error.details[0].message,
            values: { username: String(req.body.username || "").slice(0, 30), email: String(req.body.email || "").slice(0, 254) }
        });
    }
    req.body = value;
    next();
};

// Login validation: sirf strings aage jayengi (NoSQL injection se bachav)
const validateLogin = (req, res, next) => {
    const { error, value } = loginSchema.validate(req.body, { abortEarly: true, stripUnknown: true });

    if (error) {
        return res.status(400).render("users/login.ejs", {
            error: error.details[0].message,
            values: { username: typeof req.body.username === "string" ? req.body.username.slice(0, 30) : "" }
        });
    }
    req.body = value;
    next();
};


// ---------- ID VALIDATION (galat ID par 500 ki jagah 404) ----------
app.param("id", (req, res, next, id) => {
    if (!mongoose.isValidObjectId(id)) {
        return next(new Expresserror("Listing Not Found", 404));
    }
    next();
});
app.param("reviewId", (req, res, next, reviewId) => {
    if (!mongoose.isValidObjectId(reviewId)) {
        return next(new Expresserror("Review Not Found", 404));
    }
    next();
});


// ---------- AUTH ROUTES ----------
const accountRouter = require("./routes/account.js")({ User, wrapAsync, Expresserror, isLoggedIn, setFlash, authLimiter, makeLimiter });

const botCheck = require("./services/botCheck.js");   // CAPTCHA only for risky login / signup attempts (off without Turnstile keys)
app.get("/signup", botCheck.guard("signup", "users/signup.ejs"), (req, res) => {
    if (req.isAuthenticated()) return res.redirect("/listings");
    res.render("users/signup.ejs", { error: null, values: {} });
});

app.post("/signup", authLimiter, botCheck.guard("signup", "users/signup.ejs"), validateSignup, storeReturnTo, wrapAsync(async (req, res, next) => {
    const { username, email, password } = req.body;
    const weak = await passwords.newPasswordError(password, { username, email });
    if (weak) return res.status(400).render("users/signup.ejs", { error: weak, values: { username, email } });

    try {
        const registeredUser = await User.create({ username, email, passwordSet: true });
        await authService.setPassword(registeredUser._id, password);

        req.login(registeredUser, async (err) => {
            if (err) return next(err);
            try { await security.startSession(req, res, registeredUser, "signup"); } catch (e) { return next(e); }
            try { await accountRouter.issueEmailVerification(registeredUser, req, { background: true }); } catch (e) { console.error("[verify mail]", e.message); }
            setFlash(req, "welcome-new", "Please verify your email (check your inbox).");   // shown as a greeting card (layouts/boilerplate.ejs)
            try { await security.saveSession(req); } catch (e) { return next(e); }   // stored before the browser follows the redirect
            res.redirect(safePath(res.locals.returnTo));
        });
    } catch (err) {
        let message = null;

        if (err.code === 11000) message = (err.keyPattern && err.keyPattern.username) ? "That username is already taken" : "An account with this email already exists";

        if (!message) throw err;

        res.status(409).render("users/signup.ejs", { error: message, values: { username, email } });
    }
}));

app.get("/login", botCheck.guard("login", "users/login.ejs"), (req, res) => {
    if (req.isAuthenticated()) return res.redirect("/listings");
    // /login?next=/listings/xyz => login ke baad wahin wapas
    if (typeof req.query.next === "string") req.session.returnTo = safePath(req.query.next);
    res.render("users/login.ejs", { error: null, values: {} });
});

app.post("/login", authLimiter, botCheck.guard("login", "users/login.ejs"), validateLogin, storeReturnTo, wrapAsync(async (req, res, next) => {
    const r = await authService.login(req.body.username, req.body.password);
    const user = r.user;
    if (!user) {
        security.log(req, r.error === "locked" ? "login_locked" : "login_failed", { user: r.uid, ok: false });
        botCheck.noteFailure(req);
        if (r.justLocked) {
            const owner = await User.findById(r.uid).select("username email");
            security.log(req, "account_locked", { user: r.uid, ok: false });
            await security.notify(req, owner, "several wrong passwords were tried on your account", ["Password login is paused for a short while. You can still use a passkey, Google/GitHub or \"Forgot password\"."]);
        }
        // Galat password aur "aisa user hai hi nahi" ka jawab ek jaisa (koi account ka pata na laga sake)
        const locked = r.error === "locked";
        return res.status(locked ? 429 : 401).render("users/login.ejs", {
            error: locked ? `Too many wrong attempts. Please wait ${r.minutes} minute${r.minutes === 1 ? "" : "s"} and try again, or use "Forgot password".`
                : "Incorrect username or password",
            values: { username: req.body.username }
        });
    }
    if (user.disabled) {
        security.log(req, "login_suspended", { user, ok: false });
        return res.status(403).render("users/login.ejs", { error: "This account has been suspended. Please contact support.", values: { username: req.body.username } });
    }

    // 2-step verification chalu hai: password sahi, lekin login tab tak nahi jab tak app ka code na aaye
    if (user.totpEnabled) {
        req.session.pending2fa = { uid: String(user._id), at: Date.now(), tries: 0, returnTo: res.locals.returnTo || null };
        return res.redirect("/login/2fa");
    }
    finishLogin(req, res, next, user, res.locals.returnTo, "", "password");
}));

// req.login gives the browser a NEW session id (an id planted before login is useless), then we record the login
function finishLogin(req, res, next, user, returnTo, extraMsg, method = "password", mfa = false) {
    req.login(user, async (err) => {
        if (err) return next(err);
        try { await security.startSession(req, res, user, method, { mfa }); } catch (e) { return next(e); }
        setFlash(req, "welcome", extraMsg || "");   // greeting card with the user's name (layouts/boilerplate.ejs)
        try { await security.saveSession(req); } catch (e) { return next(e); }   // stored before the browser follows the redirect
        res.redirect(safePath(returnTo));
    });
}

// 2-step verification ka code (5 minute, 5 koshish)
const pending2fa = (req) => {
    const p = req.session.pending2fa;
    if (!p || Date.now() - p.at > 5 * 60 * 1000) { delete req.session.pending2fa; return null; }
    return p;
};
app.get("/login/2fa", (req, res) => {
    if (req.isAuthenticated()) return res.redirect("/listings");
    if (!pending2fa(req)) { setFlash(req, "error", "Please log in again."); return res.redirect("/login"); }
    res.render("users/login2fa.ejs", { pageTitle: "Enter your code", error: null });
});
app.post("/login/2fa", authLimiter, wrapAsync(async (req, res, next) => {
    const p = pending2fa(req);
    if (!p) { setFlash(req, "error", "That took too long. Please log in again."); return res.redirect("/login"); }
    p.tries = (p.tries || 0) + 1;
    if (p.tries > 5) { delete req.session.pending2fa; setFlash(req, "error", "Too many wrong codes. Please log in again."); return res.redirect("/login"); }
    // Wrong codes count toward the same account lock as wrong passwords (restarting the login gives no extra tries)
    const waitMin = await authService.lockedMinutes(p.uid);
    if (waitMin) { delete req.session.pending2fa; setFlash(req, "error", `Too many wrong attempts. Please wait ${waitMin} minute${waitMin === 1 ? "" : "s"} and try again.`); return res.redirect("/login"); }
    const how = await accountRouter.checkSecondFactor(p.uid, req.body.code);
    if (!how) {
        const f = await authService.recordFailure(p.uid);
        security.log(req, "2fa_failed", { user: p.uid, ok: false });
        if (f.locked) { delete req.session.pending2fa; setFlash(req, "error", `Too many wrong attempts. Please wait ${f.minutes} minute${f.minutes === 1 ? "" : "s"} and try again.`); return res.redirect("/login"); }
        return res.status(401).render("users/login2fa.ejs", { pageTitle: "Enter your code", error: "That code didn't work. Try the newest code from your app, or a backup code." });
    }
    const user = await User.findById(p.uid);
    delete req.session.pending2fa;
    if (!user || user.disabled) { setFlash(req, "error", "This account can't log in right now."); return res.redirect("/login"); }
    let note = "";
    if (how === "backup") {
        const left = ((await User.findById(user._id).select("+totpBackup").lean()).totpBackup || []).length;
        note = `You used a backup code (${left} left).`;
        security.log(req, "2fa_backup_used", { user, meta: { left } });
    }
    await User.updateOne({ _id: user._id }, { $set: { failedLogins: 0 }, $unset: { lockUntil: 1 } });
    finishLogin(req, res, next, user, p.returnTo, note, "2fa", true);
}));

// ---------- Continue with Google / GitHub (services/oauth.js) ----------
const oauth = require("./services/oauth.js");
app.locals.oauthProviders = oauth.enabledList();   // login/signup par sirf chalu providers ke buttons
const oauthRedirect = (req, key) => (process.env.BASE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "") + `/auth/${key}/callback`;

app.get("/auth/:provider", authLimiter, (req, res) => {
    const key = req.params.provider;
    if (!oauth.enabled(key)) { setFlash(req, "error", "That sign-in option isn't available."); return res.redirect("/login"); }
    // Connecting Google/GitHub to an account gives a new way in: an old (maybe stolen) session must log in again first
    if (req.isAuthenticated() && !security.recentAuth(req)) {
        return req.logout(() => {
            req.session.returnTo = "/profile#connected";
            setFlash(req, "error", `For your safety, please log in again, then connect ${oauth.PROVIDERS[key].name}.`);
            res.redirect("/login");
        });
    }
    const s = oauth.start(key, oauthRedirect(req, key));
    req.session.oauth = { key, state: s.state, verifier: s.verifier, nonce: s.nonce, at: Date.now(), returnTo: req.session.returnTo || null, link: req.isAuthenticated() };
    res.redirect(s.url);
});

// Provider ke naam se ek saaf username (aage number lagta hai agar wo pehle se liya hua ho)
async function freeUsername(hint) {
    let base = String(hint || "").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20);
    if (base.length < 3) base = "guest" + base;
    for (let i = 0; i < 20; i++) {
        const name = i === 0 ? base : `${base}${crypto.randomInt(10, 99999)}`;
        if (!(await User.exists({ username: name }))) return name;
    }
    return "guest" + crypto.randomBytes(5).toString("hex");
}

app.get("/auth/:provider/callback", authLimiter, wrapAsync(async (req, res, next) => {
    const key = req.params.provider;
    const o = req.session.oauth;
    delete req.session.oauth;                                   // har login ka state sirf ek baar
    const fail = (msg, reason) => {
        if (reason) security.log(req, "oauth_failed", { user: req.user, ok: false, meta: { provider: oauth.PROVIDERS[key] ? key : "unknown", reason } });
        setFlash(req, "error", msg); res.redirect(o && o.link ? "/profile#connected" : "/login");
    };
    if (!oauth.enabled(key) || !o || o.key !== key || Date.now() - o.at > 10 * 60 * 1000 || !oauth.sameState(o.state, req.query.state)) {
        return fail("That sign-in link expired or was not started here. Please try again.", "bad_state");
    }
    if (req.query.error || typeof req.query.code !== "string" || req.query.code.length > 512) return fail("Sign-in was cancelled.", req.query.error ? "cancelled" : "bad_code");
    const name = oauth.PROVIDERS[key].name, field = key + "Id";
    let profile;
    try { profile = await oauth.finish(key, req.query.code, o.verifier, oauthRedirect(req, key), o.nonce); }
    catch (e) { console.error("[oauth]", key, e.message); return fail(`We couldn't sign you in with ${name}. Please try again.`, "exchange_failed"); }
    if (!profile.id) return fail(`We couldn't sign you in with ${name}. Please try again.`, "no_id");

    // Logged-in user "Connect" dabaye: isi account se jodo
    if (o.link && req.user) {
        const other = await User.findOne({ [field]: profile.id }).select("_id");
        if (other && !other._id.equals(req.user._id)) return fail(`This ${name} account is already connected to another Stayora account.`, "linked_elsewhere");
        await User.updateOne({ _id: req.user._id }, { $set: { [field]: profile.id } });
        security.log(req, "oauth_connected", { user: req.user, meta: { provider: key } });
        await security.notify(req, req.user, `${name} was connected to your account`, [`You can now log in with ${name}.`]);
        setFlash(req, "success", `${name} is now connected. You can use it to log in.`);
        return res.redirect("/profile#connected");
    }

    let user = await User.findOne({ [field]: profile.id });
    if (!user) {
        // Sirf provider ka VERIFIED email. Bina verified email ke kisi account se nahi jodte, na naya banate.
        if (!profile.email) return fail(`Your ${name} account has no verified email address. Please verify it with ${name}, or sign up with email and password.`, "no_verified_email");
        user = await User.findOne({ email: profile.email }).select("+passwordHash +hash");
        if (user) {
            const set = { [field]: profile.id, emailVerified: true };
            const update = { $set: set };
            // Is email ka account kabhi verify nahi hua: ho sakta hai kisi aur ne ye email daal ke account banaya ho.
            // Email ka asli maalik ab aaya hai, isliye us anjaan password ko hata do (aur purane logins band).
            if (!user.emailVerified) {
                Object.assign(set, { passwordSet: false, passwordChangedAt: new Date() });
                update.$unset = { passwordHash: 1, hash: 1, salt: 1 };
            }
            await User.updateOne({ _id: user._id }, update);
            // The unknown password is gone, so every login made with it ends too
            if (!user.emailVerified) await security.revokeOthers(user._id);
            user = await User.findById(user._id);
            security.log(req, "oauth_connected", { user, meta: { provider: key, byEmail: true, tookOver: !user.passwordSet } });
            await security.notify(req, user, `${name} was connected to your account`, [`It has the same verified email (${profile.email}), so we linked it.`]);
        } else {
            try {
                user = await User.create({ username: await freeUsername(profile.hint || profile.email.split("@")[0]), email: profile.email, name: profile.name,
                    emailVerified: true, passwordSet: false, [field]: profile.id });
            } catch (e) {
                if (e.code !== 11000) throw e;
                user = await User.findOne({ $or: [{ [field]: profile.id }, { email: profile.email }] });   // do tab ek saath: jo bana wahi lo
                if (!user) return fail(`We couldn't sign you in with ${name}. Please try again.`);
            }
        }
    }
    if (user.disabled) return fail("This account has been suspended. Please contact support.", "suspended");
    // 2-step verification Google/GitHub ke baad bhi lagta hai
    if (user.totpEnabled) {
        req.session.pending2fa = { uid: String(user._id), at: Date.now(), tries: 0, returnTo: o.returnTo, method: key };
        return res.redirect("/login/2fa");
    }
    finishLogin(req, res, next, user, o.returnTo, "", key);
}));

// Google/GitHub ko account se hatao. Aakhri login tareeka nahi hata sakte (warna account mein ghus hi na pao).
app.post("/profile/connected/:provider/remove", isLoggedIn, authLimiter, security.requireRecentAuth({ setFlash, wantsJson }), wrapAsync(async (req, res) => {
    const key = req.params.provider;
    if (!oauth.PROVIDERS[key]) throw new Expresserror("Not found", 404);
    const u = req.user, field = key + "Id";
    const others = Object.keys(oauth.PROVIDERS).filter(k => k !== key && u[k + "Id"]).length;
    if (!authService.hasPassword(u) && !others) {
        setFlash(req, "error", "Set a password first, so you can still log in after removing this.");
        return res.redirect("/profile#security");
    }
    await User.updateOne({ _id: u._id }, { $unset: { [field]: 1 } });
    security.log(req, "oauth_removed", { user: u, meta: { provider: key } });
    await security.notify(req, u, `${oauth.PROVIDERS[key].name} was removed from your account`);
    setFlash(req, "success", `${oauth.PROVIDERS[key].name} removed from your account.`);
    res.redirect("/profile#connected");
}));

// Logout POST hai (GET logout se koi bhi link ke zariye logout kara sakta tha)
app.post("/logout", wrapAsync(async (req, res, next) => {
    if (req.user) { await security.endCurrent(req); security.log(req, "logout", { user: req.user }); }
    req.logout((err) => {
        if (err) return next(err);
        setFlash(req, "success", "You've been logged out");
        res.redirect("/listings");
    });
}));


// ---------- LISTING ROUTES ----------

// HOME ROUTE
app.get('/', wrapAsync(async (req, res) => {
    const [latest, places, total, types] = await Promise.all([
        fetchCards({}, { _id: -1 }, 0, 8),
        cached("homePlaces", 60000, () => Listing.aggregate([
            { $match: { location: { $type: "string" }, ...VISIBLE } },
            { $group: { _id: { $toLower: "$location" }, name: { $first: "$location" }, country: { $first: "$country" }, count: { $sum: 1 }, image: { $first: "$image" }, images: { $first: "$images" } } },
            { $sort: { count: -1, _id: 1 } },
            { $limit: 6 }
        ])),
        cached("homeTotal", 60000, () => Listing.countDocuments(VISIBLE)),
        cached("homeTypes", 60000, () => Listing.aggregate([{ $match: { ...VISIBLE } }, { $group: { _id: "$category", count: { $sum: 1 } } }]))
    ]);
    res.render('home.ejs', { share: { path: "/" }, latest, places, types, totalListings: total, wishIds: wishIdsOf(req) });
}));



// SEARCH SUGGESTIONS (autocomplete dropdown). Sirf string query, regex escaped.
app.get("/api/suggest", suggestLimiter, wrapAsync(async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 60) : "";
    res.set("Cache-Control", "no-store");
    if (q.length < 2) return res.json({ items: [] });
    const words = wordsOf(q).map(wordRx);
    if (!words.length) return res.json({ items: [] });
    const rows = await Listing.find({ $and: wordConditions(q), ...VISIBLE })
        .select("title location country").limit(40).lean();
    const seen = new Set(), places = [], stays = [];
    for (const r of rows) {
        const place = [r.location, r.country].filter(Boolean).join(", ");
        if (place && words.every(rx => rx.test(place)) && !seen.has("p:" + place.toLowerCase())) {
            seen.add("p:" + place.toLowerCase());
            places.push({ type: "place", label: place, value: r.location || place });
        }
        if (r.title && words.some(rx => rx.test(r.title)) && !seen.has("t:" + r.title.toLowerCase())) {
            seen.add("t:" + r.title.toLowerCase());
            stays.push({ type: "stay", label: r.title, sub: place, value: r.title });
        }
    }
    res.json({ items: places.slice(0, 4).concat(stays.slice(0, 4)) });
}));

// INDEX ROUTE
// INDEX ROUTE: search + filters + sort + pagination
app.get("/listings", wrapAsync(async (req, res) => {
    const s = search.parseSearch(req.query);
    const { q, category, min, max, guests, sort, page } = s;
    // With dates: only stays that are free on every one of these nights
    const when = availability.datesOf(req.query), dates = when && !when.error ? when : null;
    const filter = { ...search.toFilter(s), ...(dates ? await availability.freeFilter(dates) : {}), ...VISIBLE };

    const sortStage = sort === "price_asc" ? { price: 1, _id: -1 } : sort === "price_desc" ? { price: -1, _id: -1 } : { _id: -1 };

    const [total, listings, catRows] = await Promise.all([
        Listing.countDocuments(filter),
        fetchCards(filter, sortStage, (page - 1) * LISTINGS_PER_PAGE, LISTINGS_PER_PAGE),
        cached("catCounts", 60000, () => Listing.aggregate([{ $match: VISIBLE }, { $group: { _id: "$category", n: { $sum: 1 } } }]))
    ]);
    if (dates) for (const l of listings) l.stayTotal = availability.totalFor(l, dates);
    const catCounts = {};
    let catAll = 0;
    for (const r of catRows) { catAll += r.n; if (r._id) catCounts[r._id] = r.n; }

    res.render('listings/index.ejs', {
        pageTitle: "Explore stays",
        share: seo.searchShare({ category, label: (CATEGORIES.find(c => c.key === category) || {}).label, page, filtered: !!(q || guests || when || s.amenities.length || min !== null || max !== null || s.bbox || sort !== "new" || req.query.view === "map") || !total }),
        catCounts,
        catAll,
        listings,
        total,
        page,
        totalPages: Math.max(1, Math.ceil(total / LISTINGS_PER_PAGE)),
        filters: { q, category, min: min === null ? "" : min, max: max === null ? "" : max, guests: guests || "", amenities: s.amenities.join(","), checkIn: dates ? dates.checkIn : "", checkOut: dates ? dates.checkOut : "", sort, bbox: req.query.bbox && s.bbox ? String(req.query.bbox) : "" },
        dates,
        dateError: when && when.error ? when.error : "",
        searchLabel: search.describe(s),
        view: req.query.view === "map" ? "map" : "list",
        wishIds: wishIdsOf(req)
    });
}));


// NEW ROUTE (login zaroori)
app.get("/listings/new", isLoggedIn, requireVerified, wrapAsync(async (req, res) => {
    res.render("listings/new.ejs", { pageTitle: "List your property" });
}));


// SHOW ROUTE
// Reviews page-wise aate hain (newest pehle), average/bars saare reviews se calculate hote hain
app.get("/listings/:id", wrapAsync(async (req, res) => {
    let { id } = req.params;

    const listing = await Listing.findById(id).populate("owner", "username avatar disabled");

    if (!listing) {
        throw new Expresserror("Listing Not Found", 404);
    }
    // Waiting for (or turned down in) admin review: only the owner and admins can open it
    const unapproved = Listing.notApproved(listing);
    if (unapproved && !(req.user && (req.user.role === "admin" || ownsListing(listing, req.user)))) throw new Expresserror("Listing Not Found", 404);

    const reviewIds = listing.toObject().reviews || [];
    const uid = req.user ? req.user._id : null;

    let limit = parseInt(req.query.rl, 10);
    if (!Number.isFinite(limit) || limit < REVIEWS_PAGE_SIZE) limit = REVIEWS_PAGE_SIZE;
    if (limit > REVIEWS_MAX_VISIBLE) limit = REVIEWS_MAX_VISIBLE;

    // Jagah full ho (ya guest ki chuni dates kisi ne le li) to "sorry" + milti-julti khaali jagahein
    const bookable = !!listing.owner && !listing.ownerSuspended && !listing.hidden && !unapproved;
    let wanted = null;
    if (typeof req.query.checkIn === "string" && typeof req.query.checkOut === "string") {
        const st = pricing.validateStay(req.query.checkIn, req.query.checkOut);
        if (!st.error) wanted = { checkIn: req.query.checkIn, checkOut: req.query.checkOut, nights: pricing.enumerateNights(st.checkIn, st.nights) };
    }
    // Reviews ke saath hi chalta hai (alag se intezaar nahi)
    const altWork = (async () => {
        const [sold, wantedFree] = await Promise.all([
            bookable ? alternatives.soldOutInfo(listing._id) : { soldOut: false },
            (bookable && wanted) ? bookingService.nightsFree(listing._id, wanted.nights) : true
        ]);
        const wantedTaken = !wantedFree;
        // Bina dates wali list 2 minute cache (har visitor par database se dobara nahi). Dates wali hamesha taaza.
        const similarStays = await (wantedTaken
            ? alternatives.similar({ listing, fetchCards, nights: wanted.nights, limit: 4 })
            : cached("similar:" + listing._id, 2 * 60 * 1000, () => alternatives.similar({ listing, fetchCards, limit: 4 }))
        ).catch(() => []);
        return { sold, wantedTaken, similarStays };
    })();

    const [reviews, grouped, alreadyReviewed, hasStay, { sold, wantedTaken, similarStays }] = await Promise.all([
        Review.find({ _id: { $in: reviewIds } }).sort({ createdAt: -1 }).limit(limit).lean(),
        Review.aggregate([
            { $match: { _id: { $in: reviewIds } } },
            { $group: { _id: "$rating", count: { $sum: 1 } } }
        ]),
        uid ? Review.exists({ _id: { $in: reviewIds }, author: uid }) : Promise.resolve(null),
        uid ? hasCompletedStay(uid, listing._id) : Promise.resolve(false),
        altWork
    ]);
    // Profile photos of the people who wrote these reviews
    const authorIds = [...new Set(reviews.filter(r => r.author).map(r => String(r.author)))];
    const reviewers = authorIds.length ? await User.find({ _id: { $in: authorIds }, avatar: { $exists: true } }).select("avatar disabled").lean() : [];
    const isOwner = !!(uid && listing.owner && String(listing.owner._id || listing.owner) === String(uid));
    const isAdmin = !!(req.user && req.user.role === "admin");
    const hasAddress = (isOwner || isAdmin) && (await stayGuide.added([listing._id])).size > 0;   // only the host and admins see whether it is there
    // Review control: apni listing par review nahi, aur (REVIEW_POLICY=stay) sirf wahi jo wahan ruka ho
    const reviewGate = !uid ? null : isOwner ? "owner" : (REVIEW_POLICY === "open" || hasStay) ? null : "no_stay";

    let count = 0, sum = 0;
    const dist = [5, 4, 3, 2, 1].map(n => {
        const row = grouped.find(g => g._id === n);
        const c = row ? row.count : 0;
        count += c;
        sum += c * n;
        return { n, c };
    });

    res.render('listings/show.ejs', {
        pageTitle: listing.title,
        share: unapproved ? null : seo.listingShare(listing),
        listing,
        pageReviews: reviews,
        reviewers: Object.fromEntries(reviewers.map(u => [String(u._id), u])),
        reviewStats: { count, avg: count ? sum / count : 0, dist },
        reviewsHasMore: reviews.length < count && limit < REVIEWS_MAX_VISIBLE,
        reviewsNextLimit: Math.min(limit + REVIEWS_PAGE_SIZE, REVIEWS_MAX_VISIBLE),
        canManage: ownsListing(listing, req.user),
        isWished: wishIdsOf(req).includes(String(listing._id)),
        userHasReviewed: !!alreadyReviewed,
        reviewGate,
        geo: (Number.isFinite(listing.lat) && Number.isFinite(listing.lng)) ? { lat: listing.lat, lng: listing.lng } : null,
        maxGuests: listing.guests || 2,
        isOwner,
        allowUnowned: ALLOW_UNOWNED,
        sold, wanted: wantedTaken ? wanted : null, similarStays,
        isAdmin, hasAddress
    });
}));


// CREATE ROUTE (login zaroori, owner = logged in user). Photos: form field "photos" (ek baar mein MAX_UPLOAD)
app.post("/listings", isLoggedIn, requireVerified, writeLimiter, uploadPhotos, validateListing, wrapAsync(async (req, res) => {
    const uploaded = await persistFiles(req.files);   // Cloudinary ho to cloud par, warna local disk
    const data = { ...req.body.listing };
    data.images = uploaded.map(url => ({ url, category: "other" }));
    // Photo ka link diya ho to wo bhi gallery mein (upload ke baad)
    if (photoUtil.okUrl(data.image) && /^https?:/i.test(data.image)) data.images.push({ url: data.image, category: "other" });
    data.image = data.images[0] ? data.images[0].url : undefined;
    if (!data.category) data.category = inferCategory(data);
    const geo = await geocode(data.location, data.country);   // map ke liye (fail ho to koi baat nahi)
    if (geo) { data.lat = geo.lat; data.lng = geo.lng; }

    const newListing = new Listing(data);
    newListing.owner = req.user._id;
    // Hosts' listings wait for an admin; an admin's own listing goes live straight away
    const isAdmin = req.user.role === "admin";
    newListing.approval = isAdmin ? "approved" : "pending";

    try {
        await newListing.save();
    } catch (e) {
        removeFiles(req.files);   // save fail hua to photos bhi hatao
        throw e;
    }

    clearCache();
    if (!isAdmin) await tellAdminsToReview(newListing, req.user, "New listing to review");
    setFlash(req, "success", isAdmin ? "Your listing is live!" : "Thanks! Your listing was sent for review. It will appear on Stayora after an admin approves it.");
    res.redirect(`/listings/${newListing._id}`);
}));


// Bell notification for every admin when a host's listing waits for approval. Never blocks saving the listing.
async function tellAdminsToReview(listing, host, title) {
    try {
        const admins = await User.find({ role: "admin", disabled: { $ne: true } }).select("_id").limit(20).lean();
        const who = (host && (host.name || host.username)) || "A host";
        await Promise.all(admins.map(a => notifySvc.notify(a._id, `listing:${listing._id}:review:${Date.now()}`,
            { kind: "listing", title, body: `${who}: ${listing.title || "a listing"}`, link: "/admin#approvals" })));
    } catch (e) { console.error("[notify] admin listing review:", e.message); }
}

// EDIT ROUTE (sirf owner)
app.get("/listings/:id/edit", isLoggedIn, isListingOwner, wrapAsync(async (req, res) => {
    let { id } = req.params;

    const listing = await Listing.findById(id);

    if (!listing) {
        throw new Expresserror("Listing Not Found", 404);
    }

    res.render("listings/edit.ejs", { listing, pageTitle: "Edit listing" });
}));


// UPDATE ROUTE (sirf owner). Nayi photos jodo, purani hatao, order aur har photo ki category badlo (total MAX_PHOTOS)
app.put("/listings/:id", isLoggedIn, writeLimiter, isListingOwner, uploadPhotos, validateListing, wrapAsync(async (req, res) => {
    let { id } = req.params;

    const existing = await Listing.findById(id).select("images image location country lat lng price approval");
    if (!existing) {
        removeFiles(req.files);
        throw new Expresserror("Listing Not Found", 404);
    }

    // Purani photos (sirf `image` wali bahut purani listing ki photo bhi isi list mein aa jaati hai)
    const oldPhotos = photoUtil.photosOf(existing);
    const oldUrls = oldPhotos.map(p => p.url);
    const byUrl = new Map(oldPhotos.map(p => [p.url, p]));
    const remove = new Set(req.body.removeImages || []);
    // Form mein har purani photo ki category imageOrder[] ke saath usi kram mein aati hai
    const sentOrder = req.body.imageOrder || [], sentCats = req.body.imageCategory || [];
    const catOf = new Map(sentOrder.map((u, i) => [u, sentCats[i]]).filter(([, c]) => c));
    // Host ne order badla ho to wahi order (anjaan / dohraye links ignore), baaki photos peeche usi kram mein
    const order = [...new Set(sentOrder.filter(u => byUrl.has(u)))];
    const kept = order.concat(oldUrls.filter(u => !order.includes(u)))
        .filter(u => !remove.has(u))
        .map(u => ({ ...byUrl.get(u), category: catOf.get(u) || byUrl.get(u).category }));
    // "Photo ka link" box: naya link ho to gallery mein jodo
    const link = req.body.listing.image;
    const linkPhoto = (photoUtil.okUrl(link) && /^https?:/i.test(link) && !byUrl.has(link)) ? { url: link, category: "other" } : null;
    if (kept.length + (req.files || []).length + (linkPhoto ? 1 : 0) > MAX_PHOTOS) {
        removeFiles(req.files);
        throw new Expresserror(`A listing can have at most ${MAX_PHOTOS} photos`, 400);
    }

    const added = await persistFiles(req.files);

    // owner/reviews kabhi form se change nahi honge (Joi unhe pehle hi hata deta hai)
    const data = { ...req.body.listing };
    delete data.owner;
    delete data.reviews;
    delete data.approval; delete data.rejectReason; delete data.reviewedAt;
    // A turned-down listing that the host fixed goes back to the admin
    const resubmit = existing.approval === "rejected";
    if (resubmit) { data.approval = "pending"; data.$unset = { rejectReason: 1 }; }
    data.images = kept.concat(added.map(url => ({ url, category: "other" })), linkPhoto ? [linkPhoto] : []);
    data.image = data.images[0] ? data.images[0].url : "";
    if (!data.category) data.category = inferCategory(data);
    if (existing.lat === undefined || existing.location !== data.location || existing.country !== data.country) {
        const geo = await geocode(data.location, data.country);
        if (geo) { data.lat = geo.lat; data.lng = geo.lng; }
    }

    let updatedListing;
    try {
        updatedListing = await Listing.findByIdAndUpdate(id, data, { runValidators: true, returnDocument: "after" });
    } catch (e) {
        removeFiles(req.files);
        throw e;
    }

    // Jo photos hata di gayi unki files bhi delete karo
    removeStored(oldUrls.filter(u => remove.has(u))).catch(() => { });

    clearCache();
    // Daam ghata to jinhone wishlist mein rakha unhe email (background mein, page dheema nahi)
    if (Number(updatedListing.price) < Number(existing.price)) await alerts.priceDropped(updatedListing, existing.price).catch(e => console.error("[price alert]", e.message));
    if (resubmit) await tellAdminsToReview(updatedListing, req.user, "Listing sent for review again");
    setFlash(req, "success", resubmit ? "Listing updated and sent for review again." : "Listing updated");
    res.redirect(`/listings/${updatedListing._id}`);
}));


// DELETE ROUTE (sirf owner)
// ONE-TO-MANY CASCADE: listing delete hone par uske saare reviews bhi automatically delete hote hain
// (jaise Instagram account delete hone par uski saari posts delete ho jati hain)
app.delete("/listings/:id", isLoggedIn, isListingOwner, writeLimiter, wrapAsync(async (req, res) => {
    let { id } = req.params;

    // Upcoming paid bookings hon to listing delete nahi ho sakti (guest ka paisa/plan fasega)
    const upcoming = await Booking.exists({ listing: id, status: "confirmed", checkOut: { $gt: pricing.todayIST() } });
    if (upcoming) throw new Expresserror("This listing has upcoming bookings. Cancel them first, then delete the listing.", 409);

    const photos = await deleteListing(id);   // reviews, wishlists, calendar aur unpaid holds bhi (services/listingDelete.js)
    if (!photos) throw new Expresserror("Listing Not Found", 404);
    await afterResponse("deleted listing's photos", () => removeStored(photos));   // sirf apni uploads; bahar ke links ko kuch nahi hota
    clearCache();
    setFlash(req, "success", "Listing deleted");
    res.redirect("/listings");
}));


// ---------- REVIEW ROUTES ----------

// The listing, if this user may write a review for it. Otherwise it throws the reason.
async function listingToReview(id, user) {
    const listing = await Listing.findById(id).select("reviews owner title");

    if (!listing) {
        throw new Expresserror("Listing Not Found", 404);
    }

    if (listing.owner && String(listing.owner) === String(user._id)) {
        throw new Expresserror("You can't review your own listing", 403);
    }
    if (REVIEW_POLICY === "stay" && !(await hasCompletedStay(user._id, listing._id))) {
        throw new Expresserror("Only guests who have stayed here can write a review", 403);
    }

    // Ek user, ek listing, ek review
    const already = await Review.exists({ _id: { $in: listing.toObject().reviews || [] }, author: user._id });

    if (already) {
        throw new Expresserror("You have already reviewed this stay", 409);
    }
    return listing;
}

// Photos are only taken in from someone who may write this review: nobody else can store files here
const reviewPhotos = wrapAsync(async (req, res, next) => {
    if (!req.is("multipart/form-data")) return next();
    await listingToReview(req.params.id, req.user);
    uploadReviewPhotos(req, res, next);
});

// POST: login zaroori. Review author ke saath save hoga aur listing se link hoga
app.post("/listings/:id/reviews", isLoggedIn, reviewPostLimiter, reviewPhotos, validateReview, wrapAsync(async (req, res) => {
    let { id } = req.params;
    let listing, review, photos = [];
    try {
        listing = await listingToReview(id, req.user);

        photos = await persistAll(req.files);

        review = await Review.create({
            ...req.body.review,
            name: req.user.username,
            author: req.user._id,
            listing: id,
            ...(photos.length ? { photos } : {})
        });

        // Atomic push (parallel requests mein bhi safe) + listing par max reviews ki limit
        const updated = await Listing.findOneAndUpdate(
            { _id: id, [`reviews.${MAX_REVIEWS_PER_LISTING - 1}`]: { $exists: false } },
            { $push: { reviews: review._id } }
        );

        if (!updated) throw new Expresserror("Unable to add review to this listing right now.", 409);
    } catch (err) {
        if (review) await Review.deleteOne({ _id: review._id }).catch(() => { });   // link nahi hua to orphan review hata do
        removeFiles(req.files);
        await removeStored(photos);
        // Unique index ne parallel duplicate pakda
        if (err.code === 11000) throw new Expresserror("You have already reviewed this stay", 409);
        throw err;
    }

    // Tell the host, so they can reply (Host dashboard > Guest reviews)
    if (listing.owner) await notify(listing.owner, "review:" + review._id, { kind: "listing", title: `New review${photos.length ? " with photos" : ""}: ${review.rating} out of 5`, body: `${listing.title}: ${review.comment}`, link: "/host#reviews" }).catch(e => console.error("[review notice]", e.message));

    // ?reviewed=1 se "thank you" toast, #reviews se seedha reviews section par
    const to = `/listings/${id}?reviewed=1${photos.length ? "&photos=" + photos.length : ""}#reviews`;
    if (wantsJson(req)) return res.json({ ok: true, to });   // public/js/review-form.js
    res.redirect(to);
}));


// DELETE: sirf review ka author (Review collection se bhi aur listing ke reviews array se bhi)
app.delete("/listings/:id/reviews/:reviewId", isLoggedIn, reviewDeleteLimiter, wrapAsync(async (req, res) => {
    let { id, reviewId } = req.params;

    const review = await Review.findById(reviewId).select("author");

    if (!review) {
        throw new Expresserror("Review Not Found", 404);
    }

    const isAuthor = review.author
        ? String(review.author) === String(req.user._id)
        : ALLOW_UNOWNED;   // purane author-less reviews

    if (!isAuthor && req.user.role !== "admin") {
        throw new Expresserror("You can only delete your own reviews", 403);
    }

    // Sirf tab pull hoga jab ye review isi listing ka ho
    const listing = await Listing.findOneAndUpdate(
        { _id: id, reviews: reviewId },
        { $pull: { reviews: reviewId } }
    );

    if (!listing) {
        throw new Expresserror("Review Not Found", 404);
    }

    const gone = await Review.findByIdAndDelete(reviewId).lean();
    if (gone && gone.photos) await afterResponse("deleted review's photos", () => removeStored(gone.photos));

    // Usi page par wapas, reviews section par, "deleted" toast ke saath
    res.redirect(`/listings/${id}?deleted=1#reviews`);
}));


// 404 ERROR HANDLING MIDDLEWARE
// Account (verify email, reset password, profile, OTP)
app.use(accountRouter);
// "Delete my account"
app.use(require("./routes/accountDelete.js")({ wrapAsync, isLoggedIn, setFlash, authLimiter }));
// Passkeys and recovery codes (other ways in when the password is forgotten)
app.use(require("./routes/recovery.js")({ User, wrapAsync, Expresserror, isLoggedIn, setFlash, authLimiter, makeLimiter, safePath }));
// Sessions list ("log out other devices") and the admin security log
app.use(require("./routes/security.js")({ User, wrapAsync, Expresserror, isLoggedIn, requireAdmin, requirePermission, setFlash }));

// Bookings, payments, e-ticket, trips
app.use(require("./routes/bookings.js")({ Listing, Booking, BookingNight, Payment, User, wrapAsync, Expresserror, isLoggedIn, requireVerified, setFlash, makeLimiter }));

// Host's reply to a review
app.use(require("./routes/reviewReply.js")({ User, Listing, Review, wrapAsync, Expresserror, isLoggedIn, setFlash, makeLimiter, safePath }));

// Guest adds photos to their posted review
app.use(require("./routes/reviewPhotos.js")({ Listing, Review, wrapAsync, Expresserror, isLoggedIn, makeLimiter, wantsJson }));

// Host dashboard + Admin panel
app.use(require("./routes/host.js")({ Listing, Review, Booking, BookingNight, wrapAsync, Expresserror, isLoggedIn, setFlash, safePath }));
app.use(require("./routes/admin.js")({ User, Listing, Booking, ContactMessage, wrapAsync, Expresserror, isLoggedIn, requireAdmin, requirePermission, setFlash }));
app.use(require("./routes/payouts.js")({ wrapAsync, Expresserror, isLoggedIn, requireAdmin, requirePermission, setFlash, makeLimiter }));   // after admin.js: its /admin checks and log run first

// Exact address, door code, WiFi: the host writes them here, the guest of a confirmed booking sees them
// Calendar links to and from other booking sites
app.use(require("./routes/calendarSync.js")({ Listing, wrapAsync, Expresserror, isLoggedIn, setFlash, makeLimiter }));
app.use(require("./routes/stayGuide.js")({ Listing, wrapAsync, Expresserror, isLoggedIn, setFlash, makeLimiter }));

// Guest <-> host messages + inbox
app.use(require("./routes/messages.js")({ Booking, User, wrapAsync, Expresserror, isLoggedIn, setFlash, makeLimiter }));
// "Ask the host": questions before a booking
app.use(require("./routes/questions.js")({ Listing, Booking, User, wrapAsync, Expresserror, isLoggedIn, requireVerified, setFlash, makeLimiter, VISIBLE }));

// Help & support tickets (user <-> Stayora), admin bulk reply, announcements
const supportRouter = require("./routes/support.js")({ User, Listing, Booking, wrapAsync, Expresserror, isLoggedIn, requireAdmin, requirePermission, setFlash, makeLimiter, safePath });
app.use(supportRouter);
app.use(require("./routes/care.js")({ Booking, wrapAsync, Expresserror, isLoggedIn, setFlash, makeLimiter, safePath, openTicket: supportRouter.openTicket }));

// Report, saved searches, price alerts, map search, language, cron
app.use(require("./routes/extras.js")({ Listing, User, wrapAsync, Expresserror, isLoggedIn, setFlash, safePath, makeLimiter, VISIBLE }));

// Wishlist
app.use(require("./routes/trip.js")({ Listing, wrapAsync, makeLimiter, VISIBLE }));
app.use(require("./routes/push.js")({ isLoggedIn, wrapAsync, makeLimiter }));
app.use(require("./routes/sharedLists.js")({ Listing, User, wrapAsync, Expresserror, isLoggedIn, setFlash, makeLimiter, fetchCards }));
app.use(require("./routes/wishlist.js")({ isLoggedIn, wrapAsync, Expresserror, writeLimiter, setFlash, safePath, Listing, User, fetchCards }));

// Footer pages (Help, Safety, Contact, Privacy, Terms ...)
const pageRoutes = require("./routes/pages.js");
app.use(pageRoutes);

// robots.txt and sitemap.xml for search engines
app.use(seo.seoRoutes({ Listing, VISIBLE, wrapAsync, cached, pages: pageRoutes.slugs, CATEGORY_KEYS }));

app.use((req, res, next) => {
    next(new Expresserror('Page Not Found', 404));
});


// ERROR HANDLING MIDDLEWARE
app.use((err, req, res, next) => {

    // Mongoose errors ko sahi status do
    if (err.name === "ValidationError") err.statusCode = 400;
    if (err.name === "CastError") err.statusCode = 404;

    const statusCode = err.statusCode || err.status || 500;

    // Andar ki detail user ko nahi dikhani (sirf console mein)
    if (statusCode >= 500) {
        monitor.capture(err, { req, area: /^\/(webhooks|bookings\/[^/]+\/pay)/.test(req.path) ? "payment" : /^\/(bookings|listings\/[^/]+\/book)/.test(req.path) ? "booking" : "http" });
        if (!err.expose) err.message = "Oh No, Something Went Wrong!";   // expose: our own message, written for the user (utils/storage.js)
        err.requestId = req.id;   // shown on the error page, so a user can quote it to support
    }
    err.statusCode = statusCode;

    if (res.headersSent) return next(err);

    // Browser ki fetch() calls (price, wishlist, payment confirm) JSON maangti hain: unhe error bhi JSON mein do,
    // taaki page asli wajah dikhaye ("Too many requests...") na ki "Network problem". Normal pages ko HTML.
    if (wantsJson(req)) return res.status(statusCode).json({ ok: false, message: err.message });

    res.status(statusCode).render('error.ejs', { err });

});

process.on("unhandledRejection", (reason) => monitor.capture(reason instanceof Error ? reason : new Error(String(reason)), { area: "http", meta: { kind: "unhandledRejection" } }));


// START SERVER AFTER DATABASE CONNECTION
// start() ko `node app.js` bhi chalata hai aur cluster.js ke har worker bhi (multi-core / multi-server scaling).
function start() {
    return main()
        .then(() => {
            const server = app.listen(PORT, () => {
                console.log(`Server is running on port ${PORT} (pid ${process.pid})`);
            });
            server.keepAliveTimeout = 65000;   // load balancer (nginx/ALB) ke idle timeout se zyada, taaki 502 na aaye

            // Payment hold ki expire hui dates har minute saaf (har worker karta hai, kaam idempotent hai)
            const sweeper = setInterval(() => bookingService.sweepExpired().catch(e => console.error("[sweep]", e.message)), 60 * 1000);
            sweeper.unref();
            // Reminder emails aur saved search alerts har 10 minute (har email sirf ek baar jata hai, kai workers ho tab bhi)
            const alertTimer = setInterval(() => alerts.runAll().catch(e => console.error("[alerts]", e.message)), 10 * 60 * 1000);
            alertTimer.unref();
            // Payment + refund reconciliation every 15 minutes (a database lease lets only one worker run it at a time)
            const reconTimer = setInterval(() => require("./services/reconcile.js").run().catch(e => monitor.capture(e, { area: "reconcile" })), 15 * 60 * 1000);
            reconTimer.unref();
            // Background jobs (email retries) every minute; each job is claimed with a lease, so workers don't collide
            const jobTimer = setInterval(() => require("./services/jobs.js").runDue().catch(e => monitor.capture(e, { area: "job" })), 60 * 1000);
            jobTimer.unref();

            // Graceful shutdown: deploy/restart par chalti requests poori hone do, phir band karo
            const shutdown = (signal) => {
                console.log(`${signal} mila, server band ho raha hai...`);
                clearInterval(sweeper);
                clearInterval(alertTimer);
                clearInterval(reconTimer);
                clearInterval(jobTimer);
                server.close(async () => {
                    try { await mongoose.connection.close(); } catch (e) { /* ignore */ }
                    process.exit(0);
                });
                setTimeout(() => process.exit(1), 10000).unref();   // atak jaye to 10s baad zabardasti band
            };
            process.on("SIGTERM", () => shutdown("SIGTERM"));
            process.on("SIGINT", () => shutdown("SIGINT"));
            return server;
        })
        .catch((err) => {
            console.error("Database connection failed:", err.message);
            process.exit(1);   // hosting platform ko pata chale ki app start nahi hui
        });
}

// sirf `node app.js` se chalne par; tests app ko require karke khud chalate hain, cluster.js start() call karta hai
if (require.main === module) start();

// Serverless (Vercel) ke liye: har request se pehle database ek baar connect ho. Vercel ka Express preset app.js ko
// khud bhi function ki tarah chalata hai aur default export ek function maangta hai, isliye export yahi handler hai.
// app, main, start isi par rakhe hain: tests, cluster.js aur api/index.js inhe pehle jaisa use karte hain.
let ready = null;
// Vercel har request par apne "helpers" seedhe req/res par lagata hai (res.redirect, res.status, res.json, req.query,
// req.body...). Ye Express ke apne functions ko chhupa dete hain: Vercel ka res.redirect 307 bhejta hai, jisse login ke
// baad browser POST dobara bhejta tha ("listing is required"). Express ko dene se pehle inhe hata do.
const VERCEL_RES_HELPERS = ["status", "send", "json", "redirect", "setDraftMode", "setPreviewData", "clearPreviewData", "revalidate"];
const VERCEL_REQ_HELPERS = ["query", "cookies", "body"];
function dropOwn(obj, keys) {
    for (const k of keys) {
        if (Object.prototype.hasOwnProperty.call(obj, k)) { try { delete obj[k]; } catch (e) { /* ignore */ } }
    }
}
function handler(req, res) {
    dropOwn(res, VERCEL_RES_HELPERS);
    dropOwn(req, VERCEL_REQ_HELPERS);
    if (!ready) ready = main().catch((e) => { ready = null; throw e; });
    ready.then(() => app(req, res), (e) => {
        console.error("[vercel] database connect nahi hua:", e.message);
        res.statusCode = 503;
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.end("Database unavailable. Check MONGO_URL and Atlas Network Access (0.0.0.0/0).");
    });
}
handler.app = app;
handler.main = main;
handler.migratePhotos = migratePhotos;
handler.start = start;
module.exports = handler;
