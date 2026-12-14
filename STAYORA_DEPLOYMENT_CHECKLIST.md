# Stayora: deployment checklist for the security-hardening branch

Work through these in order. Each step says who does it. Do not skip the Preview step.

## 0. Before anything
- [ ] Read `STAYORA_PRODUCTION_IMPROVEMENTS.md` and `STAYORA_SECURITY_AND_RELIABILITY_REPORT.md`.
- [ ] Locally, run `npm test` and `npm run test:int` (MongoDB running). Both must show `fail 0`.
- [ ] Razorpay stays in **Test Mode**. Do not set `RAZORPAY_LIVE`.

## 1. Commit and open a pull request (needs your approval)
- [ ] Commit on `security-hardening`. Leave `tests/booking-race.test.js` out; its whitespace change is unrelated.
- [ ] Push the branch and open a PR into `main`. Do not push to `main` directly.
- [ ] Wait for the **CI** checks (test and audit) to go green on the PR.

## 2. Vercel Preview (automatic for the PR)
Settings: Vercel > Project > Settings > Environment Variables, scope **Preview**.
- [ ] Optional: `OPS_ALERT_EMAIL` = an inbox you read.
- [ ] Leave `CSP_MODE` unset, so Preview uses the strict policy.
- [ ] On the Preview URL, check in the browser:
  - [ ] Home, a listing page, search and map, login, signup, 2-step, passkey, profile.
  - [ ] Book a **demo** listing, then pay with the **test** checkout (Razorpay test card or the built-in test checkout).
  - [ ] Browser console (F12): there must be no "Refused to execute inline script" or "Content Security Policy" errors.
  - [ ] Admin > Operations opens, and "Run reconciliation now" works.
  - [ ] Admin > Admin roles shows your account as Super admin.
  - [ ] An error page shows a "Reference" code (try a URL like `/bookings/000000000000000000000000/x`; a 404 shows no code, which is expected).

## 3. Production settings (before merging)
Scope **Production**:
- [ ] `CSP_MODE` = `report-only` for the first days. The site keeps the old policy and reports what the new one would block. After a few days with no unexpected `csp` events in Admin > Operations, remove it (strict is enforced).
- [ ] `OPS_ALERT_EMAIL` = the team inbox (optional; otherwise `SUPPORT_NOTIFY_EMAIL` is used). After a redeploy, press **Send a test alert email** in Admin > Operations and check the inbox.
- [ ] Optional, `REFUND_APPROVAL_THRESHOLD` (default 10000), `REFUND_SURGE_COUNT` (10), `REFUND_SURGE_AMOUNT` (200000).
- [ ] Optional, Turnstile (bot check):
  - [ ] Create a widget at dash.cloudflare.com > Turnstile, with domain `stayora-two.vercel.app`.
  - [ ] Set `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`.
- [ ] Optional, Sentry:
  - [ ] Install `@sentry/node` in a separate reviewed change.
  - [ ] Set `SENTRY_DSN`.
- [ ] Do not change `PASSWORD_PEPPER`, `DATA_KEY` or `SESSION_SECRET`.

## 4. Merge (needs your approval)
- [ ] Merge the PR. Vercel deploys `main` to Production.
- [ ] Check (GET only): `/healthz` and `/readyz` return `{"ok":true}`.
- [ ] Log in as admin. Admin > Operations should show no `critical` events after deploy.
- [ ] Make one test-mode booking on a demo listing, end to end.

## 5. Scheduler every 15 minutes (GitHub)
GitHub > repository > Settings > Secrets and variables > Actions > New repository secret:
- [ ] `STAYORA_URL` = `https://stayora-two.vercel.app`
- [ ] `CRON_SECRET` = the same value as in Vercel. If Vercel has none, create one there first, then redeploy.
- [ ] Actions tab > "Scheduler" > Run workflow. It should end with HTTP 200.

## 6. Backups (GitHub)
- [ ] In Atlas > Database Access, add a user with the built-in role **read** only.
- [ ] Make a key with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Save it in a password manager; without it, backups can't be restored.
- [ ] Add the GitHub secrets `MONGO_URL_BACKUP` (the read-only user's connection string) and `BACKUP_KEY`.
- [ ] Actions > "Database backup" > Run workflow. It should end with "OK" from the verify step.
- [ ] Once a month, run a restore drill:
  - [ ] Download the artifact.
  - [ ] Run `node scripts/restore.js <file> --to mongodb://127.0.0.1:27017/stayora_restore_drill` locally into an empty database.
  - [ ] Start the app against it and check a few bookings.
- [ ] For more than 7 days of history, copy the artifact to storage you control.

## 7. Admin roles
- [ ] Every current admin is Super admin. Give others narrower roles in Admin > Admin roles.
- [ ] Keep at least two super admins with 2-step verification on.

## Rollback
- [ ] Vercel > Deployments > the previous Production deployment > "Promote to Production". No database migration needs undoing:
  - The new fields and collections are additive.
  - The old code ignores them.
- [ ] If only the CSP causes trouble, set `CSP_MODE=report-only` and redeploy. You don't need a full rollback.

## Never
- Never enable Razorpay Live Mode as part of this change.
- Never run a full load test against production. The only allowed run there is the capped smoke test, with the owner's permission: `node scripts/loadtest.js --url https://stayora-two.vercel.app --production-smoke`.
- Never restore into the production database.
- Never commit `.env` or backup files.
