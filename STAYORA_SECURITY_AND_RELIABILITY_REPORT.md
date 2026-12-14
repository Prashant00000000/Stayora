# Stayora: security and reliability report

Scope: the changes on the `security-hardening` branch (uncommitted). Date: 2026-12-12. This report says what was tested and what wasn't. No system is 100% secure, and this report does not claim otherwise.

## How it was tested
- `npm test`: 72 pass, 0 fail (unit tests).
- `npm run test:int`: 197 pass, 0 fail. This is the real Express app against a local MongoDB, with test databases that are dropped afterwards. 23 tests are new, in `tests/ops.test.js`.
- `npm run typecheck`: passes (TypeScript 5, all server code, with Node's types).
- `npm run test:e2e`: 11 pass. Chromium drives the real pages against a throwaway database: sign up, calendar, reserve, test checkout, a declined card, a double booking, search, login, private pages, phone layout. CDN files come from `node_modules`, so no network calls.
- `npm audit --omit=dev --audit-level=high`: 0 vulnerabilities.
- Backup drill on temporary local databases:
  - 1,534 documents were backed up, verified and restored, identical to the source.
  - A changed file, a wrong key and a non-empty target were all refused.
  - The temporary databases were deleted afterwards.
- Load test against a local server on a temporary database: 2,607 GET requests, 0 errors, p95 230 ms.
- Production smoke load test (capped at 5 users for 60 s, GET only, with permission): 717 requests, 0 errors, p95 188 ms.
- The tests made no network calls:
  - Razorpay and Cloudflare were replaced by fakes.
  - Emails went to the console outbox.
  - No real payment, refund or payout was made.

## Not tested (needs a deployment or outside access)
- **Razorpay test-mode API:** the real responses to the new read-only calls (`/orders/:id/payments`, `/payments/:id/refunds`). The parsing reuses the existing `describePayment` and `describeRefund`.
- **Razorpay Checkout under the strict CSP in a real browser.** Do this on a Vercel Preview with `CSP_MODE=report-only` first, then with enforce.
- **On GitHub:** the CI, scheduler and backup workflows (not pushed).
- **Pool behaviour on Vercel and Atlas**, Sentry delivery, Turnstile with real keys, and alert emails through the real SMTP.

## Payment integrity
| Risk | Control | Tested |
|---|---|---|
| A captured payment never reaches us (browser closed, webhook lost) | Reconciliation asks Razorpay and confirms through the same `settleRazorpay` checks | Yes (fake gateway) |
| A wrong amount, currency or order confirms a booking | `isCapturedFor` checks order, captured status, exact paise and INR. A mismatch becomes a discrepancy for an admin | Yes |
| An authorized payment is treated as paid | Only `captured` confirms. Authorized payments are retried with backoff | Yes |
| A gateway outage corrupts state | Errors change nothing except the retry time | Yes |
| Two runs confirm twice | A lease (`JobLock`), a per-payment `recon.lockedUntil`, and conditional status updates | Yes |
| Uncertain payments are marked paid | Never: uncertain payments stay "checking" and then become "discrepancy" | Yes |

## Refund integrity
| Risk | Control | Tested |
|---|---|---|
| A second refund after a timeout (Razorpay accepted it, we saw an error) | A retry asks Razorpay for a refund with our receipt first and records it if found. If Razorpay can't be asked, nothing is sent | Yes |
| A refund stuck in "requested" | Reconciliation records the refund if Razorpay has it. Otherwise it marks it failed for an admin and never resends automatically | Yes |
| One admin (or a stolen admin login) sends large refunds | Maker-checker above a threshold, a different approver, login in the last 30 minutes, an audit log | Yes |
| A loop or abuse sends many refunds | A surge alert by count and amount in 10 minutes | Yes |
| "Refund initiated" shown without the gateway saying so | Unchanged: the status moves only on gateway answers | Existing tests |

## Access control
- **Roles.** Least-privilege roles are checked on the server for every `/admin` route. An unknown permission is denied, and denied attempts are logged.
- **No lockout.** Existing admins are treated as super admins. Nobody can change their own role, and the last super admin can't be demoted.
- **Unchanged:** the admin MFA requirement, recent login for money actions, the CSRF origin checks and the rate limits.

## Browser security
- **Script policy.** Strict nonce-based CSP: no `'unsafe-inline'` scripts, and inline event handlers are blocked.
- **Inline code.** All inline scripts carry the nonce, and the inline handlers were replaced. A test checks every inline script tag on a real page.
- **Reports.** CSP violation reports are stored, with query strings removed.
- **Remaining:** `style-src` still allows `'unsafe-inline'`, because templates use `style=""`. Styles can't run scripts; nonce-based styles would need template changes.

## Abuse
- **Bot check.** A risk-based CAPTCHA that fails closed, plus a site-wide failed-login wave alert. It is off until Turnstile keys are set.
- **Unchanged:** the existing rate limits and account lockout.

## Privacy in monitoring
- **Scrubbing.** Logs, alerts and Sentry events are scrubbed of secrets, card numbers, emails, phone numbers, tokens and `rzp_` keys.
- **Sentry** runs with `sendDefaultPii: false`, and cookies, authorization and signature headers are removed.
- **Encryption.** Job payloads and backups are encrypted (AES-256-GCM).

## Reliability
- **Background work.** Email retries go through a queue with backoff and an alert when a job gives up.
- **Scheduled work.** It runs every 15 minutes with a lease, and is idempotent.
- **Database.** The connection pool is sized for serverless, and DB disconnects are logged as critical events.
- **Failures are visible.** Every server error has a reference ID that users can quote.

## Known limits and residual risks
1. **Reconciliation depends on the scheduler.** With only the Vercel daily cron, a missed payment can take up to 24 hours to settle. Set up `scheduler.yml` (secrets) to bring that down to 15 minutes.
2. **Backup timing.** Backups are daily (RPO 24 hours), and artifacts are kept 7 days. Copy them to long-term storage for longer retention.
3. **The duplicate-payment refund** is reconciled by amount, not by receipt. The receipt `-D` is now used for retry lookups.
4. **The maker-checker threshold** applies to admin refunds only; policy refunds from guests and hosts are not held.
5. **The bot check counts by masked IP.** A large botnet spread over many networks is caught only by the site-wide wave rule.

## Rules kept
- No Live Mode enabled.
- No real payments, refunds or payouts.
- No production data changed; production was not load-tested.
- No credentials read or shown. Only `.env` key names were looked at.
- `PASSWORD_PEPPER` was not touched.
- No security control was weakened: the report-only CSP mode still enforces the previous policy.
- Sessions are not bound to IP.
- Nothing was committed, pushed or deployed.
