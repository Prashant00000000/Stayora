// Booking routes: availability, quote, reserve, checkout (Razorpay / sandbox), cancel, trips, e-ticket PDF, QR verify, check-in.
const express = require("express");
const mongoose = require("mongoose");
const QRCode = require("qrcode");
const V = require("../utils/validators.js");
const pricing = require("../utils/pricing.js");
const payments = require("../services/payments.js");
const svc = require("../services/bookingService.js");
const refunds = require("../services/refunds.js");
const { buildSlip, buildInvoice, invoiceNumber, verifyUrl } = require("../utils/pdf.js");
const { codeSig, safeEqual } = require("../utils/crypto.js");
const { canChat } = require("./messages.js");

const isProd = process.env.NODE_ENV === "production";
const baseUrl = (req) => (process.env.BASE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
const validId = (id) => mongoose.isValidObjectId(id);

module.exports = function ({ Listing, Booking, BookingNight, Payment, User, wrapAsync, Expresserror, isLoggedIn, requireVerified, setFlash, makeLimiter }) {
    const router = express.Router();
    const readLimiter = makeLimiter(120, 60 * 1000);
    const bookLimiter = makeLimiter(12, 10 * 60 * 1000);
    const payLimiter = makeLimiter(20, 10 * 60 * 1000);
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
        const { b } = await loadBooking(req, { guestOnly: true });
        if (b.status === "confirmed") return res.redirect(`/bookings/${b._id}`);
        if (pricing.stageOf(b) !== "pending_payment") {
            await svc.sweepExpired();
            setFlash(req, "error", "Your hold on these dates expired. Please choose your dates again.");
            return res.redirect(`/listings/${b.listing}`);
        }
        let order = null;
        if (payments.MODE === "razorpay") {
            let pay = await Payment.findOne({ booking: b._id, provider: "razorpay", status: "created" });
            if (!pay) {
                const o = await payments.createOrder({ amountRupees: b.total, receipt: b.code, notes: { booking: String(b._id) } });
                pay = await Payment.create({ booking: b._id, user: req.user._id, provider: "razorpay", providerOrderId: o.id, amount: b.total, status: "created" });
            }
            order = { id: pay.providerOrderId, amountPaise: Math.round(b.total * 100), keyId: process.env.RAZORPAY_KEY_ID };
        }
        res.render("bookings/checkout.ejs", {
            pageTitle: "Confirm and pay", booking: b, mode: payments.MODE, order,
            banks: payments.BANKS, wallets: payments.WALLETS,
            msLeft: Math.max(0, new Date(b.holdExpiresAt).getTime() - Date.now()), error: null
        });
    }));

    // Sandbox (test) payment
    router.post("/bookings/:id/pay/sandbox", isLoggedIn, payLimiter, wrapAsync(async (req, res) => {
        if (payments.MODE !== "sandbox") throw new Expresserror("Not found", 404);
        const { b } = await loadBooking(req, { guestOnly: true });
        const { error, value } = parse(V.sandboxPay, req.body);
        const rerender = (msg, status = 400) => res.status(status).render("bookings/checkout.ejs", {
            pageTitle: "Confirm and pay", booking: b, mode: "sandbox", order: null, banks: payments.BANKS, wallets: payments.WALLETS,
            msLeft: Math.max(0, new Date(b.holdExpiresAt || 0).getTime() - Date.now()), error: msg
        });
        if (b.status === "confirmed") return res.redirect(`/bookings/${b._id}`);
        if (pricing.stageOf(b) !== "pending_payment") { setFlash(req, "error", "Your hold on these dates expired. Please choose your dates again."); return res.redirect(`/listings/${b.listing}`); }
        if (error) return rerender("Please fill in your payment details.");

        const r = payments.sandboxCharge(value);
        if (!r.ok) {
            await svc.recordPayment({ booking: b, user: req.user, provider: "sandbox", method: r.method, brand: r.brand, last4: r.last4, status: "failed", failureReason: r.reason });
            svc.notifyPaymentFailed(b, r.reason).catch(e => console.error("[notify]", e.message));
            return rerender(`${r.reason} Your payment could not be completed, so no booking has been confirmed. This is test mode: no real money was charged.`, 402);
        }
        const pay = await svc.recordPayment({ booking: b, user: req.user, provider: "sandbox", orderId: "order_sbx_" + b.code, paymentId: r.paymentId, method: r.method, brand: r.brand, last4: r.last4, status: "paid" });
        await svc.confirmPaid(b._id, pay);
        setFlash(req, "success", "Payment successful. Your booking is confirmed!");
        res.redirect(`/bookings/${b._id}?paid=1`);
    }));

    // Razorpay: payment ko booking se jodo aur confirm karo. details webhook se aaye hon to wahi, warna Razorpay se maango.
    // Signature sirf ye batata hai ki payment Razorpay ki hai; paisa sach mein capture hua ya nahi, ye alag se check hota hai.
    // Return: confirmPaid ka result, ya null (abhi capture nahi hua / match nahi hua: booking pending rehti hai).
    async function settleRazorpay({ orderId, paymentId, details }) {
        const order = await Payment.findOne({ provider: "razorpay", providerOrderId: orderId }).select("amount").lean();
        if (!order) return null;
        details = details || await payments.fetchPayment(paymentId);
        if (!payments.isCapturedFor(details, { orderId, amountRupees: order.amount })) {
            console.warn("[razorpay] not confirming yet:", orderId, paymentId, details && details.status, details && details.amountPaise);
            return null;
        }
        let pay;
        try {
            pay = await Payment.findOneAndUpdate(
                { provider: "razorpay", providerOrderId: orderId, status: { $in: ["created", "failed"] } },
                { $set: { providerPaymentId: paymentId, status: "paid", method: details.method || "other", brand: details.brand, last4: details.last4 } },
                { returnDocument: "after" }
            );
        } catch (e) {
            if (e.code !== 11000) throw e;
        }
        if (!pay) pay = await Payment.findOne({ provider: "razorpay", providerPaymentId: paymentId });   // webhook ne pehle hi record kar diya
        if (!pay) return null;
        return svc.confirmPaid(pay.booking, pay);
    }

    router.post("/bookings/:id/pay/razorpay", isLoggedIn, payLimiter, express.json({ limit: "5kb" }), wrapAsync(async (req, res) => {
        const { b } = await loadBooking(req, { guestOnly: true });
        const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body || {};
        if (![orderId, paymentId, signature].every(x => typeof x === "string" && x.length < 100)) return res.status(400).json({ ok: false, message: "Invalid payment data." });
        const mine = await Payment.exists({ booking: b._id, providerOrderId: orderId });   // ye order isi booking ka hona chahiye
        if (!mine || !payments.verifyCheckoutSignature({ orderId, paymentId, signature })) return res.status(400).json({ ok: false, message: "Payment could not be verified." });
        const settled = await settleRazorpay({ orderId, paymentId });
        if (!settled) {
            // Paisa abhi capture nahi hua (ya bank se confirm ho raha hai). Webhook "payment.captured" aane par booking khud confirm hogi.
            setFlash(req, "success", "We're confirming your payment with the bank. Your booking will update shortly.");
            return res.json({ ok: true, pending: true, redirect: `/bookings/${b._id}` });
        }
        setFlash(req, "success", settled.refunded ? "Your payment was refunded because these dates are no longer available." : "Payment successful. Your booking is confirmed!");
        res.json({ ok: true, redirect: `/bookings/${b._id}?paid=1` });
    }));

    // Razorpay webhook (browser band ho gaya ho tab bhi booking confirm ho jaye). Raw body par signature check.
    router.post("/webhooks/razorpay", express.raw({ type: "application/json", limit: "100kb" }), wrapAsync(async (req, res) => {
        const raw = req.body;
        if (!Buffer.isBuffer(raw) || !payments.verifyWebhookSignature(raw, req.get("x-razorpay-signature"))) return res.status(400).json({ ok: false });
        let evt; try { evt = JSON.parse(raw.toString("utf8")); } catch (e) { return res.status(400).json({ ok: false }); }
        const ent = evt && evt.payload && evt.payload.payment && evt.payload.payment.entity;
        if (["payment.captured", "order.paid"].includes(evt.event) && ent && ent.order_id && ent.id) {
            // Amount, status aur order ka check settleRazorpay mein hota hai (webhook ki apni payment detail se)
            await settleRazorpay({ orderId: ent.order_id, paymentId: ent.id, details: payments.describePayment(ent) });
        } else if (evt.event === "payment.failed" && ent && ent.order_id) {
            // Tell the guest once (Razorpay retries webhooks; notify() ignores repeats)
            const pay = await Payment.findOne({ provider: "razorpay", providerOrderId: ent.order_id }).select("booking").lean();
            const b = pay && await Booking.findById(pay.booking);
            if (b && b.status === "pending_payment") await svc.notifyPaymentFailed(b, ent.error_description ? String(ent.error_description).slice(0, 150) : "");
        } else if (/^refund\./.test(evt.event || "")) {
            // refund.created / refund.processed / refund.failed: only moves forward, repeats change nothing
            const rf = evt.payload && evt.payload.refund && evt.payload.refund.entity;
            if (rf && rf.id) await refunds.applyGateway(payments.describeRefund(rf));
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
        const [pay, guest, host] = await Promise.all([
            b.payment ? Payment.findById(b.payment).lean() : null,
            User.findById(b.guest).select("username name email phoneLast4 phoneVerified").lean(),
            b.host ? User.findById(b.host).select("username name").lean() : null
        ]);
        const stage = pricing.stageOf(b);
        const url = verifyUrl(baseUrl(req), b.code);
        const qr = (stage === "confirmed" || stage === "checked_in" || stage === "completed") ? await QRCode.toDataURL(url, { width: 220, margin: 1 }) : null;
        const cancellable = ["pending_payment", "confirmed"].includes(stage);
        const today = pricing.todayIST();
        const canCheckIn = ctx.isHost || ctx.isAdmin ? (stage === "confirmed" && (!isProd || today >= new Date(b.checkIn))) : false;
        res.render("bookings/detail.ejs", {
            pageTitle: "Booking " + b.code, booking: b.toObject(), stage, refundInfo: b.cancel && b.cancel.at ? refunds.explain(b) : null, pay, guest, host, role, qr,
            cancellable, refundNow: cancellable ? pricing.refundFor(b, role === "guest" ? "guest" : role) : null,
            canCheckIn, justPaid: req.query.paid === "1",
            // Chat: guest/host likh sakte hain, admin sirf padh sakta hai
            chat: { show: canChat(b, new Date(0)) || b.status === "confirmed", open: (ctx.isGuest || ctx.isHost) && canChat(b) },
            canInvoice: b.paymentStatus !== "unpaid" && ["confirmed", "cancelled"].includes(b.status)
        });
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
        const { b } = await loadBooking(req);
        if (!["confirmed", "cancelled"].includes(b.status) || (b.status === "cancelled" && b.paymentStatus === "unpaid")) throw new Expresserror("The e-ticket is available after payment.", 400);
        const [pay, host] = await Promise.all([b.payment ? Payment.findById(b.payment).lean() : null, b.host ? User.findById(b.host).select("username name").lean() : null]);
        const pdf = await buildSlip(b.toObject(), pay, { hostName: host && (host.name || host.username), baseUrl: baseUrl(req) });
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
