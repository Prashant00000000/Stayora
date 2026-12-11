// "Continue with Google / GitHub" (OAuth 2.0 authorization code flow, written without extra packages).
// Safety:
//  * state: a random value kept in the session and checked on return (stops login CSRF / mix-up)
//  * PKCE (S256): the code can only be exchanged by the browser session that started the login
//  * only a VERIFIED email from the provider is ever used to find or link an account
// Turn a provider on by setting its two env vars (see .env.example). Without them its button is hidden.
const crypto = require("crypto");

const PROVIDERS = {
    google: {
        name: "Google",
        id: () => process.env.GOOGLE_CLIENT_ID, secret: () => process.env.GOOGLE_CLIENT_SECRET,
        authorize: "https://accounts.google.com/o/oauth2/v2/auth",
        token: "https://oauth2.googleapis.com/token",
        scope: "openid email profile",
        extra: { prompt: "select_account" },
        async profile(accessToken) {
            const r = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: "Bearer " + accessToken }, signal: AbortSignal.timeout(8000) });
            if (!r.ok) throw new Error("google userinfo " + r.status);
            const p = await r.json();
            return { id: String(p.sub || ""), email: p.email_verified === true ? String(p.email || "").toLowerCase() : "", name: String(p.name || "").slice(0, 60), hint: String(p.email || "").split("@")[0] };
        }
    },
    github: {
        name: "GitHub",
        id: () => process.env.GITHUB_CLIENT_ID, secret: () => process.env.GITHUB_CLIENT_SECRET,
        authorize: "https://github.com/login/oauth/authorize",
        token: "https://github.com/login/oauth/access_token",
        scope: "read:user user:email",
        extra: { allow_signup: "true" },
        async profile(accessToken) {
            const h = { Authorization: "Bearer " + accessToken, Accept: "application/vnd.github+json", "User-Agent": "Stayora" };
            const [u, e] = await Promise.all([
                fetch("https://api.github.com/user", { headers: h, signal: AbortSignal.timeout(8000) }),
                fetch("https://api.github.com/user/emails", { headers: h, signal: AbortSignal.timeout(8000) })
            ]);
            if (!u.ok) throw new Error("github user " + u.status);
            const p = await u.json();
            const emails = e.ok ? await e.json() : [];
            // Primary + verified first, else any verified one. An unverified email is never used.
            const list = Array.isArray(emails) ? emails.filter(x => x && x.verified) : [];
            const best = list.find(x => x.primary) || list[0];
            return { id: String(p.id || ""), email: best ? String(best.email).toLowerCase() : "", name: String(p.name || p.login || "").slice(0, 60), hint: String(p.login || "") };
        }
    }
};

const enabled = (key) => { const p = PROVIDERS[key]; return !!(p && p.id() && p.secret()); };
const enabledList = () => Object.keys(PROVIDERS).filter(enabled).map(k => ({ key: k, name: PROVIDERS[k].name }));

const b64url = (buf) => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

// Step 1: build the provider's login URL and the values to keep in the session
function start(key, redirectUri) {
    const p = PROVIDERS[key];
    const state = b64url(crypto.randomBytes(32));
    const verifier = b64url(crypto.randomBytes(48));
    const challenge = b64url(crypto.createHash("sha256").update(verifier).digest());
    const q = new URLSearchParams({
        client_id: p.id(), redirect_uri: redirectUri, response_type: "code", scope: p.scope,
        state, code_challenge: challenge, code_challenge_method: "S256", ...p.extra
    });
    return { url: p.authorize + "?" + q.toString(), state, verifier };
}

const sameState = (a, b) => {
    const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
    return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
};

// Step 2: swap the one-time code for an access token, then read the profile
async function finish(key, code, verifier, redirectUri) {
    const p = PROVIDERS[key];
    const r = await fetch(p.token, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: new URLSearchParams({ client_id: p.id(), client_secret: p.secret(), code: String(code), redirect_uri: redirectUri, grant_type: "authorization_code", code_verifier: verifier }),
        signal: AbortSignal.timeout(8000)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new Error(key + " token " + r.status + " " + (j.error || ""));
    return p.profile(j.access_token);
}

module.exports = { PROVIDERS, enabled, enabledList, start, finish, sameState };
