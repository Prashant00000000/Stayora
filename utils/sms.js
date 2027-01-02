// SMS / OTP bhejna.
//
// .env mein ek provider chuno:
//   SMS_PROVIDER=twilio     TWILIO_SID=...  TWILIO_TOKEN=...  TWILIO_FROM=+1xxxxxxxxxx
//   SMS_PROVIDER=msg91      MSG91_AUTHKEY=...  MSG91_TEMPLATE_ID=...      (India, DLT template chahiye)
//   SMS_PROVIDER=fast2sms   FAST2SMS_KEY=...      (India, DLT ke bina "Quick SMS"; sirf +91 numbers)
//   (kuch bhi set nahi) ->  console mode: OTP terminal mein print hota hai
//
// Node 18+ ka built-in fetch use hota hai, koi extra package nahi.
const provider = () => (process.env.SMS_PROVIDER || "console").trim().toLowerCase();
const NEEDS = { twilio: ["TWILIO_SID", "TWILIO_TOKEN", "TWILIO_FROM"], msg91: ["MSG91_AUTHKEY", "MSG91_TEMPLATE_ID"], fast2sms: ["FAST2SMS_KEY"] };
const isProd = process.env.NODE_ENV === "production";

// Can this server send a code at all? (false: the profile page says so, instead of a form that always fails)
function smsReady() {
    const need = NEEDS[provider()];
    return need ? need.every(k => (process.env[k] || "").trim()) : !isProd;
}
// Booking messages by SMS. MSG91 (our template) can only send codes. Fast2SMS charges for every SMS, so only with SMS_ALERTS=on.
const smsAlerts = () => smsReady() && provider() !== "msg91" && (provider() !== "fast2sms" || process.env.SMS_ALERTS === "on");

// number = "+919876543210" (E.164)
async function sendSms(number, text, meta = {}) {
    const p = provider();
    if (!meta.otp && NEEDS[p] && !smsAlerts()) return { ok: false, error: "alerts_off" };
    if (NEEDS[p] && !smsReady()) { console.error("[sms] " + p + ": keys poori nahi hain, SMS nahi bheja gaya."); return { ok: false, error: "sms_not_configured" }; }
    try {
        if (p === "fast2sms") {
            if (!/^\+91\d{10}$/.test(number)) return { ok: false, error: "india_only" };
            const r = await fetch("https://www.fast2sms.com/dev/bulkV2", {
                method: "POST",
                headers: { authorization: process.env.FAST2SMS_KEY.trim(), "Content-Type": "application/json" },
                body: JSON.stringify({ route: "q", message: text, numbers: number.slice(3) }),
                signal: AbortSignal.timeout(8000)
            });
            const body = await r.json().catch(() => ({}));
            // Only the error number: their text could repeat the message with the code in it
            if (!r.ok || body.return !== true) throw new Error("Fast2SMS " + (Number(body.status_code) || r.status));
            return { ok: true, dev: false };
        }
        if (p === "twilio") {
            const sid = process.env.TWILIO_SID, token = process.env.TWILIO_TOKEN;
            const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
                method: "POST",
                headers: { Authorization: "Basic " + Buffer.from(`${sid}:${token}`).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" },
                body: new URLSearchParams({ To: number, From: process.env.TWILIO_FROM, Body: text }),
                signal: AbortSignal.timeout(8000)
            });
            if (!r.ok) throw new Error("Twilio " + r.status);
            return { ok: true, dev: false };
        }
        if (p === "msg91") {
            // MSG91 OTP API: template mein ##OTP## variable hona chahiye
            const mobile = number.replace(/^\+/, "");
            const r = await fetch(`https://control.msg91.com/api/v5/otp?template_id=${encodeURIComponent(process.env.MSG91_TEMPLATE_ID)}&mobile=${encodeURIComponent(mobile)}&otp=${encodeURIComponent(meta.otp || "")}`, {
                method: "POST",
                headers: { authkey: process.env.MSG91_AUTHKEY, "Content-Type": "application/json" },
                body: "{}",
                signal: AbortSignal.timeout(8000)
            });
            if (!r.ok) throw new Error("MSG91 " + r.status);
            return { ok: true, dev: false };
        }
    } catch (e) {
        console.error("[sms] bhejne mein error:", e.message);
        return { ok: false, error: e.message };
    }
    // console mode
    if (isProd) {
        // Production mein number / OTP / booking detail log nahi karte, aur user ko jhoota "bhej diya" nahi bolte
        console.error("[sms] SMS provider set nahi hai (Twilio / MSG91): SMS nahi bheja gaya.");
        return { ok: false, error: "sms_not_configured" };
    }
    console.log(`\n[sms:console] To: ${number}\n  ${text}\n`);
    return { ok: true, dev: true };
}

// "9876543210", "+91 98765 43210", "09876543210" sab ko "+919876543210" banata hai. Galat ho to null.
function normalizePhone(input) {
    if (typeof input !== "string") return null;
    let s = input.replace(/[\s\-().]/g, "");
    if (/^0\d{10}$/.test(s)) s = s.slice(1);
    if (/^\d{10}$/.test(s)) s = "+91" + s;
    if (/^91\d{10}$/.test(s)) s = "+" + s;
    if (!/^\+[1-9]\d{9,14}$/.test(s)) return null;
    if (s.startsWith("+91") && !/^\+91[6-9]\d{9}$/.test(s)) return null;   // Indian mobile 6-9 se shuru hota hai
    return s;
}

module.exports = { sendSms, smsReady, smsAlerts, normalizePhone, smsDevMode: () => provider() === "console" && !isProd };
