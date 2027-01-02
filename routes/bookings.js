// Booking routes: availability, quote, reserve, checkout (Razorpay / sandbox), cancel, trips, e-ticket PDF, QR verify, check-in.
const express = require("express");
const mongoose = require("mongoose");
const QRCode = require("qrcode");
const V = require("../utils/validators.js");
const pricing = require("../utils/pricing.js");
const payments = require("../services/payments.js");
const svc = require("../services/bookingService.js");
const refunds = require("../services/refunds.js");
const refundParts = require("../services/refundParts.js");
const dateChange = require("../services/dateChange.js");
const payouts = require("../services/payouts.js");
const stayGuide = require("../services/stayGuide.js");
const DateMove = require("../Models/dateMove.js");
const RefundPart = require("../Models/refundPart.js");
const { buildSlip, buildInvoice, invoiceNumber, verifyUrl } = require("../utils/pdf.js");
const { codeSig, safeEqual } = require("../utils/crypto.js");
const { canChat } = require("./messages.js");
const WebhookEvent = require("../Models/paymentWebhookEvent.js");
const { settleRazorpay } = require("../services/settlement.js");

const isProd = process.env.NODE_ENV === "production";
const baseUrl = (req) => (process.env.BASE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
const validId = (id) => mongoose.isValidObjectId(id);
const inr = (n) => "₹" + (Number(n) || 0).toLocaleString("en-IN");

module.exports = function ({ Listing, Booking, BookingNight, Payment, User, wrapAsync, Expresserror, isLoggedIn, requireVerified, setFlash, makeLimiter }) {
    const router = express.Router();
    const readLimiter = makeLimiter(120, 60 * 1000);
    const bookLimiter = makeLimiter(12, 10 * 60 * 1000);
    const payLimiter = makeLimiter(20, 10 * 60 * 1000);
    const changeLimiter = makeLimiter(20, 10 * 60 * 1000);
    const cancelLimiter = makeLimiter(20, 10 * 60 * 1000);

    const parse = (schema, src) => schema.validate(src, { abortEarly: true, stripUnknown: true });

    // Booking sirf uske guest / host / admin ko dikhti hai. Baaki sab ko "Not found" (ki booking hai ya nahi, ye bhi nahi batate)
    async function loadBooking(req, { guestOnly = false, hostOnly = false } = {}) {
        if (!validId(req.params.id)) throw new Expresserror("Booking not found", 404);
        const b = await Booking.findById(req.params.id);
        if (!b) throw new Expresserror("Booking not found", 404);
        const uid = String(req.user._id);
        const isGuest = String(b.guest) === uid, isHost = !!b.host && String(b.host) === uid, isAdmin = req.user.role === "admin";
        if (guestOnly ? !isGuest : hostOnly ? !(isHost || isAdmin) : !(isGuest || isHost || isAdmin)) throw new Expresserror("Booking not found", 404);
        return { b, role: isGuest ? "guest" : isHost ? "host" : "admin", isGuest, isHost, isAdmin };
    }

    // ---------- Calendar + quote (JSON) ----------
    router.get("/listings/:id/availability", readLimiter, wrapAsync(async (req, res) => {
        if (!validId(req.params.id)) throw new Expresserror("Listing Not Found", 404);
        const from = pricing.todayIST(), to = pricing.addDays(from, pricing.RULES.MAX_ADVANCE_DAYS + pricing.RULES.MAX_NIGHTS + 1);
        const unavailable = await svc.unavailableNights(req.params.id, from, to);
        res.set("Cache-Control", "no-store");
        res.json({ unavailable, today: pricing.toISO(from), maxNights: pricing.RULES.MAX_NIGHTS, maxDate: pricing.toISO(pricing.addDays(from, pricing.RULES.MAX_ADVANCE_DAYS)) });
    }));

    router.get("/listings/:id/quote", readLimiter, wrapAsync(async (req, res) => {
        res.set("Cache-Control", "no-store");
        if (!validId(req.params.id)) throw new Expresserror("Listing Not Found", 404);
        const { error, value } = parse(V.quote, req.query);
        if (error) return res.json({ ok: false, message: "Choose your check-in and checkout dates." });
        const stay = pricing.validateStay(value.checkIn, value.checkOut);
        if (stay.error) return res.json({ ok: false, message: stay.error });
        const listing = await Listing.findById(req.params.id).select("price weekendPrice weeklyDiscount minNights guests ownerSuspended hidden owner approval");
        if (!listing) throw new Expresserror("Listing Not Found", 404);
        if (!listing.owner) return res.json({ ok: false, message: "This is a demo listing and can't be booked." });
        if (listing.ownerSuspended || listing.hidden || Listing.notApproved(listing)) return res.json({ ok: false, message: "This listing isn't taking bookings right now." });
        if (value.guests > (listing.guests || 2)) return res.json({ ok: false, message: `This place hosts up to ${listing.guests || 2} guests.` });
        const minN = Number(listing.minNights) || 1;
        if (stay.nights < minN) return res.json({ ok: false, message: `This place needs a stay of at least ${minN} nights.` });
        const free = await svc.nightsFree(listing._id, pricing.enumerateNights(stay.checkIn, stay.nights));
        const plain = pricing.quoteFor(listing, stay);
        // Coupon galat ho to bhi price dikhao, saath mein coupon ki galti batao
        let q = plain, couponError;
        if (value.coupon) {
            try {
                const c = await svc.coupons.check(value.coupon, req.user || null, plain);
                q = pricing.quoteFor(listing, stay, c);
            } catch (e) {
                if (!(e.statusCode && e.statusCode < 500)) throw e;
                couponError = e.message;
            }
        }
        res.json({ ok: true, available: free, ...q, couponError });
    }));

    // ---------- Reserve ----------
    router.post("/listings/:id/book", isLoggedIn, requireVerified, bookLimiter, wrapAsync(async (req, res) => {
        if (!validId(req.params.id)) throw new Expresserror("Listing Not Found", 404);
        const { error, value } = parse(V.book, req.body);
        const back = `/listings/${req.params.id}`;
        if (error) { setFlash(req, "error", error.details[0].message); return res.redirect(back); }
        const stay = pricing.validateStay(value.checkIn, value.checkOut);
        if (stay.error) { setFlash(req, "error", stay.error); return res.redirect(back); }

        const listing = await Listing.findById(req.params.id);
        if (!listing) throw new Expresserror("Listing Not Found", 404);
        try {
            const booking = await svc.createBooking({ listing, user: req.user, stay, guests: value.guests, note: value.note, couponCode: value.coupon });
            return res.redirect(`/bookings/${booking._id}/checkout`);
        } catch (e) {
            // Dates kisi aur ne le li: wapas listing par, unhi dates ke liye milti-julti khaali jagahein dikhao
            if (e.statusCode === 409 && /just taken/.test(e.message)) {
                setFlash(req, "error", "Sorry, those dates were just booked by someone else. Here are similar places that are free on your dates.");
                return res.redirect(`${back}?checkIn=${value.checkIn}&checkOut=${value.checkOut}#similar`);
            }
            if (e.statusCode && e.statusCode < 500) { setFlash(req, "error", e.message); return res.redirect(back); }
            throw e;
        }
    }));

    // ---------- Checkout ----------
    router.get("/bookings/:id/checkout", isLoggedIn, wrapAsync(async (req, res) => {
        // Razorpay opens bank pages (netbanking, some cards) in a popup from its checkout window.
        // The site-wide "same-origin" opener policy cuts that popup off and it stays blank, so this page allows popups.
        res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
        const { b } = await loadBooking(req, { guestOnly: true });
        if (b.status === "confirmed") return res.redirect(`/bookings/${b._id}`);
        if (payments.UNAVAILABLE) {
            setFlash(req, "error", "Payments are paused for a moment while we fix a problem. No money has been taken. Please try again later.");
            return res.redirect(`/bookings/${b._id}`);
        }
        if (pricing.stageOf(b) !== "pending_payment") {
            await svc.sweepExpired();
            setFlash(req, "error", "Your hold on these dates expired. Please choose your dates again.");
            return res.redirect(`/listings/${b.listing}`);
        }
        await showCheckout(req, res, b);
    }));

    // The payment page: for a new booking, or (move) for the difference when other dates cost more.
    async function showCheckout(req, res, b, move = null) {
        // Demo (sample) listing: always the test checkout, so no real money is taken for a stay that doesn't exist
        const demo = await demoCheckout(b);
        if (demo || payments.MODE !== "razorpay") return checkoutPage(res, { b, move, demo, mode: "sandbox" });
        // One order per booking (or change of dates) and amount: a reload or a retry after a failed attempt reuses it (Razorpay
        // lets the guest try again on the same order), so the same booking can't collect two orders' worth of money.
        // The amount always comes from our own records, never from the browser.
        const amount = move ? move.diff : b.total;
        let pay = await Payment.findOne({ booking: b._id, provider: "razorpay", status: { $in: ["created", "failed", "pending", "authorized"] }, amount, ...(move ? { move: move._id } : {}) }).sort({ createdAt: -1 });
        if (pay && ["pending", "authorized"].includes(pay.status)) {
            setFlash(req, "success", "Your bank has approved a payment for this booking and we're waiting for it to complete. This page will update shortly. Please don't pay again.");
            return res.redirect(`/bookings/${b._id}`);
        }
        if (!pay) {
            const o = await payments.createOrder({ amountRupees: amount, receipt: b.code + (move ? "-N" : ""), notes: { booking: String(b._id), test_mode: payments.TEST ? "yes" : "no", ...(move ? { for: "new dates" } : {}) } });
            pay = await Payment.create({ booking: b._id, user: req.user._id, provider: "razorpay", providerOrderId: o.id, amount, status: "created", test: payments.TEST, ...(move ? { move: move._id } : {}) });
        }
        checkoutPage(res, { b, move, demo, mode: "razorpay", order: { id: pay.providerOrderId, amountPaise: Math.round(amount * 100), keyId: process.env.RAZORPAY_KEY_ID } });
    }
    /** @param {any} res @param {{ b: any, move?: any, demo: boolean, mode: string, order?: any, error?: string, status?: number }} p */
    const checkoutPage = (res, { b, move, demo, mode, order = null, error = null, status = 200 }) => res.status(status).render("bookings/checkout.ejs", {
        pageTitle: move ? "Pay for your new dates" : "Confirm and pay", booking: b, move, mode, order, testMode: demo || payments.TEST, demo, banks: payments.BANKS, wallets: payments.WALLETS,
        msLeft: Math.max(0, new Date((move || b).holdExpiresAt || 0).getTime() - Date.now()), error
    });

    // With real payments on, bookings on demo (sample) listings still use the test checkout.
    // Either flag is enough: a booking made as a demo stays a demo, and so does one whose listing became a demo later.
    async function demoCheckout(b) {
        if (!payments.LIVE) return false;
        return !!(b.demo || await Listing.exists({ _id: b.listing, demo: true }));
    }

    // Sandbox (test) payment: for a booking, or for other dates that cost more
    const paySandbox = (forMove) => wrapAsync(async (req, res) => {
        if (payments.UNAVAILABLE) throw new Expresserror("Not found", 404);
        const { b } = await loadBooking(req, { guestOnly: true });
        // Live mode: the test checkout is only for demo listings. A real listing must be paid through Razorpay.
        const demo = await demoCheckout(b);
        if (payments.MODE !== "sandbox" && !demo) throw new Expresserror("Not found", 404);
        const { error, value } = parse(V.sandboxPay, req.body);
        const move = forMove ? await dateChange.waiting(b) : null;
        const rerender = (msg, status = 400) => checkoutPage(res, { b, move, demo, mode: "sandbox", error: msg, status });
        if (forMove ? !move : b.status === "confirmed") return forMove ? noMove(req, res, b) : res.redirect(`/bookings/${b._id}`);
        if (!move && pricing.stageOf(b) !== "pending_payment") { setFlash(req, "error", "Your hold on these dates expired. Please choose your dates again."); return res.redirect(`/listings/${b.listing}`); }
        if (error) return rerender("Please fill in your payment details.");

        const r = payments.sandboxCharge(value);
        if (!r.ok) {
            await svc.recordPayment({ booking: b, user: req.user, provider: "sandbox", method: r.method, brand: r.brand, last4: r.last4, status: "failed", failureReason: r.reason, move });
            if (move) return rerender(`${r.reason} Your payment could not be completed, so your booking keeps its old dates. This is test mode: no real money was charged.`, 402);
            await svc.notifyPaymentFailed(b, r.reason).catch(e => console.error("[notify]", e.message));
            return rerender(`${r.reason} Your payment could not be completed, so no booking has been confirmed. This is test mode: no real money was charged.`, 402);
        }
        const pay = await svc.recordPayment({ booking: b, user: req.user, provider: "sandbox", orderId: "order_sbx_" + b.code, paymentId: r.paymentId, method: r.method, brand: r.brand, last4: r.last4, status: "paid", move });
        const done = await svc.confirmPaid(b._id, pay);
        if (move) { setFlash(req, done.moved ? "success" : "error", movedText(done) + " This was a test payment: no real money was charged."); return res.redirect(`/bookings/${b._id}`); }
        setFlash(req, "success", demo ? "Demo booking confirmed. This was a test payment: no real money was charged, and this sample place can't really be stayed at."
            : "Payment successful. Your booking is confirmed!");
        res.redirect(`/bookings/${b._id}?paid=1`);
    });
    router.post("/bookings/:id/pay/sandbox", isLoggedIn, payLimiter, paySandbox(false));
    router.post("/bookings/:id/change-dates/pay/sandbox", isLoggedIn, payLimiter, paySandbox(true));
    // The result of paying for other dates, in words
    const movedText = (r) => r.moved ? "Payment successful. Your dates are changed! The new e-ticket is on this page and on its way to your email."
        : "These dates could not be booked any more, so your payment goes back to you in full. Your booking keeps its old dates.";

    router.post("/bookings/:id/pay/razorpay", isLoggedIn, payLimiter, express.json({ limit: "5kb" }), wrapAsync(async (req, res) => {
        const { b } = await loadBooking(req, { guestOnly: true });
        const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body || {};
        if (![orderId, paymentId, signature].every(x => typeof x === "string" && x.length < 100)) return res.status(400).json({ ok: false, message: "Invalid payment data." });
        const mine = await Payment.findOne({ booking: b._id, providerOrderId: orderId }).select("move").lean();   // ye order isi booking ka hona chahiye
        if (!mine || !payments.verifyCheckoutSignature({ orderId, paymentId, signature })) return res.status(400).json({ ok: false, message: "Payment could not be verified." });
        const settled = await settleRazorpay({ orderId, paymentId });
        if (!settled) {
            // Paisa abhi capture nahi hua (ya bank se confirm ho raha hai). Webhook "payment.captured" aane par booking khud confirm hogi.
            setFlash(req, "success", "We're confirming your payment with the bank. Your booking will update shortly.");
            return res.json({ ok: true, pending: true, redirect: `/bookings/${b._id}` });
        }
        const testNote = payments.TEST ? " This is test mode: no real money was charged." : "";
        const forDates = !!mine.move, text = typeof settled.moved === "boolean" ? movedText(settled) : null;   // paid for other dates, not for the booking itself
        setFlash(req, text && !settled.moved ? "error" : "success", text ? text + testNote
            : settled.refunded ? "Your payment was refunded because these dates are no longer available." + testNote
            : settled.duplicate ? "This booking was already paid, so your extra payment is being refunded. You can see it on your Payments page." + testNote
            : "Payment successful. Your booking is confirmed!" + testNote);
        res.json({ ok: true, redirect: `/bookings/${b._id}${forDates ? "" : "?paid=1"}` });
    }));

    // Razorpay webhook (browser band ho gaya ho tab bhi booking confirm ho jaye). Raw body par signature check.
    router.post("/webhooks/razorpay", express.raw({ type: "application/json", limit: "100kb" }), wrapAsync(async (req, res) => {
        const raw = req.body;
        if (!Buffer.isBuffer(raw) || !payments.verifyWebhookSignature(raw, req.get("x-razorpay-signature"))) return res.status(400).json({ ok: false });
        let evt; try { evt = JSON.parse(raw.toString("utf8")); } catch (e) { return res.status(400).json({ ok: false }); }
        if (!evt || typeof evt.event !== "string") return res.status(400).json({ ok: false });
        const ent = evt.payload && evt.payload.payment && evt.payload.payment.entity;
        const rf = evt.payload && evt.payload.refund && evt.payload.refund.entity;

        // Idempotency: Razorpay sends the same event again until it gets a 200 (and sometimes twice anyway).
        // A processed event id is answered at once and changes nothing. One that failed before is tried again.
        const eventId = String(req.get("x-razorpay-event-id") || "").slice(0, 100) || "sha256:" + require("crypto").createHash("sha256").update(raw).digest("hex");
        let rec;
        try {
            rec = await WebhookEvent.create({ eventId, event: evt.event.slice(0, 60), entityId: String((rf && rf.id) || (ent && ent.id) || "").slice(0, 60), orderId: String((ent && ent.order_id) || "").slice(0, 60) });
        } catch (e) {
            if (e.code !== 11000) throw e;
            rec = await WebhookEvent.findOneAndUpdate({ eventId }, { $inc: { attempts: 1 } }, { returnDocument: "after" });
            if (rec && rec.status === "processed") return res.json({ ok: true, duplicate: true });
        }
        try {
            if (["payment.captured", "order.paid"].includes(evt.event) && ent && ent.order_id && ent.id) {
                // Amount, status aur order ka check settleRazorpay mein hota hai (webhook ki apni payment detail se)
                await settleRazorpay({ orderId: ent.order_id, paymentId: ent.id, details: payments.describePayment(ent) });
            } else if (evt.event === "payment.authorized" && ent && ent.order_id) {
                // Money approved by the bank but not captured yet: the booking waits for payment.captured
                await Payment.updateOne({ provider: "razorpay", providerOrderId: ent.order_id, status: { $in: ["created", "failed", "pending"] } }, { $set: { status: "authorized" } });
            } else if (evt.event === "payment.failed" && ent && ent.order_id) {
                const d = payments.describePayment(ent);
                // This attempt failed; the guest can still try again on the same order
                const pay = await Payment.findOneAndUpdate({ provider: "razorpay", providerOrderId: ent.order_id, status: { $in: ["created", "pending", "authorized", "failed"] } },
                    { $set: { status: "failed", failureReason: d.errorDescription || "The payment was not completed.", errorCode: d.errorCode, method: d.method || "other" } }, { returnDocument: "after" })
                    || await Payment.findOne({ provider: "razorpay", providerOrderId: ent.order_id }).select("booking").lean();
                const b = pay && await Booking.findById(pay.booking);
                // Tell the guest once (notify() ignores repeats)
                if (b && b.status === "pending_payment") await svc.notifyPaymentFailed(b, d.errorDescription ? d.errorDescription.slice(0, 150) : "");
            } else if (/^refund\./.test(evt.event) && rf && rf.id) {
                // refund.created / refund.processed / refund.failed: only moves forward, repeats change nothing
                const r = payments.describeRefund(rf);
                await refunds.applyGateway(r);
                await Payment.updateOne({ "refunds.providerRefundId": r.id }, { $set: { "refunds.$.status": r.status } });   // also duplicate-payment refunds
            }
            await WebhookEvent.updateOne({ _id: rec._id }, { $set: { status: "processed" }, $unset: { error: 1 } });
        } catch (e) {
            // 500 so Razorpay tries again later; the error is kept for Admin > Payments
            await WebhookEvent.updateOne({ _id: rec._id }, { $set: { status: "failed", error: String(e.message || e).slice(0, 300) } }).catch(() => { });
            console.error("[webhook]", evt.event, e.message);
            return res.status(500).json({ ok: false });
        }
        res.json({ ok: true });
    }));

    // ---------- Trips + booking detail ----------
    router.get("/trips", isLoggedIn, wrapAsync(async (req, res) => {
        await svc.sweepExpired();
        const rows = await Booking.find({ guest: req.user._id }).sort({ checkIn: -1 }).limit(200).lean();
        const now = new Date();
        const groups = { upcoming: [], past: [], cancelled: [] };
        for (const b of rows) {
            b.stage = pricing.stageOf(b, now);
            if (["cancelled", "expired"].includes(b.stage)) groups.cancelled.push(b);
            else if (b.stage === "completed") groups.past.push(b);
            else groups.upcoming.push(b);
        }
        groups.upcoming.sort((a, c) => a.checkIn - c.checkIn);
        res.render("bookings/trips.ejs", { pageTitle: "Your trips", groups });
    }));

    router.get("/bookings/:id", isLoggedIn, wrapAsync(async (req, res) => {
        const ctx = await loadBooking(req);
        const { b, role } = ctx;
        const changed = role !== "host" && (b.dateChanges || []).some(x => x.diff);
        const [pay, guest, host, more, less] = await Promise.all([
            b.payment ? Payment.findById(b.payment).lean() : null,
            User.findById(b.guest).select("username name email phoneLast4 phoneVerified").lean(),
            b.host ? User.findById(b.host).select("username name").lean() : null,
            changed ? Payment.find({ _id: { $in: b.extraPayments || [] } }).lean() : [],
            changed ? RefundPart.find({ booking: b._id, kind: "dates" }).lean() : []
        ]);
        // Paid more or less for other dates: every step, so the total can be checked
        const money = [...more.map(p => ({ at: p.capturedAt || p.createdAt, amount: p.amount })), ...less.map(x => ({ id: x._id, at: x.createdAt, amount: -x.amount, info: refunds.explain(refundParts.asBooking(b, x)) }))].sort((x, y) => +x.at - +y.at);
        const stage = pricing.stageOf(b);
        const url = verifyUrl(baseUrl(req), b.code);
        const qr = (stage === "confirmed" || stage === "checked_in" || stage === "completed") ? await QRCode.toDataURL(url, { width: 220, margin: 1 }) : null;
        const cancellable = ["pending_payment", "confirmed"].includes(stage);
        const today = pricing.todayIST();
        const [shown] = await refundParts.attach([b.toObject()]);   // a refund can go back in several parts
        const payout = role === "guest" ? null : await payouts.ofBooking(b._id);
        res.set("Cache-Control", "no-store");   // the address and door code don't stay in the browser after logging out
        const canCheckIn = ctx.isHost || ctx.isAdmin ? (stage === "confirmed" && (!isProd || today >= new Date(b.checkIn))) : false;
        res.render("bookings/detail.ejs", {
            pageTitle: "Booking " + b.code, booking: shown, stage, refundInfo: b.cancel && b.cancel.at ? refunds.explain(shown) : null, pay, guest, host, role, qr,
            cancellable, refundNow: cancellable ? pricing.refundFor(b, role === "guest" ? "guest" : role) : null,
            changeable: role === "guest" && stage === "confirmed" ? { no: dateChange.blockedReason(b) } : null, waiting: role === "guest" ? await dateChange.waiting(b) : null, money,
            arrive: await stayGuide.forBooking(b, role),
            canCheckIn, payout, justPaid: req.query.paid === "1",
            // Chat: guest/host likh sakte hain, admin sirf padh sakta hai
            chat: { show: canChat(b, new Date(0)) || b.status === "confirmed", open: (ctx.isGuest || ctx.isHost) && canChat(b) },
            canInvoice: b.paymentStatus !== "unpaid" && ["confirmed", "cancelled"].includes(b.status)
        });
    }));

    // ---------- Change dates (guest; rules in services/dateChange.js) ----------
    const datesUrl = (b) => `/bookings/${b._id}/change-dates`;
    router.get("/bookings/:id/change-dates", isLoggedIn, wrapAsync(async (req, res) => {
        const { b } = await loadBooking(req, { guestOnly: true });
        const { no, listing } = await dateChange.open(b);
        if (no) { setFlash(req, "error", no); return res.redirect(`/bookings/${b._id}`); }
        const today = pricing.todayIST(), maxDate = pricing.addDays(today, pricing.RULES.MAX_ADVANCE_DAYS);
        const taken = await dateChange.takenNights(b, today, pricing.addDays(maxDate, pricing.RULES.MAX_NIGHTS + 1));
        res.set("Cache-Control", "no-store");
        res.render("bookings/change-dates.ejs", {
            pageTitle: "Change dates", booking: b.toObject(), taken, today: pricing.toISO(today), maxDate: pricing.toISO(maxDate), curIn: pricing.toISO(b.checkIn), curOut: pricing.toISO(b.checkOut),
            fits: dateChange.suggest(b, listing, taken).map(s => ({ in: pricing.toISO(s.checkIn), out: pricing.toISO(s.checkOut), diff: s.diff })),
            left: dateChange.MAX_CHANGES - (b.dateChanges || []).length, waiting: await dateChange.waiting(b)
        });
    }));

    router.get("/bookings/:id/change-dates/quote", isLoggedIn, readLimiter, wrapAsync(async (req, res) => {
        res.set("Cache-Control", "no-store");
        const { b } = await loadBooking(req, { guestOnly: true }), t = res.locals.t;
        const { error, value } = parse(V.changeDates, req.query);
        if (error) return res.json({ ok: false, message: t("Please choose your new check-in and checkout dates.") });
        const { no, listing } = await dateChange.open(b);
        if (no) return res.json({ ok: false, message: t(no) });
        const c = await dateChange.check(b, listing, value.checkIn, value.checkOut);
        if (!c.ok) return res.json({ ok: false, message: t(c.message) });
        const r = pricing.refundFor({ paymentStatus: "paid", total: c.q.total, subtotal: c.q.subtotal, tax: c.q.tax, checkIn: c.stay.checkIn }, "guest");
        const warn = r.percent < 100;   // the new check-in is close, so the free cancellation period would be over
        const say = !c.diff ? t("These dates are free, at the same price.") : c.diff > 0 ? t("These dates are free. They cost {n} more than your booking.", { n: inr(c.diff) }) : t("These dates are free. They cost {n} less than your booking.", { n: inr(-c.diff) });
        const note = !warn ? "" : " " + (r.amount ? t("But check-in is close: if you cancel after this change, you get back only {n}.", { n: inr(r.amount) }) : t("But check-in is close: if you cancel after this change, you get no refund."));
        res.json({ ok: true, warn, diff: c.diff, total: c.q.total, message: say + note });
    }));

    // Same price or cheaper: done at once. More expensive: the new nights are held and the guest goes to pay the difference.
    router.post("/bookings/:id/change-dates", isLoggedIn, changeLimiter, wrapAsync(async (req, res) => {
        const { b } = await loadBooking(req, { guestOnly: true });
        const { error, value } = parse(V.changeDates, req.body);
        if (error) { setFlash(req, "error", error.details[0].message); return res.redirect(datesUrl(b)); }
        let r;
        try {
            r = await dateChange.change({ bookingId: b._id, checkIn: value.checkIn, checkOut: value.checkOut, diff: value.diff });
        } catch (e) {
            if (!(e.statusCode && e.statusCode < 500)) throw e;
            setFlash(req, "error", e.message);
            return res.redirect(datesUrl(b));
        }
        if (r.move) return res.redirect(datesUrl(b) + "/pay");
        const back = (r.refunds || []).reduce((n, x) => n + x.amount, 0), st = (s) => r.refunds.some(x => x.status === s);
        setFlash(req, "success", "Your dates are changed. The new e-ticket is on this page and on its way to your email." + (!back ? ""
            : st("failed") ? ` The ${inr(back)} that goes back to you could not be sent yet. Our team has been told and will fix it.`
            : r.refunds.every(x => x.test) ? ` Test mode: a simulated refund of ${inr(back)} was made (no real money moved).`
            : ` ${inr(back)} goes back to you. Track it on your Refunds page.`));
        res.redirect(`/bookings/${b._id}`);
    }));

    // Nothing waits for a payment (any more): it was paid, it took too long, or the guest chose other dates in another tab
    async function noMove(req, res, b) {
        const last = await DateMove.findOne({ booking: b._id }).sort({ _id: -1 }).select("status").lean();
        if (last && last.status === "done") return res.redirect(`/bookings/${b._id}`);
        setFlash(req, "error", "Your hold on these dates expired. Your booking keeps its old dates. Please choose your new dates again.");
        res.redirect(datesUrl(b));
    }
    router.get("/bookings/:id/change-dates/pay", isLoggedIn, wrapAsync(async (req, res) => {
        res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");   // like the checkout above
        const { b } = await loadBooking(req, { guestOnly: true });
        const move = await dateChange.waiting(b);
        if (!move) return noMove(req, res, b);
        if (payments.UNAVAILABLE) { setFlash(req, "error", "Payments are paused for a moment while we fix a problem. No money has been taken. Please try again later."); return res.redirect(`/bookings/${b._id}`); }
        await showCheckout(req, res, b, move);
    }));
    router.post("/bookings/:id/change-dates/keep", isLoggedIn, changeLimiter, wrapAsync(async (req, res) => {
        const { b } = await loadBooking(req, { guestOnly: true });
        const was = await dateChange.keep(b._id);
        setFlash(req, was ? "success" : "error", was ? "You keep your old dates. Nothing was changed and nothing was charged." : "No change of dates is waiting for a payment.");
        res.redirect(`/bookings/${b._id}`);
    }));

    router.post("/bookings/:id/cancel", isLoggedIn, cancelLimiter, wrapAsync(async (req, res) => {
        const { b, role } = await loadBooking(req);
        const { value } = parse(V.cancel, req.body);
        const r = await svc.cancelBooking({ bookingId: b._id, actor: req.user, role, reason: value && value.reason });
        const c = (r.booking && r.booking.cancel) || {};
        const amt = r.refund.amount ? `₹${r.refund.amount.toLocaleString("en-IN")}` : "";
        const msg = !r.refund.amount || !c.refundStatus || c.refundStatus === "none" || c.refundStatus === "not_eligible" ? "Booking cancelled."
            : c.refundTest ? `Booking cancelled. Test mode: a simulated refund of ${amt} was made (no real money moved).`
            : c.refundStatus === "failed" ? `Booking cancelled. Your refund of ${amt} could not be sent yet. Our team has been told and will fix it.`
            : c.refundStatus === "processed" ? `Booking cancelled. The payment provider has processed your refund of ${amt}.`
            : `Booking cancelled. Your refund of ${amt} has been sent to the payment provider. Track it on your Refunds page.`;
        setFlash(req, "success", msg);
        res.redirect(role === "guest" ? `/bookings/${b._id}` : "/host");
    }));

    // ---------- E-ticket PDF ----------
    router.get("/bookings/:id/slip.pdf", isLoggedIn, readLimiter, wrapAsync(async (req, res) => {
        const { b, role } = await loadBooking(req);
        if (!["confirmed", "cancelled"].includes(b.status) || (b.status === "cancelled" && b.paymentStatus === "unpaid")) throw new Expresserror("The e-ticket is available after payment.", 400);
        const [pay, host] = await Promise.all([b.payment ? Payment.findById(b.payment).lean() : null, b.host ? User.findById(b.host).select("username name").lean() : null]);
        const address = role === "admin" ? "" : (await stayGuide.placeOf(b)).address;
        const pdf = await buildSlip(b.toObject(), pay, { hostName: host && (host.name || host.username), baseUrl: baseUrl(req), address });
        res.set({ "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="Stayora-${b.code}.pdf"`, "Cache-Control": "private, no-store", "Content-Length": pdf.length });
        res.send(pdf);
    }));

    // ---------- Tax invoice PDF (guest, host, admin) ----------
    router.get("/bookings/:id/invoice.pdf", isLoggedIn, readLimiter, wrapAsync(async (req, res) => {
        const { b } = await loadBooking(req);
        if (!["confirmed", "cancelled"].includes(b.status) || b.paymentStatus === "unpaid") throw new Expresserror("The invoice is available after payment.", 400);
        // Number pehli baar mein save (atomic), phir hamesha wahi
        if (!b.invoiceNo) {
            await Booking.updateOne({ _id: b._id, invoiceNo: { $exists: false } }, { $set: { invoiceNo: invoiceNumber(b) } });
            b.invoiceNo = (await Booking.findById(b._id).select("invoiceNo").lean()).invoiceNo;
        }
        const [pay, host] = await Promise.all([b.payment ? Payment.findById(b.payment).lean() : null, b.host ? User.findById(b.host).select("username name").lean() : null]);
        const pdf = await buildInvoice(b.toObject(), pay, { hostName: host && (host.name || host.username) });
        res.set({ "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="Stayora-invoice-${b.code}.pdf"`, "Cache-Control": "private, no-store", "Content-Length": pdf.length });
        res.send(pdf);
    }));

    // ---------- QR verify (public page, signature ke bina nahi khulta) ----------
    router.get("/verify/:code", readLimiter, wrapAsync(async (req, res) => {
        const code = String(req.params.code || "").toUpperCase();
        const sig = String(req.query.s || "");
        const valid = /^STY-[A-Z0-9]{6}$/.test(code) && sig && safeEqual(codeSig(code), sig);
        let b = null, info = null;
        if (valid) {
            b = await Booking.findOne({ code }).lean();
            if (b) {
                const stage = pricing.stageOf(b);
                const first = String(b.guestName || "Guest").split(/\s+/)[0];
                info = { id: b._id, code: b.code, stage, title: b.snapshot && b.snapshot.title, location: b.snapshot && [b.snapshot.location, b.snapshot.country].filter(Boolean).join(", "),
                    checkIn: b.checkIn, checkOut: b.checkOut, guests: b.guests, nights: b.nights, guestFirst: first, checkedInAt: b.checkedInAt,
                    isHost: !!(req.user && b.host && (String(b.host) === String(req.user._id) || req.user.role === "admin")) };
            }
        }
        res.status(valid && b ? 200 : 404).render("bookings/verify.ejs", { pageTitle: "Verify booking", info });
    }));

    // ---------- Host: guest ko check-in karao ----------
    router.post("/bookings/:id/checkin", isLoggedIn, wrapAsync(async (req, res) => {
        const { b } = await loadBooking(req, { hostOnly: true });
        if (pricing.stageOf(b) !== "confirmed") throw new Expresserror("Only a paid, upcoming booking can be checked in.", 409);
        if (isProd && pricing.todayIST() < new Date(b.checkIn)) throw new Expresserror("Check-in opens on the arrival date.", 409);
        await Booking.updateOne({ _id: b._id, status: "confirmed", checkedInAt: { $exists: false } }, { $set: { checkedInAt: new Date(), checkedInBy: req.user._id } });
        setFlash(req, "success", `Guest checked in (${b.code}).`);
        res.redirect(`/bookings/${b._id}`);
    }));

    return router;
};
