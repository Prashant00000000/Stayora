# Stayora: production improvements

Branch: `security-hardening`, based on `main` at commit 9528ad5. Nothing has been committed, pushed or deployed yet.
Date: 2026-12-12.

This document covers the 20 weaknesses from the review. For each one it says what changed, how it was checked, and what is still open. "Verified" means a test or a command was run on this machine. Nothing here was checked against Razorpay, Atlas, Vercel or GitHub, because those need access I don't have or a deployment that hasn't happened yet.

## Status of all 20

| # | Weakness | Status | Evidence |
|---|---|---|---|
| 1 | No monitoring or alerting | **FIXED AND VERIFIED** locally. Sentry needs **EXTERNAL CONFIGURATION** | `tests/ops.test.js` checks the request ID, scrubbing, CSP and browser reports. `@sentry/node` is optional and not installed. |
| 2 | No backups | **IMPLEMENTED, drill verified locally**. The schedule needs **EXTERNAL CONFIGURATION** | A backup, verify and restore drill on a temporary local database: 1,534 documents restored identical. A wrong key, a changed file and a non-empty target are all refused. |
| 3 | No CI | **IMPLEMENTED BUT NOT VERIFIED** on GitHub (not pushed) | Each step passes locally: syntax check, type check, 72 unit tests, 196 integration tests, `npm audit` (0 vulnerabilities). |
| 4 | No payment reconciliation | **FIXED AND VERIFIED** (fake gateway) | 5 tests: a missed capture is confirmed, a wrong amount becomes a discrepancy, an authorized payment is not treated as paid, a gateway outage changes nothing, and two runs at once do the work once. |
| 5 | No refund reconciliation | **FIXED AND VERIFIED** (fake gateway) | 3 tests: a refund Razorpay already made is recorded, a refund that never reached Razorpay is marked failed and never resent automatically, and a retry asks Razorpay before sending. |
| 6 | Single all-powerful admin role | **FIXED AND VERIFIED** | Tests cover each role's pages and actions, that you can't change your own role, and that the last super admin stays. Existing admins become super, so nobody is locked out. |
| 7 | No maker-checker or anomaly alerts on refunds | **FIXED AND VERIFIED** | Tests: a large refund waits for approval, the requester can't approve it, it is sent once, small refunds go at once, and a surge raises an alert. |
| 8 | CSP allowed `'unsafe-inline'` scripts | **FIXED AND VERIFIED** by tests. A browser check of Razorpay Checkout on a Preview is still needed | Tests check the per-response nonce, `script-src-attr 'none'`, and that every inline script carries the nonce. `CSP_MODE=report-only` is the rollout switch. |
| 9 | No bot protection | **IMPLEMENTED AND VERIFIED** with a fake verifier. It needs **EXTERNAL CONFIGURATION** (Turnstile keys) | Test: normal visitors see no CAPTCHA, a risky login must pass it, and a bad token is refused. |
| 10 | Session security | **ALREADY IN PLACE; reviewed** | Rotation on login, idle and absolute timeouts, revoke, new-device emails, and recent login required for money. Sessions are not bound to IP (by design). Denied admin actions are now logged. |
| 11 | `app.js` too big | **PARTLY DONE; rest DEFERRED WITH REASON** | CSP moved to `utils/csp.js` and browser reports to `routes/reports.js` (61 lines). Moving the auth and listing routes is a larger change and should be its own reviewed PR. |
| 12 | Transactions | **EVALUATED; DEFERRED WITH REASON** | See "Transactions" below. |
| 13 | No background job queue | **FIXED AND VERIFIED** | MongoDB-backed queue. Test: runs once, keyed enqueue is idempotent, payload encrypted, backoff, gives up and alerts. |
| 14 | CPU-heavy work | **MEASURED; DEFERRED WITH REASON** | `npm run bench:cpu`: Argon2id takes 63 ms but runs off the event loop. A PDF e-ticket takes 62 ms on the event loop (p99 delay 47 ms), and only on download. |
| 15 | No TypeScript | **IMPLEMENTED AND VERIFIED** | `npm run typecheck` now checks all server code (app, routes, services, utils, models, scripts) with real Node types (`@types/node`, dev only). It started at 123 errors, mostly loose option types, now 0. Not yet `strict`, and mongoose is still typed loosely. |
| 16 | No load testing | **FIXED AND VERIFIED** | Local: 20 users for 20 s, 2,607 requests, 0 errors, p95 230 ms. Production (2026-12-14, with the owner's permission): a capped `--production-smoke` run, 5 users for 60 s, GET only: 717 requests, 0 errors, p50 97 ms, p95 188 ms, p99 586 ms, max 7.2 s (a cold start). |
| 17 | DB connection pooling | **IMPLEMENTED BUT NOT VERIFIED** on Vercel | Pool of 5 per function on Vercel (20 for a long-running server), and idle connections close after 60 s. |
| 18 | Caching and search | **DEFERRED WITH REASON / REQUIRES PAID INFRASTRUCTURE** | See below. |
| 19 | Cron only daily | **IMPLEMENTED**. It needs **EXTERNAL CONFIGURATION** | A GitHub Actions scheduler calls `/internal/cron` every 15 min. A database lease prevents overlapping runs. The cron test passes. |
| 20 | Host payouts, support, call centre | **DESIGN ONLY; REQUIRES PAID INFRASTRUCTURE** | See the design below. No payout code was written, because real payouts need Razorpay Route KYC. |

Tests: `npm test` gives 72 pass, 0 fail. `npm run test:int` gives 196 pass, 0 fail. Before this work the integration suite had 173 tests, so 23 are new. Both were run on 2026-12-12.

## What changed, by area

### 1. Monitoring (`utils/monitor.js`, `Models/opsEvent.js`, Admin > Operations)
- **Request IDs.** Every request gets an `X-Request-Id`. A 500 page shows it as "Reference", so a guest can quote it to support.
- **Event log.** Errors, payment and refund events, and DB disconnects are written as one-line JSON logs, plus `OpsEvent` rows (kept 90 days, capped at 200 per area per 10 minutes).
- **Scrubbing.** Before anything is stored or sent, it removes passwords, secrets, card numbers, emails, phone numbers, Bearer tokens and `rzp_` keys.
- **Alerts** (`monitor.alert`) go out as:
  - an email to `OPS_ALERT_EMAIL`, or `SUPPORT_NOTIFY_EMAIL` if that is unset;
  - a bell notification to every admin whose role can act on it.
  - Alerts are throttled: 5, then a "surge" alert, then quiet for 10 minutes.
- **Browser reports.** CSP violations (`/csp-report`) and JavaScript errors (`/client-errors`) are rate limited, and query strings are dropped.
- **Sentry (optional).** It turns on only when `SENTRY_DSN` is set and `@sentry/node` is installed. It sends no personal data and no tracing.
- **Operations page.** Admin > Operations shows:
  - event counts for the last 24 hours, with filters;
  - "Needs a person" items, with a "Mark resolved" button;
  - when scheduled jobs last ran, and job queue counts;
  - which settings are configured (only whether they are set, never their values).

### 2. Backups (`scripts/backup.js`, `backup-verify.js`, `restore.js`, `.github/workflows/backup.yml`)
- **Format.** The backup file is AES-256-GCM encrypted, gzipped, canonical Extended JSON. That keeps ObjectIds, dates and decimals exactly. No new packages are needed.
- **Read-only.** The backup script only reads from the database.
- **Verify.** The verify script decrypts the file, checks the GCM tag and SHA-256, and compares the document counts.
- **Restore** writes only into an **empty** database. It refuses the live `MONGO_URL` and never drops anything.
- **Schedule.** The daily GitHub Actions backup keeps the encrypted file for 7 days.
- **RPO/RTO.** RPO is 24 hours (daily backup). RTO is about 1 hour for today's data size: create a cluster, restore, change `MONGO_URL` on Vercel, redeploy.

### 3. CI (`.github/workflows/ci.yml`)
- **When it runs:** every push and every pull request.
- **Test job:** a MongoDB 7 service, `npm ci`, a syntax check of every tracked JS file, the type check, unit tests, and integration tests.
- **Audit job:** `npm audit --omit=dev --audit-level=high`.
- **Permissions:** read-only.

### 4 & 5. Reconciliation (`services/reconcile.js`, `services/settlement.js`, gateway reads in `services/payments.js`)
- **What it asks Razorpay.** Only GET calls: `/orders/:id/payments` and `/payments/:id/refunds`. It never creates an order, captures a payment, or refunds.
- **How payments are confirmed.** Only through `settleRazorpay`, the same checks as the browser and the webhook: our order, captured, full amount, INR.
- **Mismatches** go to an admin as a "discrepancy". They never confirm a booking.
- **Retries:**
  - backoff of 15 min, 30 min, 1 h, and so on, capped at 12 h;
  - 6 attempts at most;
  - each payment is claimed with a lease, so two runs at once don't both work on it.
- **Stuck refunds** (still "requested" after 30 minutes) are looked up at Razorpay by our receipt `<code>-R`:
  - If Razorpay has it, it is recorded.
  - If not, no money moved: the refund is marked failed, with a message for an admin. It is never resent automatically.
- **Retry safety.** Retrying a failed refund (booking or duplicate payment) now asks Razorpay first. If the first attempt had actually gone through, for example a timeout after Razorpay accepted it, that refund is recorded instead of a second one being sent. If Razorpay can't be asked, nothing is sent.
- **When it runs:**
  - from `/internal/cron`;
  - every 15 minutes in a long-running server;
  - on "Run reconciliation now" in Admin > Operations.

### 6. Admin roles (`utils/roles.js`, `utils/guards.js` → `requirePermission`)
- **Roles:**
  - super: everything;
  - finance: payments, refunds, approvals, reconciliation, exports;
  - support: support tickets, warnings, reports, announcements;
  - operations: listing approvals and moderation, coupons, reports, announcements, exports.
- **Server checks.** Every `/admin` route checks its permission on the server.
- **Navigation** links appear only if the admin's role allows them.
- **Logging.** Denied attempts are written to the security log.
- **No lockout:**
  - An admin saved before roles existed is a super admin.
  - Nobody can change their own role.
  - The last super admin can't be demoted.
- **Managing roles.** Admin > Admin roles, or `node scripts/make-admin.js <user> --role finance`.

### 7. Maker-checker and anomaly alerts (`Models/refundApproval.js`, `services/refundGuard.js`)
- **Approval rule.** An admin refund at or above `REFUND_APPROVAL_THRESHOLD` (default ₹10,000) becomes a request. A different finance or super admin must approve it.
- **Approving.** It is claimed first (pending → approved), so it is sent once. If the payment changed since the request, nothing is sent.
- **One open request per payment** (unique index).
- **What is not held.** Guest and host cancellations follow the cancellation policy and are not held.
- **Surge alert.** More than `REFUND_SURGE_COUNT` refunds (default 10) or more than `REFUND_SURGE_AMOUNT` (default ₹2,00,000) in 10 minutes raises an alert.

### 8. CSP (`utils/csp.js`)
- **Scripts allowed:**
  - `'self'`;
  - a fresh nonce per response;
  - jsdelivr and Razorpay (and Cloudflare Turnstile when it is configured).
- **No `'unsafe-inline'` for scripts**, and `script-src-attr 'none'`.
- **Inline scripts.** All 12 inline scripts now carry the nonce.
- **Inline handlers.** The 10 inline `onerror` and `onclick` handlers were replaced:
  - `data-img-fallback`, handled by a capture listener in the layout's head;
  - `data-go-back`;
  - a plain GET form on the offline page.
- **Rollout switch.** `CSP_MODE=report-only` keeps the previous policy enforced and only reports what the strict one would block. Use it for the first Production days.

### 9. Bot protection (`services/botCheck.js`)
- **Who sees the check.** Cloudflare Turnstile appears only when an attempt looks risky:
  - 2 or more failed logins in this session;
  - 3 or more failures from this network in 15 minutes;
  - 3 or more signups from this network in an hour;
  - a site-wide wave of more than `LOGIN_SURGE_COUNT` (default 50) failed logins in 10 minutes. That also raises an alert.
- **Token check.** The token is checked on the server.
- **Fail closed.** If Cloudflare can't be reached, a risky attempt is refused with "try again".
- **Without keys** it is off and changes nothing. Rate limits and the account lock still apply either way.

### 13. Background jobs (`services/jobs.js`)
- **Storage.** A MongoDB queue (no Redis needed). Jobs are claimed with a lease, retried with backoff (1 min, 5 min, 30 min, 2 h, 12 h), then "dead" with an alert.
- **Encryption.** Payloads are encrypted, because emails can contain sign-in links.
- **Clean-up.** Done jobs are deleted after 7 days, dead ones after 30.
- **First user.** An email that the mail server rejects is retried in the background instead of being lost. Emails with attachments are not queued; invoices can be downloaded on the site.

### 17. Pool
- **Sizes.** `maxPoolSize` is 5 on Vercel (each function instance has its own pool; Atlas M0 allows about 500 connections) and 20 otherwise.
- **Other settings.** `minPoolSize` 0 and `maxIdleTimeMS` 60 s. `DB_POOL` overrides the size.

### 19. Cron
- **Scheduler.** `.github/workflows/scheduler.yml` calls `/internal/cron` every 15 minutes with the `CRON_SECRET` Bearer token.
- **What the cron does:**
  - sweeps expired holds;
  - sends reminders;
  - finds late refunds and handles the support SLA;
  - runs reconciliation and background jobs.
- **Overlaps.** The Vercel daily cron stays. Overlapping runs are safe because of the lease and idempotent updates.

## Transactions (item 12)
MongoDB transactions are not the fix for payment consistency here:
- Razorpay is not inside our database, so a refund or a capture can never be in the same transaction as a MongoDB write.
- What protects the money is a combination of:
  - **idempotency**: the webhook `eventId` is unique, refunds are claimed first, and a job key makes enqueue idempotent;
  - **state machines that only move forward**: conditional `findOneAndUpdate` on the current status;
  - **unique indexes**: one night per listing, one `providerPaymentId`, one open refund approval per payment;
  - **reconciliation** with the gateway.
- Inside the database, each money step changes one document atomically. Where two documents change together (payment and booking), the second step can be repeated safely, and reconciliation finishes it if the server stops between them.

A transaction would help only to make a few multi-document writes all-or-nothing, such as the booking plus its nights. That is already safe through the unique index and the hold expiry. Atlas supports transactions, but the local test database is a standalone `mongod`, so tests could not cover them. Decision: no transactions for now; revisit if a multi-document write that can't be repeated safely is ever added.

## CPU work (item 14)
Measured on this machine with `npm run bench:cpu`:

| Task | Time per task | Effect on the event loop |
|---|---|---|
| Argon2id hash | 63 ms | Runs on libuv's thread pool: p99 event-loop delay 16 ms. 8 hashes in parallel take 175 ms in total. |
| PDF e-ticket with QR | 62 ms | Blocks the event loop: p99 delay 47 ms, max 101 ms (the first call includes warm-up). |
| Tax invoice PDF | 8 ms | Negligible. |

PDFs are made only when someone downloads one. A worker thread or a cached PDF is the next step if downloads become frequent.

## Caching and search (item 18)
Already in place:
- an in-process cache (`utils/cache.js`), cleared on listing changes;
- indexed MongoDB queries with regex search on a capped result set;
- 30-second caching of announcements;
- static assets with hashed URLs, cached for a year (see "Speed" below).

Next steps, each needing paid infrastructure or a larger change:
- **Shared cache across instances:** Redis or Upstash (paid beyond the free tier).
- **Full-text and typo-tolerant search:** Atlas Search. M0 has limited index counts, so check the plan limits first.
- **CDN caching of logged-out listing pages:** needs splitting personalised parts out of the HTML.

## Speed (performance pass, branch perf-speed)
Measured first, then changed one area at a time. Booking, payment, GST, refund and double-booking code is not touched.

**What was slow (measured before the change):**
- **Cold starts on Vercel:** first request 3.9–7.2 s. Loading the app took about 2 s locally, and every cold start re-ran about 30 index commands and a few data fixes before serving.
- **Render-blocking CSS from CDNs:** Lighthouse (mobile) on `/listings` scored 75 (FCP 3.9 s, LCP 4.4 s). Bootstrap CSS from jsDelivr (927 ms) and Font Awesome from cdnjs (1043 ms) blocked the first paint; Bootstrap's JS (310 ms) was loaded but never used.
- **Static files revalidated on every visit:** `max-age=0`, and the service worker fetched CSS/JS from the network first.
- **Login and signup waited for email:** the new-device email and the verification email were sent over SMTP before the response.
- Warm server time was already small (about 0.14–0.22 s live, 13–50 ms locally), and the Vercel region (bom1) matches Atlas (Mumbai).

**What changed:**
- **Startup once per deployment** (`utils/boot.js`). On Vercel, mongoose `autoIndex` is off. The first cold start of a deployment builds the indexes, the booking ones first and awaited before any traffic, then runs the data fixes and records `boot:<deployment id>` in `joblocks`. Later cold starts only read that record. Indexes are only added, never dropped. A failed startup is not recorded, so the next cold start tries again. A normal server (`npm start`) does it on every start, as before.
- **Lazy loading:** `@simplewebauthn/server` (passkeys), `pdfkit` and `qrcode` (PDFs) and `nodemailer` load only when first used. Loading the app dropped from about 2.0 s to about 1.35 s locally.
- **Email after the response** (`utils/afterResponse.js`): the new-login email, the login-time update and the signup verification email. On Vercel this uses the platform's `waitUntil` (read from Vercel's request context, without adding `@vercel/functions`). If that is missing the work is awaited as before, so nothing is lost. A failure is only logged. The token is saved before the response, and "resend verification" stays synchronous.
- **Bootstrap and Font Awesome served from this site** (`public/vendor/`, copied from `node_modules` by `npm run vendor:sync`; files identical to the CDN ones by SHA-256). Fewer DNS/TLS handshakes, and the main icon font is preloaded. Bootstrap's JS bundle was removed because nothing uses it.
- **Caching:** versioned files (`?v=<hash>`) and `/vendor/<name>-<version>/` are cached for a year as immutable, in `vercel.json` and in Express. Unversioned files keep the old rules, and `sw.js` is `no-cache`. The service worker (`stayora-v2`) serves versioned files cache-first and removes older versions of the same file.
- **Images:** only the first listing card's photo loads eagerly, the rest lazily (the listing page's main photo was already eager with high priority). Preconnect to the image hosts. The first version loaded 4 cards eagerly. On a slow phone network those 4 photos competed with each other and made LCP worse (12-card page, same machine: LCP 5.5 s with 4 eager, 3.8 s with 1).

**Measured (Lighthouse mobile, \`/listings\` with 12 cards, old and new code on the same machine, 3 runs each):** score 74 → 85, FCP 4.2 s → 2.4 s, LCP 4.5 s → 3.8 s, TBT 0 in both.
- **Hover prefetch** (Speculation Rules, `moderate`): only the home page, the listings list and search, a listing page and the static info pages. Login, booking, payment, account and admin pages are never prefetched. Browsers without support ignore it.
- **Double-submit guard** (`public/js/site.js`): after a POST form is sent, its button is disabled and shows a spinner, so a double click can't send it twice. It is released on Back/forward navigation or after 15 s. Forms with their own handling are skipped.
- **Server-Timing header:** `app;dur` (time in the app), `cold;dur` (first request of an instance) and `wu` (waitUntil available). It contains only timings.

**Tests added:** `tests/perf.test.js` (9: afterResponse, runBoot, Server-Timing, cache headers) and `tests/e2e/perf.spec.js` (4: assets from own origin with icons rendering, cache headers, a double submit sends one request, prefetch rules match only safe URLs). The double-submit test was checked to fail when the guard is turned off.

**No new runtime dependencies.** Dev only: `@fortawesome/fontawesome-free` 6.4.2 (the source for `vendor:sync`). No new indexes, no new settings.

**Still slow, not changed:**
- **Logged-in pages:** each makes 9–20 small queries (session, login session, navbar counts).
- **The leaked-password check at signup** (HIBP, at most 2.5 s): kept for security.
- **The large Unsplash photo** on listing pages (an external image; resizing it needs an image CDN).
- **Cold starts:** still pay for loading mongoose and Express. Vercel's Fluid Compute (a project setting) keeps instances warm longer.
- **Leaflet and flatpickr:** still load from the CDN, but only on the pages that use them.

## Host payouts, support and call centre (item 20): design only
- **Payouts.** Use Razorpay Route.
  - **Onboarding.** Each host becomes a linked account, which needs KYC and a bank account.
  - **Moving money.** After check-in plus a holding period, a transfer moves the host's share; the platform keeps its fee.
- **Ledger.** An append-only ledger collection records every money movement:
  - booking captured;
  - fee;
  - host share held;
  - refund;
  - transfer created, then processed or reversed.
- **Balances** are computed from the ledger, never edited in place.
- **Reconciliation.** The same pattern as payments, using Route transfer webhooks plus a daily read-only reconciliation.
- **Safety:**
  - maker-checker on manual payouts above a threshold;
  - payouts paused for hosts under investigation;
  - never pay out before the guest can no longer get a full refund.
- **Support.** Already present: tickets, SLA escalation, a callback queue with languages, and refund tools.
- **Call centre** (needs a paid provider such as Exotel or Twilio):
  - **Inbound:** IVR language choice, then the caller's booking code, then routing to the right agent queue. The provider posts call events to a webhook that adds a ticket note.
  - **Outbound:** callbacks with a click-to-call that hides numbers.
  - **Recordings:** stored with the provider, with consent and retention set by policy.

## New settings (names only; none are required)
- **Vercel:**
  - `CSP_MODE`
  - `SENTRY_DSN`
  - `OPS_ALERT_EMAIL`
  - `REFUND_APPROVAL_THRESHOLD`, `REFUND_SURGE_COUNT`, `REFUND_SURGE_AMOUNT`
  - `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `LOGIN_SURGE_COUNT`
  - `DB_POOL`
- **GitHub secrets:** `STAYORA_URL`, `CRON_SECRET`, `MONGO_URL_BACKUP`, `BACKUP_KEY`.
- **Never in Vercel or the repository:** `BACKUP_KEY`. Keep it in a password manager.

## Files
- **New:**
  - `Models/opsEvent.js`, `Models/refundApproval.js`
  - `services/reconcile.js`, `services/settlement.js`, `services/refundGuard.js`, `services/jobs.js`, `services/botCheck.js`
  - `utils/monitor.js`, `utils/roles.js`, `utils/jobLock.js`, `utils/csp.js`
  - `routes/reports.js`
  - `views/admin/operations.ejs`, `views/admin/roles.ejs`
  - `scripts/backup.js`, `scripts/backup-verify.js`, `scripts/restore.js`, `scripts/lib/backupFormat.js`, `scripts/loadtest.js`, `scripts/bench-cpu.js`
  - `.github/workflows/scheduler.yml`, `.github/workflows/backup.yml`
  - `tsconfig.json`, `types/`
  - `tests/ops.test.js`
- **Changed:** `app.js`, the admin, support, security, extras and bookings routes, the payments, refunds and bookingService services, the mailer, guards, the payment, user and notification models, the CI workflow, `package.json` scripts, `.gitignore`, and 21 views (nonces, removed inline handlers, role-aware links, the approvals section).
- **Unchanged on purpose:** `tests/booking-race.test.js` (it has an existing uncommitted whitespace change that is not part of this work).
