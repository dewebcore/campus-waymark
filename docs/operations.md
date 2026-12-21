# Operations

## Local checks

Run `npm test`, `npm run typecheck` and `npm run build` before deployment. The Worker route tests apply the catalog, account and community migrations to in-memory SQLite and exercise registration, sessions, workspace persistence, community creation, posting, comments, reports and authorization. They do not contact production D1 or Cloudflare.

For local integrated development, run `npm run worker:dev`. Wrangler uses the existing `worker/wrangler.jsonc` configuration and a separate local D1 state. Do not point destructive local commands at a remote database.

## Production database

The Worker configuration preserves the existing `campus-waymark-server` Worker, `campus-waymark` database ID and `DB` binding. New migrations are in `worker/migrations/0003_accounts_workspace.sql`, `0004_communities_moderation.sql` and `0005_manual_verification.sql`, after the existing catalog migrations.

Before remote migration:

1. Confirm the authenticated Cloudflare account and Worker/database names.
2. Read the live D1 migration history and inspect the actual schema, especially whether account/community tables already exist.
3. Take a recovery point and compare each pending migration with the live schema.
4. Apply only pending additive migrations. Do not reset, recreate or rename the database or binding.
5. Verify the schema, then deploy the Worker and assets.

Registration now requires a valid Turnstile token, stores the account as pending, and creates a manual review request. Login and password changes require fresh Turnstile tokens verified by the Worker using the Cloudflare `TURNSTILE_SECRET_KEY`. Verification checks bind the returned hostname to the request's allowlisted frontend origin and require the expected action. The existing secret stays in Cloudflare and must never be added to Wrangler vars or source control. The account API uses PBKDF2 password and private-phrase hashes, hashed session tokens, seven-day Secure HttpOnly SameSite=None Partitioned cookies, input bounds, origin checks and database-backed attempt throttles. These controls have not had an independent security review.

## Manual account review without email or a custom domain

Turnstile uses the existing site key and secret. The frontend runs at `campus-waymark.pages.dev` and `dewebcore.github.io`, so no custom domain is required. The Turnstile widget must allow both exact frontend hostnames. The Worker validates the returned Turnstile hostname against the allowlisted page origin. Account emails are identifiers only and are not treated as verified email addresses.

New registrations remain pending until an operator checks the student through an in-person or otherwise trusted channel. The user can submit their private verification phrase through the Turnstile-protected manual check screen. The Worker stores only a salted PBKDF2 hash and a timestamp indicating that the phrase check passed. The phrase does not activate an account or reset a password by itself.

In Cloudflare Dashboard, open **Workers & Pages → D1 → campus-waymark → Console**. To review pending requests:

```sql
SELECT r.id AS request_id, u.id AS user_id, u.email, u.name,
       u.faculty, u.department, u.level, u.security_question,
       u.security_question_passed_at, r.submitted_at
FROM manual_verification_requests r
JOIN users u ON u.id = r.user_id
WHERE r.status = 'pending' AND u.verification_status = 'pending'
ORDER BY r.submitted_at;
```

Confirm identity outside the application using an in-person or pre-established trusted channel. Approve only the exact user ID after that check and after the private phrase check passed:

```sql
UPDATE users
SET verification_status = 'verified',
    verified_by = 'manual-cloudflare-review',
    verified_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    verification_note = 'Identity checked through trusted offline channel',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE id = 'REPLACE_WITH_REVIEWED_USER_ID'
  AND verification_status = 'pending'
  AND security_question_passed_at <> '';

UPDATE manual_verification_requests
SET status = 'approved',
    reviewed_by = 'manual-cloudflare-review',
    reviewed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    review_note = 'Identity checked through trusted offline channel'
WHERE user_id = 'REPLACE_WITH_REVIEWED_USER_ID'
  AND status = 'pending'
  AND user_id IN (SELECT id FROM users WHERE id = 'REPLACE_WITH_REVIEWED_USER_ID' AND verification_status = 'verified');
```

To reject a request, set `users.verification_status` to `rejected` and the request status to `rejected`, with a short non-sensitive reason. Never put identity document numbers or the phrase answer in `verification_note`.

## Release order

1. Take a D1 recovery point (note the current Time Travel bookmark: `npx wrangler d1 time-travel info campus-waymark --config worker/wrangler.jsonc`).
2. `npx wrangler d1 migrations apply campus-waymark --remote --config worker/wrangler.jsonc`. With the baselined ledger only `0006_recovery_payments_bootstrap.sql` and `0007_workspace_revision.sql` should be listed. Stop if anything else is.
3. `npm ci && npm test && npm run build && npx wrangler deploy --config worker/wrangler.jsonc`.
4. Push `main` for the two frontend workflows.

The migration is additive. Migrate before deploying: password change and recovery need the new table.

## Account recovery

Offline route (always available, no email needed):

1. A university or platform administrator confirms the person through the university's trusted offline process.
2. **Profile & settings → University operations → Account recovery**: enter the email and a note, tick the confirmation and create the code.
3. The code is shown once. Hand it over through the same trusted channel. Only its hash is stored.
4. The person opens **Profile & settings** while signed out and enters the code and a new password. It expires after 30 minutes, works once, signs out every session and does not sign them in.

University administrators are limited to their own university and cannot recover another university or platform administrator. A new code replaces the previous one. The security phrase plays no part in recovery.

Optional email route: set `EMAIL_RELAY_URL` (HTTPS) and `EMAIL_RELAY_TOKEN` as Worker secrets. The relay receives `POST` JSON `{to,subject,text}` with `Authorization: Bearer <token>`. A signed in student must first verify their address from Profile & settings. Recovery links go only to verified addresses. No relay or provider has been tested.

Break glass (the only platform administrator is locked out): run `node scripts/create-temporary-password.mjs` on a trusted computer, then in the D1 Console set `users.password_hash` to the printed hash for that exact user ID, delete that user's rows from `sessions` and `recovery_tokens`, and record why.

## First platform owner (one time)

No account becomes an administrator because of its email address, and holding the secret is not enough on its own: the account must already be verified.

1. Register your account in the app. It stays pending.
2. Verify yourself once as the Cloudflare account holder. This is the trusted step, because no administrator exists yet to approve you:
   `npx wrangler d1 execute campus-waymark --remote --config worker/wrangler.jsonc --command "UPDATE users SET verification_status='verified',verified_by='operator',verified_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE email='YOUR_EMAIL' AND status='active'"`
3. Create a random value of at least 32 characters (`openssl rand -base64 32`), then `npx wrangler secret put OWNER_BOOTSTRAP_SECRET --config worker/wrangler.jsonc` and paste it at the prompt. Do not save it anywhere else.
4. Open `https://campus-waymark.pages.dev/#owner-claim` and enter your email, password and the secret.
5. Sign in, then `npx wrangler secret delete OWNER_BOOTSTRAP_SECRET --config worker/wrangler.jsonc`.

The claim is one row in `owner_claim`, and is refused once any platform administrator exists. Every refusal returns the same message. Pending accounts are always refused. The old `OWNER_BOOTSTRAP_ALLOW_PENDING` setting no longer exists.

## Payments (Paystack)

Payments stay off until all of these exist:

| Setting | Where | Notes |
| --- | --- | --- |
| `PAYSTACK_SECRET_KEY` | Worker secret | `sk_test_…` in test mode. A key that does not match the mode is ignored |
| `PAYSTACK_WEBHOOK_SECRET` | Worker secret | `whsec_…` from Paystack Dashboard → Developers → API configuration |
| `PAYSTACK_MODE` | `wrangler.jsonc` var | `test` by default. `live` only after test sign off |
| `PAYMENT_ITEMS` | `wrangler.jsonc` var | JSON string of approved items. Empty by default |
| Webhook URL | Paystack Dashboard | `https://campus-waymark-server.dewebcore.workers.dev/api/payments/webhook/paystack` |

Item format (values here are placeholders, not fees): `[{"id":"ITEM_ID","universityId":"oau","label":"APPROVED PURPOSE","amountMinor":0,"currency":"NGN"}]`. `amountMinor` is in kobo and must be above zero. Items are only offered to students of that university. Vars are replaced on each deploy, so edit them in `wrangler.jsonc`, not only in the dashboard.

Turn off any option that passes Paystack charges to the customer: the verified amount must equal the item amount exactly.

Behaviour: the Worker creates the reference and a pending record, then marks it successful only after calling Paystack's verify endpoint and matching reference, amount, currency, test or live domain, user, email and university. With a signing secret set, only the timestamped `Paystack-Signature` header is accepted (300 second window). Without one, the deprecated `X-Paystack-Signature` is checked. Provider failures answer 503 so Paystack retries.

Delayed or missing webhooks: the student uses **Check status**; an administrator uses **University operations → Unconfirmed payments → Verify with Paystack**. A mismatch is never marked paid and is logged as `payment_mismatch` in `audit_logs`. Refunds are made in the Paystack Dashboard; review partial refunds there, as the app has no partial refund state. Verified payments are not polled for later reversals.

Test before live: success, failed card, cancel, resent webhook, and a webhook with the endpoint temporarily unavailable.

## Remita

Not implemented and not offered. Payment items may name `"provider":"paystack"` (default) or `"remita"`; an item whose provider is not configured is never shown or started, and existing records for it cannot be verified. No current official protocol or merchant credentials were available. To add it, supply: the current official Remita API document for your product, sandbox and live base URLs, merchant ID, service type ID, API key, the request and status hash formulas, and how notifications are authenticated. It plugs into `PaymentProvider` in `worker/payments.ts`.

## Cloudflare Pages

`.github/workflows/deploy-cloudflare-pages.yml` builds `dist` with base `/`. Add GitHub repository secrets `CLOUDFLARE_API_TOKEN` (custom token, only Account → Cloudflare Pages → Edit, on the one account) and `CLOUDFLARE_ACCOUNT_ID`. Without them the deploy step is skipped with a warning. If the Pages project is connected to Git in the dashboard, either set its build command to `npm run build` and output directory to `dist`, or turn off its automatic deployments so only one path publishes.

Turnstile verification needs the widget to allow `campus-waymark.pages.dev` and `dewebcore.github.io`.

## Workspace sync

Planner data is saved on the device first, then sent to the account with a revision number. If another device saved first, the server answers 409 with its copy and the app merges both (keeping anything deleted on this device deleted), then saves again. Failures are retried with growing delays and are shown in the sidebar as "Not synced yet". The tab also refreshes from the account when it regains focus and nothing is waiting to upload. An entry deleted on one device can reappear if the other device edited it before syncing.

## Turnstile

Every public or sensitive form needs a fresh token. The Worker verifies it with Cloudflare each time, requires the matching action (`login`, `register`, `manual-check`, `password-change`, `recover`, `owner-claim`), and accepts only the hostnames `campus-waymark.pages.dev` and `dewebcore.github.io` (plus the Worker host). Expired, reused or wrong action tokens are refused with 403. If Cloudflare cannot be reached or the secret is missing, the Worker answers 503 and never lets the request through. In the widget settings, keep exactly those hostnames allowed.

## Browser checks

`scripts/ui-check.py` (needs `pip install playwright`) drives the built app at phone and desktop widths and covers signed in sync, communities and payment screens against stubbed API responses. Start the app with `npx wrangler dev --config worker/wrangler.jsonc --port 8787` first.

## Password hashing limit

Cloudflare's production runtime rejects PBKDF2 above 100,000 iterations, so that is what the app uses. This is below current OWASP guidance. Hashes made at 210,000 cannot be verified on Workers. If sign up fails with a CPU limit error (1102), the Worker needs a paid plan.

## Deployment verification

After deployment, verify the expected production URL, load the app shell, check `/api/status`, read the public catalog, register and sign in with a test account, sync and reload a harmless workspace record, then sign out. Test community isolation with accounts from different university tenants if more universities are enabled. Remove any test accounts and content afterward.

The reference URL `https://campus-waymark.pages.dev` is not proof of an active deployment. Confirm it directly after deployment and record the actual Worker URL and custom-domain state. Do not claim a production launch until remote migrations, deployment and smoke checks all succeed.

## Current deployment record

Last recorded production state (before this release): migrations 0001–0005 baselined, OAU the only tenant, no accounts or published catalog. This release (migrations 0006 and 0007, recovery, Paystack, owner claim, sync) has been tested locally only and has not been applied or deployed to production. Email delivery and live payments are not configured or tested.
