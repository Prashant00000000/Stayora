# Stayora security notes

How login and accounts are protected, what to set when deploying, and what to do if an account is taken over.
References: OWASP ASVS 4 (V2 authentication, V3 sessions, V4 access control) and the OWASP Authentication Cheat Sheet.

## How it works

| Area | What the app does | Code |
|---|---|---|
| Passwords | Argon2id (19 MiB, 2 passes) with a secret pepper (`PASSWORD_PEPPER`). Old PBKDF2 hashes are upgraded at login. 10–64 characters, mixed types, checked against known leaks (HIBP, k-anonymity). | `utils/password.js` |
| Wrong passwords | After 5 misses in a row, password login waits 1, 2, 4… up to 60 minutes. Wrong 2-step codes count too. The owner gets an email. The same message for "no such user" and "wrong password". | `services/auth.js` |
| Rate limits | Per IP: login/signup 10 per 15 min, passkey login 40, account actions 30. | `app.js`, `routes/recovery.js` |
| Google / GitHub | Authorization code flow with PKCE (S256) and `state`. Google: `nonce`, and the ID token's issuer, audience, expiry and issue time are checked. Only a provider-verified email links accounts. Linking an account whose email was never verified removes its unknown password and ends its sessions. | `services/oauth.js`, `app.js` |
| Passkeys | WebAuthn with user verification required, discoverable keys, 5-minute single-use challenges, origin and RP ID checked, signature counter, owner handle checked. Up to 10 per account; each can be removed. Only public keys are stored. | `services/passkeys.js`, `routes/recovery.js` |
| 2-step verification | TOTP (each code once), 8 one-time backup codes, secret encrypted at rest. | `routes/account.js`, `utils/totp.js` |
| Sessions | `HttpOnly`, `Secure` (production), `SameSite=Lax` cookie. New session id at login (stops session fixation). Every login is a `LoginSession`: it ends after 7 days unused or 30 days total (admins: 2 hours / 12 hours). Users see their logins and can end one, or all others. Password change or reset ends other logins. Logout ends the session on the server. | `services/security.js`, `routes/security.js` |
| Step-up | Adding/removing a passkey, making recovery codes, turning on 2-step, connecting or removing Google/GitHub need a login from the last 30 minutes. | `services/security.js` |
| Admins | Role is checked on the server for every `/admin` request. Admin pages need a login with a 2-step code or a passkey. Every admin change is logged. | `utils/guards.js`, `routes/admin.js` |
| Recovery | Reset links: random 256-bit token, only the hash is stored, 1 hour, single use (atomic). Recovery codes: 10 one-time codes, only hashes stored. A reset never skips 2-step verification. No security questions. | `routes/account.js`, `routes/recovery.js` |
| Alerts | Email to the owner on: login from a new browser, password changed or reset, 2-step on/off, passkey added/removed, recovery codes made or used, Google/GitHub connected/removed, account paused after wrong passwords. | `services/security.js` |
| Links typed by hosts (calendar sync) | The server opens only `https` addresses on the normal port whose IP address is public. The IP is checked while connecting and again for every redirect (no DNS rebinding). 7 seconds and 2 MB at most; the page never says why a link failed. The links are stored encrypted, and from a calendar only the taken nights are kept. | `utils/safeFetch.js`, `services/calendarSync.js` |
| Addresses and door codes | The exact address, door code and WiFi of a place are encrypted (AES-256-GCM) in their own collection, never in the listing. Only the guest of a confirmed booking gets them: the address after paying, the rest from 48 hours before check-in until checkout day. Pages with them are not cached. Admins only see whether an address was added. | `services/stayGuide.js` |
| Security log | Logins, failures, lockouts, changes and admin actions, 180 days. Never passwords, codes, tokens or session ids. IPs are shortened. Admin page: `/admin/security`. | `Models/securityEvent.js` |
| Web | CSP (only listed script/style/frame hosts, no plugins, no framing, no foreign `<base>`), Helmet headers, CSRF check (Origin/Referer and `Sec-Fetch-Site`), only plain on-site paths for redirects, Joi validation with unknown fields dropped, null bytes stripped. | `app.js` |

## Deployment settings (Vercel → Settings → Environment Variables)

| Variable | Needed | Note |
|---|---|---|
| `SESSION_SECRET` | yes | long random value |
| `PASSWORD_PEPPER` | yes | 16+ characters. **Never change or remove it**: every password made with it would stop working. |
| `BASE_URL` | yes | `https://stayora-two.vercel.app` (used for OAuth redirect, passkeys and email links) |
| `GOOGLE_CLIENT_ID/SECRET`, `GITHUB_CLIENT_ID/SECRET` | for those buttons | redirect URIs must be exactly `BASE_URL/auth/<provider>/callback` |
| `SMTP_*` | for security emails | without it, alerts and reset emails are not sent |
| `ADMIN_MFA` | no | leave unset. `off` turns off the admin 2-step rule: emergencies only. |
| `WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGIN` | no | only if the site moves to another domain |

## If an account is taken over

1. Use "Forgot password" (email link, a passkey or a recovery code). A reset logs out every device.
2. Profile → "Where you're logged in" → "Log out of all other devices".
3. Check "Recent security activity", Passkeys and Connected accounts. Remove anything you don't recognise.
4. Turn on 2-step verification.
5. If the email account itself was taken, contact support. An admin can suspend the account (`/admin`), which ends its sessions at once.

Admin locked out of their 2-step device: run `node scripts/make-admin.js <username> --reset-2fa` (and `--unlock` if it is locked) from a trusted machine with the database URL, then log in and set 2-step up again.

## Known limits (next steps)

- Inline scripts are still allowed by the CSP (`'unsafe-inline'`). Moving them into files (or nonces) would make XSS much harder.
- IP rate limits are kept in memory, so on Vercel each server instance counts separately. The per-account lock is in the database and always applies. A shared store (Redis/Upstash) would make IP limits exact.
- No CAPTCHA. A free option is Cloudflare Turnstile after a few failed logins from one IP.
- Signup says when a username or email is already used (needed for usability; it lets someone check whether an email has an account).
- The account lock can be triggered on purpose by someone guessing; the owner can still use a passkey, Google/GitHub or "Forgot password".
- HIBP leak check is skipped if that service doesn't answer within 2.5 seconds.
- Database user: give the app's MongoDB Atlas user only `readWrite` on the Stayora database, and restrict network access where possible.
