// Booking ke saare rules ek jagah: dates, price (GST ke saath), cancellation/refund policy.
// Server aur tests dono yahi use karte hain, isliye "ek hi sach" rehta hai.
//
// Dates "YYYY-MM-DD" hoti hain aur UTC midnight par store hoti hain (timezone ki gadbad nahi).
// "Aaj" India (IST, UTC+5:30) ke hisaab se maana jata hai.

const IST_OFFSET_MIN = Number(process.env.APP_TZ_OFFSET_MIN || 330);
const DAY = 86400000;

const RULES = {
    MAX_NIGHTS: 30,                 // ek booking mein max raatein
    MAX_ADVANCE_DAYS: 365,          // kitni door ki booking
    HOLD_MINUTES: 15,               // payment ke liye dates kitni der rukti hain
    SERVICE_FEE_RATE: 0.08,         // Stayora ka service fee (guest se)
    // Hotel room GST (GST Council 56th meeting, 22 Sep 2025 se lagu):
    //   raat ka daam ₹1,000 se kam: 0% (exempt) | ₹1,000 se ₹7,500 tak: 5% | ₹7,500 se upar: 18%
    // Dar badle to sirf yahan badlo. Har booking apna taxRate save karti hai, isliye purani bookings nahi badalti.
    GST_EXEMPT_BELOW: 1000,
    GST_LOW: 0.05,
    GST_HIGH: 0.18,
    GST_THRESHOLD: 7500,
    CHECKIN_HOUR_IST: 14,           // check-in 2 PM
    FULL_REFUND_HOURS: 7 * 24,      // 7 din pehle tak: poora refund
    HALF_REFUND_HOURS: 2 * 24,      // 2 se 7 din: room charges ka 50%
    PARTIAL_REFUND_RATE: 0.5        // beech wale samay mein room charges (kiraya + GST) ka kitna wapas
};

// "168" ghante -> "7 days", "36" -> "36 hours" (policy text ke liye)
const spanText = (h) => (h % 24 === 0 ? `${h / 24} day${h === 24 ? "" : "s"}` : `${h} hours`);
const pct = (r) => Math.round(r * 100) + "%";

// Guest ko dikhne wali cancellation policy, RULES se bani (niyam badle to text apne aap badle)
function cancellationPolicyText() {
    const full = RULES.FULL_REFUND_HOURS, half = RULES.HALF_REFUND_HOURS;
    // Dono poore din hon to "2 to 7 days", warna "36 hours to 7 days"
    const between = (full % 24 === 0 && half % 24 === 0) ? `${half / 24} to ${spanText(full)}` : `${spanText(half)} to ${spanText(full)}`;
    return `Free cancellation up to ${spanText(full)} before check-in. ` +
        `${pct(RULES.PARTIAL_REFUND_RATE)} of room charges back ${between} before. ` +
        `No refund after that.`;
}

// "YYYY-MM-DD" -> Date (UTC midnight) ya null agar galat
function parseISODate(s) {
    if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    const d = new Date(s + "T00:00:00.000Z");
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) return null;   // 2026-02-31 jaisi date reject
    return d;
}
const toISO = (d) => new Date(d).toISOString().slice(0, 10);

// India mein aaj ki date (UTC midnight ke roop mein)
function todayIST(now = new Date()) {
    const t = new Date(now.getTime() + IST_OFFSET_MIN * 60000);
    return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()));
}

const addDays = (d, n) => new Date(d.getTime() + n * DAY);
const nightsBetween = (ci, co) => Math.round((co.getTime() - ci.getTime()) / DAY);

// Check-in se check-out se pehle tak har raat ki date
function enumerateNights(checkIn, nights) {
    const out = [];
    for (let i = 0; i < nights; i++) out.push(addDays(checkIn, i));
    return out;
}

// Dates ko check karo. Galti ho to { error: "..." }, sahi ho to { checkIn, checkOut, nights }
function validateStay(checkInStr, checkOutStr, now = new Date()) {
    const checkIn = parseISODate(checkInStr), checkOut = parseISODate(checkOutStr);
    if (!checkIn || !checkOut) return { error: "Please choose valid check-in and checkout dates." };
    const today = todayIST(now);
    if (checkIn < today) return { error: "Check-in date cannot be in the past." };
    const nights = nightsBetween(checkIn, checkOut);
    if (nights < 1) return { error: "Checkout must be at least one day after check-in." };
    if (nights > RULES.MAX_NIGHTS) return { error: `You can book at most ${RULES.MAX_NIGHTS} nights at a time.` };
    if (nightsBetween(today, checkIn) > RULES.MAX_ADVANCE_DAYS) return { error: "Bookings open up to one year in advance." };
    return { checkIn, checkOut, nights };
}

// GST ki dar ek raat ke daam (room tariff) se
const gstRate = (perNight) => perNight < RULES.GST_EXEMPT_BELOW ? 0 : perNight <= RULES.GST_THRESHOLD ? RULES.GST_LOW : RULES.GST_HIGH;

// Shukravar (5) aur Shanivar (6) ki raat = weekend raat
const isWeekendNight = (d) => { const w = new Date(d).getUTCDay(); return w === 5 || w === 6; };

// Coupon ki chhoot (rupees). Platform deta hai: host ki kamai (subtotal) aur GST nahi badalte.
// Chhoot room charges + service fee se zyada kabhi nahi, isliye guest kam se kam GST to bharta hi hai.
function couponAmount(coupon, subtotal, serviceFee) {
    if (!coupon) return 0;
    let amt = coupon.kind === "flat" ? Number(coupon.value) || 0 : Math.round(subtotal * (Number(coupon.value) || 0) / 100);
    if (coupon.maxDiscount > 0) amt = Math.min(amt, coupon.maxDiscount);
    return Math.max(0, Math.min(Math.round(amt), subtotal + serviceFee));
}

// Price breakdown (sab rupees, poore number).
// opts (sab optional): checkIn (Date), weekendPrice (Fri/Sat raat ka daam), weeklyDiscount (% jab 7+ raatein), coupon
function quote(pricePerNight, nights, opts = {}) {
    const price = Math.max(0, Math.round(Number(pricePerNight) || 0));
    const n = Math.max(0, Math.floor(Number(nights) || 0));
    const wkPrice = Math.round(Number(opts.weekendPrice) || 0);
    let weekendNights = 0;
    if (wkPrice > 0 && opts.checkIn) {
        for (const d of enumerateNights(new Date(opts.checkIn), n)) if (isWeekendNight(d)) weekendNights++;
    }
    const weekdayNights = n - weekendNights;
    const baseAmount = price * weekdayNights + (weekendNights ? wkPrice * weekendNights : 0);
    const lengthDiscountRate = (n >= 7 && Number(opts.weeklyDiscount) > 0) ? Math.min(50, Number(opts.weeklyDiscount)) / 100 : 0;
    const lengthDiscount = Math.round(baseAmount * lengthDiscountRate);
    const subtotal = baseAmount - lengthDiscount;
    const serviceFee = Math.round(subtotal * RULES.SERVICE_FEE_RATE);
    // Ek raat ka asli daam (weekend aur discount ke baad ka ausat) GST ki dar tay karta hai
    const taxRate = gstRate(n ? subtotal / n : price);
    const tax = Math.round(subtotal * taxRate);
    const couponDiscount = couponAmount(opts.coupon, subtotal, serviceFee);
    return {
        pricePerNight: price, nights: n, weekdayNights, weekendNights, weekendPrice: weekendNights ? wkPrice : 0,
        baseAmount, lengthDiscountRate, lengthDiscount, subtotal, serviceFee, taxRate, tax,
        couponCode: couponDiscount ? opts.coupon.code : undefined, couponDiscount,
        total: subtotal + serviceFee + tax - couponDiscount
    };
}

// Listing se quote (weekend price aur long-stay discount ke saath)
const quoteFor = (listing, stay, coupon) => quote(listing.price, stay.nights, {
    checkIn: stay.checkIn, weekendPrice: listing.weekendPrice, weeklyDiscount: listing.weeklyDiscount, coupon
});

// Check-in ka asli time (2 PM IST) UTC mein
function checkInMoment(checkIn) {
    return new Date(checkIn.getTime() + RULES.CHECKIN_HOUR_IST * 3600000 - IST_OFFSET_MIN * 60000);
}

// Cancellation policy:
//  * Host cancel kare: hamesha 100% refund.
//  * Guest, 7+ din pehle: 100% refund.
//  * Guest, 2 se 7 din pehle: room charges (+GST) ka 50%, service fee wapas nahi.
//  * Guest, 2 din se kam: koi refund nahi.
function refundFor(booking, byRole, now = new Date()) {
    const paid = booking.paymentStatus === "paid";
    const total = Number(booking.total) || 0;
    if (!paid) return { percent: 0, amount: 0, label: "Nothing was charged" };
    if (byRole === "host" || byRole === "admin") return { percent: 100, amount: total, label: "Full refund (cancelled by host)" };
    const hours = (checkInMoment(new Date(booking.checkIn)).getTime() - now.getTime()) / 3600000;
    if (hours >= RULES.FULL_REFUND_HOURS) return { percent: 100, amount: total, label: "Full refund" };
    if (hours >= RULES.HALF_REFUND_HOURS) {
        // Coupon se kam bhara ho to bhi jitna bhara usse zyada wapas nahi
        const amount = Math.min(total, Math.round(((Number(booking.subtotal) || 0) + (Number(booking.tax) || 0)) * RULES.PARTIAL_REFUND_RATE));
        return { percent: Math.round(RULES.PARTIAL_REFUND_RATE * 100), amount, label: `${pct(RULES.PARTIAL_REFUND_RATE)} of room charges (service fee is not refundable)` };
    }
    return { percent: 0, amount: 0, label: `No refund (less than ${spanText(RULES.HALF_REFUND_HOURS)} before check-in)` };
}

// Booking ki halat (database status + dates se)
function stageOf(b, now = new Date()) {
    if (b.status === "cancelled") return "cancelled";
    if (b.status === "expired") return "expired";
    if (b.status === "pending_payment") return (b.holdExpiresAt && new Date(b.holdExpiresAt) <= now) ? "expired" : "pending_payment";
    if (b.checkedInAt) return new Date(b.checkOut) <= todayIST(now) ? "completed" : "checked_in";
    return new Date(b.checkOut) <= todayIST(now) ? "completed" : "confirmed";
}

module.exports = { RULES, parseISODate, toISO, todayIST, addDays, nightsBetween, enumerateNights, validateStay, quote, quoteFor, gstRate, isWeekendNight, couponAmount, checkInMoment, refundFor, stageOf, cancellationPolicyText };
