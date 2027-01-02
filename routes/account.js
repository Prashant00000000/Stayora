// Account routes: email verification, forgot/reset password, profile, phone OTP, change password.
// Sab tokens/OTP database mein HASH karke rakhe jate hain (kabhi plain nahi).
const express = require("express");
const V = require("../utils/validators.js");
const Passkey = require("../Models/passkey.js");
const { sha256, randomToken, encrypt, decrypt, makeOtp, hashOtp, safeEqual } = require("../utils/crypto.js");
const { sendMail, templates, smtpOn } = require("../utils/mailer.js");
const { sendSms, smsReady, smsAlerts, normalizePhone, smsDevMode } = require("../utils/sms.js");
const { takeSms } = require("../services/smsLimit.js");
const QRCode = require("qrcode");
const totp = require("../utils/totp.js");
const passwords = require("../utils/password.js");
const authService = require("../services/auth.js");
const security = require("../services/security.js");
const LoginSession = require("../Models/loginSession.js");
const { uploadAvatar } = require("../utils/upload.js");
const { persistFiles, removeStored } = require("../utils/storage.js");
const { afterResponse } = require("../utils/afterResponse.js");

const isProd = process.env.NODE_ENV === "production";
const baseUrl = (req) => (process.env.BASE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
const EMAIL_TTL = 24 * 3600 * 1000, RESET_TTL = 3600 * 1000, OTP_TTL = 10 * 60 * 1000;

module.exports = function ({ User, wrapAsync, Expresserror, isLoggedIn, setFlash, authLimiter, makeLimiter }) {
    const router = express.Router();
    const otpLimiter = makeLimiter(8, 15 * 60 * 1000);
    const mailLimiter = makeLimiter(6, 15 * 60 * 1000);
    const photoLimiter = makeLimiter(20, 60 * 60 * 1000);

    // Signup ke baad (app.js se) aur "resend" par: verify link banao aur email bhejo
    // background: send the email after the response (signup). The link is saved first either way.
    async function issueEmailVerification(user, req, { background = false } = {}) {
        const token = randomToken(32);
        await User.updateOne({ _id: user._id }, { $set: { emailVerifyHash: sha256(token), emailVerifyExpires: new Date(Date.now() + EMAIL_TTL), emailVerifySentAt: new Date() } });
        const link = `${baseUrl(req)}/verify-email/${token}`;
        const m = templates.verifyEmail(user, link);
        // Sirf development mein (SMTP nahi hai): link seedha page par dikhao taaki bina email ke test ho sake
        if (!isProd && !smtpOn() && req.session) req.session.devVerifyLink = link;
        if (background) {
            await require("../utils/afterResponse.js").afterResponse("verification email", () => sendMail({ to: user.email, ...m }));
            return { ok: true, background: true };
        }
        return sendMail({ to: user.email, ...m });
    }

    const bodyOf = (schema, req) => schema.validate(req.body, { abortEarly: true, stripUnknown: true });

    // ---------- Email verification ----------
    router.get("/verify-email/:token", authLimiter, wrapAsync(async (req, res) => {
        const token = String(req.params.token || "");
        if (!/^[a-f0-9]{64}$/.test(token)) throw new Expresserror("This verification link is not valid.", 400);
        const u = await User.findOneAndUpdate(
            { emailVerifyHash: sha256(token), emailVerifyExpires: { $gt: new Date() } },
            { $set: { emailVerified: true }, $unset: { emailVerifyHash: 1, emailVerifyExpires: 1 } },
            { returnDocument: "after" }
        );
        if (!u) throw new Expresserror("This verification link is invalid or has expired. Please request a new one from your profile.", 400);
        if (req.session) delete req.session.devVerifyLink;
        setFlash(req, "success", "Email verified. You can now book stays and host.");
        res.redirect(req.isAuthenticated() ? "/profile" : "/login");
    }));

    router.post("/verify-email/resend", isLoggedIn, mailLimiter, wrapAsync(async (req, res) => {
        if (req.user.emailVerified) { setFlash(req, "success", "Your email is already verified."); return res.redirect("/profile"); }
        const u = await User.findById(req.user._id).select("+emailVerifySentAt username email");
        if (u.emailVerifySentAt && Date.now() - u.emailVerifySentAt.getTime() < 60 * 1000) {
            setFlash(req, "error", "Please wait a minute before asking for another email.");
            return res.redirect("/profile");
        }
        await issueEmailVerification(u, req);
        setFlash(req, "success", "Verification email sent. Please check your inbox.");
        res.redirect("/profile");
    }));

    // ---------- Forgot / reset password ----------
    router.get("/forgot", (req, res) => res.render("users/forgot.ejs", { pageTitle: "Forgot password", error: null, sent: false, devLink: null, email: "", recoveryError: null, recoveryLogin: "" }));

    router.post("/forgot", authLimiter, mailLimiter, wrapAsync(async (req, res) => {
        const { error, value } = bodyOf(V.forgot, req);
        if (error) return res.status(400).render("users/forgot.ejs", { pageTitle: "Forgot password", error: error.details[0].message, sent: false, devLink: null, email: String(req.body.email || "").slice(0, 254) });

        let devLink = null;
        const user = await User.findOne({ email: value.email });
        if (user && !user.disabled) {
            const token = randomToken(32);
            await User.updateOne({ _id: user._id }, { $set: { resetHash: sha256(token), resetExpires: new Date(Date.now() + RESET_TTL) } });
            security.log(req, "reset_requested", { user });
            const link = `${baseUrl(req)}/reset/${token}`;
            await sendMail({ to: user.email, ...templates.resetPassword(user, link) });
            if (!isProd && !smtpOn()) devLink = link;
        }
        // Account ho ya na ho, jawab ek jaisa: koi kisi ka email check nahi kar sakta
        res.render("users/forgot.ejs", { pageTitle: "Forgot password", error: null, sent: true, devLink, email: value.email });
    }));

    const findByResetToken = async (token) => {
        if (!/^[a-f0-9]{64}$/.test(String(token))) return null;
        return User.findOne({ resetHash: sha256(token), resetExpires: { $gt: new Date() } }).select("+resetHash +resetExpires");
    };

    router.get("/reset/:token", wrapAsync(async (req, res) => {
        const u = await findByResetToken(req.params.token);
        if (!u) throw new Expresserror("This reset link is invalid or has expired. Please ask for a new one.", 400);
        res.render("users/reset.ejs", { pageTitle: "Choose a new password", error: null, token: req.params.token });
    }));

    router.post("/reset/:token", authLimiter, wrapAsync(async (req, res) => {
        const u = await findByResetToken(req.params.token);
        if (!u) throw new Expresserror("This reset link is invalid or has expired. Please ask for a new one.", 400);
        const { error, value } = bodyOf(V.reset, req);
        if (error) return res.status(400).render("users/reset.ejs", { pageTitle: "Choose a new password", error: error.details[0].message, token: req.params.token });

        const weak = await passwords.newPasswordError(value.password, { username: u.username, email: u.email });
        if (weak) return res.status(400).render("users/reset.ejs", { pageTitle: "Choose a new password", error: weak, token: req.params.token });

        // Atomic: the link works once, even if the form is sent twice at the same moment
        const used = await User.updateOne({ _id: u._id, resetHash: u.resetHash }, { $unset: { resetHash: 1, resetExpires: 1 } });
        if (!used.modifiedCount) throw new Expresserror("This reset link is invalid or has expired. Please ask for a new one.", 400);
        await authService.setPassword(u._id, value.password);      // Argon2id, lock bhi khul gaya
        await security.revokeOthers(u._id);                        // every login made with the old password ends
        security.log(req, "password_reset", { user: u });
        await security.notify(req, u, "your password was reset", ["All devices were logged out."]);
        setFlash(req, "success", "Password updated. Please log in with your new password.");
        res.redirect("/login");
    }));

    // ---------- Profile ----------
    router.get("/profile", isLoggedIn, wrapAsync(async (req, res) => {
        const u = await User.findById(req.user._id).select("+phoneOtpExpires +phonePendingEnc +recoveryCodes");
        const myPasskeys = await Passkey.find({ user: u._id }).sort({ createdAt: -1 }).select("name createdAt lastUsedAt backedUp").lean();
        const recoveryLeft = (u.recoveryCodes || []).length;
        const viaPasskey = !!(req.session.strongAuthAt && Date.now() - req.session.strongAuthAt < 10 * 60 * 1000);
        const [sessions, events] = await Promise.all([security.listSessions(u), security.recentEvents(u._id, 12)]);
        const pendingPhone = u.phonePendingEnc && u.phoneOtpExpires && u.phoneOtpExpires > new Date() ? decrypt(u.phonePendingEnc) : "";
        const devVerifyLink = req.session.devVerifyLink || null;
        const devOtp = req.session.devOtp || null;
        res.render("users/profile.ejs", {
            pageTitle: "Your profile", me: u,
            pendingPhone: pendingPhone ? pendingPhone.replace(/\d(?=\d{4})/g, "•") : "",
            smsReady: smsReady(), smsAlerts: smsAlerts(), devVerifyLink, devOtp: pendingPhone ? devOtp : null, myPasskeys, recoveryLeft, viaPasskey,
            sessions, events, thisSession: req.session.lsid || null, methodLabel: security.METHOD_LABEL
        });
    }));

    router.post("/profile", isLoggedIn, wrapAsync(async (req, res) => {
        const { error, value } = bodyOf(V.profile, req);
        if (error) { setFlash(req, "error", error.details[0].message); return res.redirect("/profile"); }
        await User.updateOne({ _id: req.user._id }, { $set: { name: value.name.replace(/[\u0000-\u001F\u007F]/g, "") } });
        setFlash(req, "success", "Profile updated.");
        res.redirect("/profile");
    }));

    // Profile photo: the new one is saved first, then the old file goes
    const dropPhoto = (url) => url ? afterResponse("old profile photo", () => removeStored([url])) : null;
    router.post("/profile/photo", isLoggedIn, photoLimiter, uploadAvatar, wrapAsync(async (req, res) => {
        const no = (msg) => { setFlash(req, "error", msg); res.redirect("/profile"); };
        if (req.uploadError) return no(req.uploadError);
        if (!req.file) return no("Choose a photo first.");
        let url;
        try { [url] = await persistFiles([req.file]); } catch (e) { return no(e.message); }
        const before = await User.findOneAndUpdate({ _id: req.user._id }, { $set: { avatar: url } }).select("avatar").lean();
        await dropPhoto(before ? before.avatar : url);
        setFlash(req, "success", "Your profile photo is saved.");
        res.redirect("/profile");
    }));
    router.post("/profile/photo/remove", isLoggedIn, photoLimiter, wrapAsync(async (req, res) => {
        const before = await User.findOneAndUpdate({ _id: req.user._id }, { $unset: { avatar: 1 } }).select("avatar").lean();
        await dropPhoto(before && before.avatar);
        setFlash(req, "success", "Your profile photo is removed.");
        res.redirect("/profile");
    }));

    router.post("/profile/password", isLoggedIn, authLimiter, wrapAsync(async (req, res) => {
        const { error, value } = bodyOf(V.changePassword, req);
        if (error) { setFlash(req, "error", error.details[0].message); return res.redirect("/profile#security"); }
        // Google/GitHub account jiska abhi password nahi: pehli baar set karne ke liye purana password nahi chahiye
        // Just logged in with a passkey (e.g. from "Forgot password"): 10 minutes to choose a new password without the old one
        const viaPasskey = req.session.strongAuthAt && Date.now() - req.session.strongAuthAt < 10 * 60 * 1000;
        const needCurrent = authService.hasPassword(req.user) && !viaPasskey;
        if (needCurrent && !value.current) { setFlash(req, "error", "Enter your current password"); return res.redirect("/profile#security"); }
        if (needCurrent && !(await authService.checkPassword(req.user._id, value.current))) {
            setFlash(req, "error", "Your current password is not correct.");
            return res.redirect("/profile#security");
        }
        const weak = await passwords.newPasswordError(value.password, { username: req.user.username, email: req.user.email });
        if (weak) { setFlash(req, "error", weak); return res.redirect("/profile#security"); }
        await authService.setPassword(req.user._id, value.password);
        req.session.authAt = Date.now();   // ye session chalta rahe; baaki devices ke purane logins band ho jayenge
        await security.revokeOthers(req.user._id, req.session.lsid);
        security.log(req, "password_changed", { user: req.user });
        await security.notify(req, req.user, "your password was changed", ["Your other devices were logged out."]);
        setFlash(req, "success", "Password changed.");
        res.redirect("/profile#security");
    }));

    // ---------- Phone + OTP ----------
    router.post("/profile/phone", isLoggedIn, otpLimiter, wrapAsync(async (req, res) => {
        if (!smsReady()) { setFlash(req, "error", "Phone verification isn't available right now."); return res.redirect("/profile#phone"); }
        const { error, value } = bodyOf(V.phone, req);
        const number = error ? null : normalizePhone(value.phone);
        if (!number) { setFlash(req, "error", "Please enter a valid mobile number (10 digits for India, or with country code)."); return res.redirect("/profile#phone"); }

        const u = await User.findById(req.user._id).select("+phoneOtpSentAt");
        if (u.phoneOtpSentAt && Date.now() - u.phoneOtpSentAt.getTime() < 45 * 1000) {
            setFlash(req, "error", "Please wait a few seconds before asking for another code.");
            return res.redirect("/profile#phone");
        }
        if (!smsDevMode()) {
            const place = await takeSms(u._id);
            if (place !== "ok") {
                setFlash(req, "error", place === "user" ? "You have asked for too many codes today. Please try again tomorrow." : "We can't send more codes today. Please try again tomorrow.");
                return res.redirect("/profile#phone");
            }
        }
        const otp = makeOtp();
        await User.updateOne({ _id: u._id }, { $set: {
            phonePendingEnc: encrypt(number), phoneOtpHash: hashOtp(String(u._id), otp),
            phoneOtpExpires: new Date(Date.now() + OTP_TTL), phoneOtpAttempts: 0, phoneOtpSentAt: new Date()
        } });
        const r = await sendSms(number, `Your Stayora verification code is ${otp}. It is valid for 10 minutes. Do not share it with anyone.`, { otp });
        if (!r.ok) {
            // Nothing was sent, so the page must not ask for a code
            await User.updateOne({ _id: u._id }, { $unset: { phonePendingEnc: 1, phoneOtpHash: 1, phoneOtpExpires: 1 } });
            setFlash(req, "error", r.error === "india_only" ? "We can only send codes to Indian mobile numbers right now." : "We couldn't send the SMS right now. Please try again in a bit." + (req.user.role === "admin" ? ` (${r.error})` : ""));
            return res.redirect("/profile#phone");
        }
        if (smsDevMode() && r.dev) req.session.devOtp = otp;   // sirf development mein
        setFlash(req, "success", "We sent a 6 digit code to your mobile number.");
        res.redirect("/profile#phone");
    }));

    router.post("/profile/phone/verify", isLoggedIn, otpLimiter, wrapAsync(async (req, res) => {
        const { error, value } = bodyOf(V.otp, req);
        if (error) { setFlash(req, "error", error.details[0].message); return res.redirect("/profile#phone"); }

        // Attempts pehle atomic badhao (parallel guesses se bhi 5 se zyada koshish nahi ho sakti)
        const u = await User.findOneAndUpdate({ _id: req.user._id }, { $inc: { phoneOtpAttempts: 1 } }, { returnDocument: "after" })
            .select("+phoneOtpHash +phoneOtpExpires +phoneOtpAttempts +phonePendingEnc");
        if (!u || !u.phoneOtpHash || !u.phoneOtpExpires || u.phoneOtpExpires < new Date()) {
            setFlash(req, "error", "That code has expired. Please request a new one.");
            return res.redirect("/profile#phone");
        }
        if (u.phoneOtpAttempts > 5) {
            await User.updateOne({ _id: u._id }, { $unset: { phoneOtpHash: 1, phoneOtpExpires: 1, phonePendingEnc: 1 } });
            setFlash(req, "error", "Too many wrong attempts. Please request a new code.");
            return res.redirect("/profile#phone");
        }
        if (!safeEqual(hashOtp(String(u._id), value.otp), u.phoneOtpHash)) {
            setFlash(req, "error", `Wrong code. ${Math.max(0, 5 - u.phoneOtpAttempts)} attempt(s) left.`);
            return res.redirect("/profile#phone");
        }
        const number = decrypt(u.phonePendingEnc);
        await User.updateOne({ _id: u._id }, { $set: { phoneEnc: u.phonePendingEnc, phoneLast4: number.slice(-4), phoneVerified: true },
            $unset: { phonePendingEnc: 1, phoneOtpHash: 1, phoneOtpExpires: 1, phoneOtpAttempts: 1 } });
        delete req.session.devOtp;
        setFlash(req, "success", "Mobile number verified.");
        res.redirect("/profile#phone");
    }));

    router.post("/profile/phone/remove", isLoggedIn, wrapAsync(async (req, res) => {
        await User.updateOne({ _id: req.user._id }, { $set: { phoneVerified: false, phoneLast4: "" }, $unset: { phoneEnc: 1, phonePendingEnc: 1, phoneOtpHash: 1, phoneOtpExpires: 1 } });
        delete req.session.devOtp;
        setFlash(req, "success", "Mobile number removed.");
        res.redirect("/profile#phone");
    }));

    // ---------- 2-step verification (authenticator app) ----------
    // Setup: secret banao (abhi "pending"), QR dikhao, app ka code daalne par hi chalu. Chalu hote hi 8 backup codes (sirf ek baar dikhte hain).
    const twofaPage = (res, data) => res.render("users/twofa.ejs", { pageTitle: "2-step verification", qr: null, secret: null, backup: null, ...data });
    const codeOk = (v) => typeof v === "string" && v.trim().length > 0 && v.trim().length <= 20;

    router.post("/account/2fa/setup", isLoggedIn, authLimiter, security.requireRecentAuth({ setFlash, wantsJson: () => false }), wrapAsync(async (req, res) => {
        if (req.user.totpEnabled) { setFlash(req, "success", "2-step verification is already on."); return res.redirect("/profile#twofa"); }
        await User.updateOne({ _id: req.user._id }, { $set: { totpPendingEnc: encrypt(totp.newSecret()) } });
        res.redirect("/account/2fa");
    }));

    router.get("/account/2fa", isLoggedIn, wrapAsync(async (req, res) => {
        const u = await User.findById(req.user._id).select("+totpPendingEnc");
        const secret = u.totpPendingEnc && decrypt(u.totpPendingEnc);
        if (u.totpEnabled || !secret) return res.redirect("/profile#twofa");
        const qr = await QRCode.toDataURL(totp.otpauthUrl(secret, u.email || u.username), { width: 220, margin: 1 });
        twofaPage(res, { qr, secret: secret.replace(/(.{4})/g, "$1 ").trim() });
    }));

    router.post("/account/2fa/enable", isLoggedIn, otpLimiter, wrapAsync(async (req, res) => {
        const u = await User.findById(req.user._id).select("+totpPendingEnc");
        const secret = u.totpPendingEnc && decrypt(u.totpPendingEnc);
        if (u.totpEnabled || !secret) return res.redirect("/profile#twofa");
        const step = totp.verify(secret, req.body.code);
        if (step === null) { setFlash(req, "error", "That code didn't work. Check the time on your phone and try the newest code."); return res.redirect("/account/2fa"); }
        const codes = totp.backupCodes();
        const on = await User.updateOne({ _id: u._id, totpEnabled: { $ne: true } }, {
            $set: { totpEnabled: true, totpSecretEnc: u.totpPendingEnc, totpLastStep: step, totpBackup: codes.map(c => sha256(totp.normBackup(c))) },
            $unset: { totpPendingEnc: 1 }
        });
        if (!on.modifiedCount) return res.redirect("/profile#twofa");
        // First second factor of this account, just proven with a code: this login now counts as a 2-step login
        if (!(await Passkey.exists({ user: u._id }))) {
            req.session.mfa = true;
            if (req.session.lsid) await LoginSession.updateOne({ _id: req.session.lsid }, { $set: { mfa: true } });
        }
        security.log(req, "2fa_enabled", { user: u });
        await security.notify(req, u, "2-step verification was turned on");
        res.set("Cache-Control", "no-store");
        twofaPage(res, { backup: codes });
    }));

    // Band karne ke liye password + abhi ka code (ya backup code) dono chahiye
    router.post("/account/2fa/disable", isLoggedIn, authLimiter, wrapAsync(async (req, res) => {
        const back = () => res.redirect("/profile#twofa");
        if (!req.user.totpEnabled) return back();
        const pw = req.body.password;
        const u = req.user;
        // Password wala account: password bhi chahiye. (Sirf Google/GitHub wala account: sirf code.)
        if (authService.hasPassword(u)) {
            if (typeof pw !== "string" || !pw || pw.length > 128) { setFlash(req, "error", "Enter your password."); return back(); }
            if (!(await authService.checkPassword(u._id, pw))) { setFlash(req, "error", "Your password is not correct."); return back(); }
        }
        const r = await checkSecondFactor(u._id, req.body.code);
        if (!r) { security.log(req, "2fa_disable_failed", { user: u, ok: false }); setFlash(req, "error", "That code didn't work."); return back(); }
        await User.updateOne({ _id: u._id }, { $set: { totpEnabled: false }, $unset: { totpSecretEnc: 1, totpPendingEnc: 1, totpLastStep: 1, totpBackup: 1 } });
        security.log(req, "2fa_disabled", { user: u });
        await security.notify(req, u, "2-step verification was turned off", ["If this wasn't you, change your password and turn it back on."]);
        setFlash(req, "success", "2-step verification is off.");
        back();
    }));

    // Login aur disable dono yahi use karte hain. App ka code (har code sirf ek baar) ya backup code (use hote hi khatam).
    // Return: "totp" | "backup" | null
    async function checkSecondFactor(userId, code) {
        if (!codeOk(code)) return null;
        const u = await User.findById(userId).select("+totpSecretEnc +totpLastStep +totpBackup");
        if (!u || !u.totpEnabled) return null;
        const secret = decrypt(u.totpSecretEnc);
        const c = String(code).trim();
        if (/^\d{6}$/.test(c.replace(/\s+/g, ""))) {
            if (!secret) return null;
            const step = totp.verify(secret, c, { lastStep: u.totpLastStep ?? -1 });
            if (step === null) return null;
            // Atomic: do requests ek hi code ek saath bhejein to sirf ek chalega
            const r = await User.updateOne({ _id: u._id, $or: [{ totpLastStep: { $lt: step } }, { totpLastStep: { $exists: false } }] }, { $set: { totpLastStep: step } });
            return r.modifiedCount ? "totp" : null;
        }
        const h = sha256(totp.normBackup(c));
        const r = await User.updateOne({ _id: u._id, totpBackup: h }, { $pull: { totpBackup: h } });
        return r.modifiedCount ? "backup" : null;
    }

    router.issueEmailVerification = issueEmailVerification;
    router.checkSecondFactor = checkSecondFactor;
    return router;
};
