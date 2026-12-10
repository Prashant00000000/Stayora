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

describe("reserve races", () => {
    const GUESTS = 10;
    const racer = (i) => ({ _id: new mongoose.Types.ObjectId(), username: "racer" + i, email: `racer${i}@example.com` });

    it("many guests reserve the same nights at once: exactly one wins, the rest get 409", async () => {
        for (let round = 0; round < 5; round++) {
            const stay = freshStay(3);
            const results = await Promise.allSettled(
                Array.from({ length: GUESTS }, (_, i) => svc.createBooking({ listing, user: racer(i), stay, guests: 2 })));

            const won = results.filter(r => r.status === "fulfilled");
            const lost = results.filter(r => r.status === "rejected");
            assert.equal(won.length, 1, `round ${round}: exactly one booking`);
            for (const r of lost) assert.equal(r.reason.statusCode, 409, `round ${round}: ${r.reason.message}`);

            const winner = won[0].value;
            const nights = await BookingNight.find({ listing: listing._id, night: { $gte: stay.checkIn, $lt: stay.checkOut } }).lean();
            assert.equal(nights.length, stay.nights, "every night locked once");
            assert.ok(nights.every(n => String(n.booking) === String(winner._id)), "all nights belong to the winner");
            assert.equal(await Booking.countDocuments({ listing: listing._id, checkIn: stay.checkIn }), 1, "no loser booking saved");
        }
    });

    it("overlapping stays reserved at once never share a night, and losers leave no locks behind", async () => {
        for (let round = 0; round < 5; round++) {
            const start = freshStay(8).checkIn;   // 8 raaton ki jagah is round ke liye
            const at = (d) => new Date(start.getTime() + d * 86400000);
            const ranges = [[0, 3], [2, 5], [4, 6], [1, 2], [5, 8], [3, 4]];   // kuch aapas mein takrate hain, kuch nahi
            const results = await Promise.allSettled(ranges.map(([a, b], i) =>
                svc.createBooking({ listing, user: racer(i), stay: { checkIn: at(a), checkOut: at(b), nights: b - a }, guests: 2 })));

            for (const r of results) if (r.status === "rejected") assert.equal(r.reason.statusCode, 409, r.reason.message);
            const won = results.filter(r => r.status === "fulfilled").map(r => r.value);
            assert.ok(won.length >= 1, "someone wins");

            // Jeetne wali bookings mein koi raat do baar nahi
            const taken = new Set();
            for (const b of won) {
                for (let t = b.checkIn.getTime(); t < b.checkOut.getTime(); t += 86400000) {
                    assert.ok(!taken.has(t), `round ${round}: night ${new Date(t).toISOString()} booked twice`);
                    taken.add(t);
                }
            }
            // Database mein sirf jeetne walon ki raatein (haarne walon ki aadhi-adhuri lock bhi nahi bachi)
            const rows = await BookingNight.find({ listing: listing._id, night: { $gte: at(0), $lt: at(8) } }).lean();
            assert.equal(rows.length, taken.size);
            const winners = new Set(won.map(b => String(b._id)));
            assert.ok(rows.every(n => winners.has(String(n.booking))), "no leftover locks from losers");
        }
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
