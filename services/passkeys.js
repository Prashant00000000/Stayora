// Passkeys (WebAuthn) with @simplewebauthn/server: add a passkey to an account, and log in with one.
// The browser part is public/js/passkey.js.
// Loaded on first use, not at startup: it is a large library and only passkey pages need it (faster cold starts)
let waLib = null;
const wa = () => waLib || (waLib = require("@simplewebauthn/server"));
const Passkey = require("../Models/passkey.js");

const MAX_PER_USER = 10;
const CHALLENGE_TTL = 5 * 60 * 1000;

// Which site the passkey belongs to. WEBAUTHN_RP_ID / WEBAUTHN_ORIGIN override; otherwise BASE_URL, otherwise the
// request's own host (local development).
// A local copy (npm start, docker compose) often reuses the live site's BASE_URL, but a browser on localhost can only
// make or use passkeys for "localhost": there the passkey belongs to localhost. Never on Vercel. The browser still
// checks the origin and the server still checks both origin and RP ID.
function rp(req) {
    const own = `${req.protocol}://${req.get("host")}`;
    let origin = (process.env.WEBAUTHN_ORIGIN || process.env.BASE_URL || own).replace(/\/$/, "");
    let rpID = process.env.WEBAUTHN_RP_ID || new URL(origin).hostname;
    if (!process.env.VERCEL && req.hostname === "localhost" && rpID !== "localhost") { origin = own; rpID = "localhost"; }
    return { origin, rpID, rpName: "Stayora" };
}

async function registrationOptions(req, user) {
    const { rpID, rpName } = rp(req);
    const existing = await Passkey.find({ user: user._id }).select("credId transports").lean();
    const options = await wa().generateRegistrationOptions({
        rpName, rpID,
        userName: user.username,
        userDisplayName: user.name || user.username,
        userID: Buffer.from(String(user._id), "hex"),
        attestationType: "none",
        excludeCredentials: existing.map(p => ({ id: p.credId, transports: p.transports })),
        // A "discoverable" passkey: the device remembers the account, so login needs no username
        authenticatorSelection: { residentKey: "required", userVerification: "required" }
    });
    return { options, count: existing.length };
}

async function register(req, user, response, expectedChallenge, name) {
    const { origin, rpID } = rp(req);
    const v = await wa().verifyRegistrationResponse({ response, expectedChallenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true });
    if (!v.verified || !v.registrationInfo) return null;
    const { credential, credentialDeviceType, credentialBackedUp } = v.registrationInfo;
    return Passkey.create({
        user: user._id, credId: credential.id, publicKey: Buffer.from(credential.publicKey), counter: credential.counter || 0,
        transports: (response.response && response.response.transports) || credential.transports || [],
        name: String(name || "").replace(/[\u0000-\u001F\u007F<>]/g, "").trim().slice(0, 40) || "Passkey",
        deviceType: credentialDeviceType, backedUp: !!credentialBackedUp
    });
}

// Login: no allowCredentials list, so the device offers whichever Stayora passkeys it has (no username needed)
const authenticationOptions = (req) => wa().generateAuthenticationOptions({ rpID: rp(req).rpID, userVerification: "required" });

// Returns the Passkey (with .user id) on success, or null
async function authenticate(req, response, expectedChallenge) {
    if (!response || typeof response.id !== "string" || response.id.length > 1400) return null;
    const pk = await Passkey.findOne({ credId: response.id });
    if (!pk) return null;
    const { origin, rpID } = rp(req);
    let v;
    try {
        v = await wa().verifyAuthenticationResponse({
            response, expectedChallenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
            credential: { id: pk.credId, publicKey: new Uint8Array(pk.publicKey), counter: pk.counter, transports: pk.transports }
        });
    } catch (e) { return null; }
    if (!v.verified) return null;
    // The account the device says this is must match the one we stored the passkey for
    if (response.response && response.response.userHandle) {
        const handle = Buffer.from(response.response.userHandle, "base64url").toString("hex");
        if (handle !== String(pk.user)) return null;
    }
    await Passkey.updateOne({ _id: pk._id }, { $set: { counter: v.authenticationInfo.newCounter, lastUsedAt: new Date() } });
    return pk;
}

const fresh = (c) => c && typeof c.challenge === "string" && Date.now() - c.at < CHALLENGE_TTL;

module.exports = { rp, registrationOptions, register, authenticationOptions, authenticate, fresh, MAX_PER_USER };
