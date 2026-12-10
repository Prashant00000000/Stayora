// Concurrency tests for payment confirmation (real MongoDB, separate test database).
// Run:  npm run test:int     (MongoDB must be running; uses "stayora_test_race", never your real data)
//
// Browser verify aur Razorpay webhook ek hi payment ke liye confirmPaid() ek saath chalate hain.
// Ye tests check karte hain ki us race mein paisa katne ke baad booking gum na ho aur refund na chhoote.
process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "test-secret";
const MONGO = process.env.MONGO_URL_TEST_RACE || "mongodb://127.0.0.1:27017/stayora_test_race";

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Booking = require("../Models/booking.js");
const BookingNight = require("../Models/bookingNight.js");
const Payment = require("../Models/payment.js");
const svc = require("../services/bookingService.js");

const ROUNDS = 15;   // race har baar nahi pakdi jaati, isliye kai baar chalao
let day = 0;

// Har booking ke liye nayi dates (taaki rounds aapas mein na takrayein)
function freshStay(nights = 3) {
    const checkIn = new Date(Date.UTC(2030, 0, 1 + day));
    day += nights + 1;
    return { checkIn, checkOut: new Date(checkIn.getTime() + nights * 86400000), nights };
}

const listing = { _id: new mongoose.Types.ObjectId(), owner: new mongoose.Types.ObjectId(), price: 2000, guests: 4, title: "Race Villa", location: "Goa", country: "India", images: [] };
const guest = { _id: new mongoose.Types.ObjectId(), username: "racer", email: "racer@example.com" };

async function newBooking() {
    return svc.createBooking({ listing, user: guest, stay: freshStay(), guests: 2 });
}

// Guest payment page par 15 minute se zyada ruka: hold khatam, raatein TTL ne hata di
async function expireHold(b) {
    await Booking.updateOne({ _id: b._id }, { holdExpiresAt: new Date(Date.now() - 1000) });
    await BookingNight.deleteMany({ booking: b._id });
}

let payN = 0;
function paidPayment(b) {
    payN++;
    return svc.recordPayment({ booking: b, user: guest, provider: "sandbox", orderId: "order_race_" + payN, paymentId: "pay_race_" + payN, method: "card", status: "paid" });
}

before(async () => {
    await mongoose.connect(MONGO);
    await mongoose.connection.dropDatabase();
    await Promise.all([Booking.init(), BookingNight.init(), Payment.init()]);
});

after(async () => {
    await new Promise(r => setTimeout(r, 300));   // background notifications khatam hone do
    await mongoose.connection.dropDatabase();
    await mongoose.connection.close();
});

describe("confirmPaid races", () => {
    it("browser + webhook together after the hold expired: confirmed once, all nights locked, no refund", async () => {
        for (let i = 0; i < ROUNDS; i++) {
            const b = await newBooking();
            await expireHold(b);
            const pay = await paidPayment(b);

            await Promise.all([svc.confirmPaid(b._id, pay), svc.confirmPaid(b._id, pay)]);

            const fresh = await Booking.findById(b._id);
            assert.equal(fresh.status, "confirmed", `round ${i}: booking should be confirmed`);
            assert.equal(fresh.paymentStatus, "paid", `round ${i}: payment should stay paid`);
            const nights = await BookingNight.find({ booking: b._id }).lean();
            assert.equal(nights.length, b.nights, `round ${i}: every night must be locked`);
            assert.ok(nights.every(n => !n.expireAt), `round ${i}: locks must be permanent`);
            assert.equal((await Payment.findById(pay._id)).status, "paid", `round ${i}: no refund expected`);
        }
    });

    it("guest cancels while payment is landing: if it ends cancelled, the money is refunded", async () => {
        for (let i = 0; i < ROUNDS; i++) {
            const b = await newBooking();
            const pay = await paidPayment(b);

            await Promise.allSettled([
                svc.confirmPaid(b._id, pay),
                svc.cancelBooking({ bookingId: b._id, actor: guest, role: "guest", reason: "changed my mind" })
            ]);

            const fresh = await Booking.findById(b._id);
            const p = await Payment.findById(pay._id);
            if (fresh.status === "cancelled") {
                assert.equal(p.status, "refunded", `round ${i}: cancelled booking kept the guest's money`);
                assert.equal(await BookingNight.countDocuments({ booking: b._id }), 0, `round ${i}: cancelled booking still holds nights`);
            } else {
                assert.equal(fresh.status, "confirmed", `round ${i}: unexpected status ${fresh.status}`);
                assert.equal(p.status, "paid");
            }
        }
    });

    it("dates really taken by someone else: booking cancelled and fully refunded", async () => {
        const b = await newBooking();
        await expireHold(b);
        await BookingNight.create({ listing: listing._id, night: b.checkIn, booking: new mongoose.Types.ObjectId() });
        const pay = await paidPayment(b);

        const r = await svc.confirmPaid(b._id, pay);

        assert.equal(r.refunded, true);
        const fresh = await Booking.findById(b._id);
        assert.equal(fresh.status, "cancelled");
        assert.equal(fresh.paymentStatus, "refunded");
        assert.equal((await Payment.findById(pay._id)).status, "refunded");
        assert.equal(await BookingNight.countDocuments({ booking: b._id }), 0);
    });
});

describe("booking codes", () => {
    it("a booking code that clashes with an existing one is replaced, not a 500 error", async () => {
        const cryptoUtil = require("../utils/crypto.js");
        const first = await newBooking();
        const real = cryptoUtil.bookingCode;
        let calls = 0;
        cryptoUtil.bookingCode = () => (++calls <= 2 ? first.code : real());   // pehli 2 baar wahi purana code
        try {
            const b = await newBooking();
            assert.notEqual(b.code, first.code);
            assert.equal(calls, 3);
            assert.equal(await BookingNight.countDocuments({ booking: b._id }), b.nights, "dates stay held");
        } finally {
            cryptoUtil.bookingCode = real;
        }
    });
});
