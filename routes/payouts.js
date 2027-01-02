// Host payouts (services/payouts.js).
//   /host/payouts    the host: what is ready, where the money goes, what was sent
//   /admin/payouts   super and finance admins: start a payout, make the transfer outside Stayora, write its reference here
const express = require("express");
const mongoose = require("mongoose");
const V = require("../utils/validators.js");
const pricing = require("../utils/pricing.js");
const { sendCsv } = require("../utils/csv.js");
const security = require("../services/security.js");
const payouts = require("../services/payouts.js");
const Payout = require("../Models/payout.js");
const User = require("../Models/user.js");

const inr = (n) => "₹" + (Number(n) || 0).toLocaleString("en-IN");

module.exports = function ({ wrapAsync, Expresserror, isLoggedIn, requireAdmin, requirePermission, setFlash, makeLimiter }) {
    const router = express.Router();
    const limiter = makeLimiter(20, 10 * 60 * 1000);
    const parse = (schema, src) => schema.validate(src || {}, { abortEarly: true, stripUnknown: true });
    const no = () => false;

    // ---------- host ----------
    // Any login may look. Bank details can only be changed soon after logging in, so an old or stolen session can't redirect the money.
    const recent = security.requireRecentAuth({ setFlash, wantsJson: no, back: "/host/payouts" });
    const toDetails = "/host/payouts#details";

    router.get("/host/payouts", isLoggedIn, wrapAsync(async (req, res) => {
        const details = req.user.payout && req.user.payout.method ? req.user.payout : null;
        res.set("Cache-Control", "no-store");
        res.render("host/payouts.ejs", { pageTitle: "Payouts", money: await payouts.forHost(req.user._id), details, loggedInLately: security.recentAuth(req), today: pricing.todayIST() });
    }));
    router.post("/host/payouts/login", isLoggedIn, recent, (req, res) => res.redirect(toDetails));

    router.post("/host/payouts/details", isLoggedIn, limiter, recent, wrapAsync(async (req, res) => {
        const { error, value } = parse(V.payoutDetails, req.body);
        if (error) { setFlash(req, "error", error.details[0].message + "."); return res.redirect(toDetails); }
        const had = !!(req.user.payout && req.user.payout.method);
        const d = await payouts.saveDetails(req.user, value);
        await security.log(req, "payout_details", { user: req.user, meta: { method: d.method, hint: d.hint } });
        await security.notify(req, req.user, had ? "the bank details for your payouts were changed" : "bank details for your payouts were added", ["Now: " + payouts.place(d)]);
        setFlash(req, "success", `Saved. We send your money to your ${payouts.place(d)}.`);
        res.redirect(toDetails);
    }));

    router.post("/host/payouts/details/remove", isLoggedIn, limiter, recent, wrapAsync(async (req, res) => {
        if (req.user.payout && req.user.payout.method) {
            await payouts.removeDetails(req.user);
            await security.log(req, "payout_details", { user: req.user, meta: { removed: true } });
            await security.notify(req, req.user, "the bank details for your payouts were removed");
        }
        setFlash(req, "success", "Your bank details are removed. We can't send you money until you add new ones.");
        res.redirect(toDetails);
    }));

    // ---------- admin ----------
    const admin = [isLoggedIn, requireAdmin, requirePermission("payouts.manage")];
    // Starting, sending and "came back" need a fresh login, like refunds do
    const fresh = security.requireRecentAuth({ setFlash, wantsJson: no, back: "/admin/payouts" });
    const idOf = (req) => { if (!mongoose.isValidObjectId(req.params.id)) throw new Expresserror("Payout not found", 404); return req.params.id; };
    const back = (res, hash = "") => res.redirect("/admin/payouts" + hash);
    // A rule said no (409, 400): say why on the page. Anything else is a real error.
    const tell = (fn) => wrapAsync(async (req, res) => {
        try { await fn(req, res); } catch (e) {
            if (![400, 404, 409].includes(e.statusCode)) throw e;
            setFlash(req, "error", e.message); back(res);
        }
    });

    router.get("/admin/payouts", ...admin, wrapAsync(async (req, res) => {
        const [rows, open, done] = await Promise.all([
            payouts.waiting(),
            Payout.find({ status: "open" }).select("+to.enc").sort({ createdAt: 1 }).limit(100).lean(),
            Payout.find({ status: { $ne: "open" } }).sort({ updatedAt: -1 }).limit(50).lean()
        ]);
        const lately = security.recentAuth(req);
        const [hosts, tickets] = await Promise.all([
            User.find({ _id: { $in: open.map(p => p.host) } }).select("username payout.at").lean(),
            payouts.tickets(open.flatMap(p => p.stays.map(s => s.booking)))
        ]);
        for (const p of open) {
            const h = hosts.find(x => String(x._id) === String(p.host));
            p.username = h && h.username;
            p.changed = !h || !h.payout || !h.payout.at || h.payout.at > p.createdAt;              // the host changed the bank details after this was started
            p.full = lately ? payouts.open(p.to.enc) : null;
            p.tickets = tickets.filter(t => p.stays.some(s => String(s.booking) === String(t.booking)));
            delete p.to.enc;
        }
        for (const x of rows) x.no = x.check ? "These payments need a check first (Operations)." : x.open ? "A payout to this host is already started." : payouts.blocked(x.host, x.test, req.user, x.returnedAt);
        res.set("Cache-Control", "no-store");
        res.render("admin/payouts.ejs", { pageTitle: "Payouts", rows, open, done, lately });
    }));

    router.get("/admin/payouts.csv", ...admin, wrapAsync(async (req, res) => {
        const list = await Payout.find().sort({ createdAt: -1 }).limit(20000).lean();
        const day = (d) => d ? pricing.toISO(pricing.todayIST(new Date(d))) : "";
        sendCsv(res, `stayora-payouts-${day(new Date())}.csv`, ["Payout", "Real money", "Host", "Amount", "Stays", "Status", "Sent to", "Reference", "Started on", "Started by", "Sent on", "Recorded by", "Closed on", "Note"],
            list.map(p => [p.code, p.test ? "no (test)" : "yes", p.hostName, p.amount, p.stays.map(s => s.code).join(" "), p.status, p.to ? p.to.hint : "", p.reference, day(p.createdAt), p.startedName, day(p.sentAt), p.sentName, day(p.closedAt), p.note]));
    }));

    router.post("/admin/payouts/login", ...admin, fresh, (req, res) => back(res));

    router.post("/admin/payouts/start", ...admin, fresh, tell(async (req, res) => {
        const body = req.body || {}, test = body.kind === "test";
        if (!["test", "real"].includes(body.kind) || !mongoose.isValidObjectId(body.host)) throw new Expresserror("Host not found", 404);
        const p = await payouts.start({ hostId: body.host, test, admin: req.user });
        security.log(req, "payout_started", { user: req.user, meta: { payout: p.code, amount: p.amount, test } });
        setFlash(req, "success", test ? `${p.code} started: ${inr(p.amount)}. This is a test payout, so don't send any real money.` : `${p.code} started. Now send ${inr(p.amount)} from your bank or UPI app, then write the reference here.`);
        back(res, "#" + p.code);
    }));

    router.post("/admin/payouts/:id/sent", ...admin, fresh, tell(async (req, res) => {
        const { error, value } = parse(V.payoutSent, req.body);
        if (error) throw new Expresserror(error.details[0].message + ".", 400);
        const p = await payouts.sent({ id: idOf(req), admin: req.user, reference: value.reference });
        security.log(req, "payout_sent", { user: req.user, meta: { payout: p.code, amount: p.amount, test: p.test } });
        setFlash(req, "success", `${p.code} is marked as sent. ${p.hostName} got a message.${p.test ? " Test payout: no real money." : ""}`);
        back(res);
    }));

    router.post("/admin/payouts/:id/cancel", ...admin, tell(async (req, res) => {
        const p = await payouts.cancel({ id: idOf(req), admin: req.user });
        setFlash(req, "success", `${p.code} is cancelled. Nothing was sent, and the stays are ready again.`);
        back(res);
    }));

    router.post("/admin/payouts/:id/returned", ...admin, fresh, tell(async (req, res) => {
        const { error, value } = parse(V.payoutNote, req.body);
        if (error) throw new Expresserror(error.details[0].message + ".", 400);
        const p = await payouts.returned({ id: idOf(req), admin: req.user, note: value.note });
        security.log(req, "payout_returned", { user: req.user, meta: { payout: p.code, amount: p.amount, test: p.test } });
        setFlash(req, "success", `${p.code} is marked as sent back. ${p.hostName} was asked to check the bank details.`);
        back(res);
    }));

    router.post("/admin/payouts/ask", ...admin, tell(async (req, res) => {
        if (!mongoose.isValidObjectId((req.body || {}).host)) throw new Expresserror("Host not found", 404);
        const done = await payouts.ask(req.body.host);
        setFlash(req, done ? "success" : "error", done ? "We asked the host for the bank details (email and notification)." : "This host was already asked this month.");
        back(res);
    }));

    return router;
};
