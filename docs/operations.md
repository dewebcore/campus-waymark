# Operations

## Local checks

Run `npm test`, `npm run typecheck` and `npm run build` before deployment. The Worker route tests apply the catalog, account and community migrations to in-memory SQLite and exercise registration, sessions, workspace persistence, community creation, posting, comments, reports and authorization. They do not contact production D1 or Cloudflare.

For local integrated development, run `npm run worker:dev`. Wrangler uses the existing `worker/wrangler.jsonc` configuration and a separate local D1 state. Do not point destructive local commands at a remote database.

## Production database

The Worker configuration preserves the existing `campus-waymark-server` Worker, `campus-waymark-db` database ID and `DB` binding. New migrations are in `worker/migrations/0003_accounts_workspace.sql`, `0004_communities_moderation.sql` and `0005_manual_verification.sql`, after the existing catalog migrations.

Before remote migration:

1. Confirm the authenticated Cloudflare account and Worker/database names.
2. Read the live D1 migration history and inspect the actual schema, especially whether account/community tables already exist.
3. Take a recovery point and compare each pending migration with the live schema.
4. Apply only pending additive migrations. Do not reset, recreate or rename the database or binding.
5. Verify the schema, then deploy the Worker and assets.

Registration now requires a valid Turnstile token, stores the account as pending, and creates a manual review request. Registration, recovery and the owner claim require fresh Turnstile tokens, and sign in does once the Worker has seen repeated failures (see Turnstile). Tokens are verified by the Worker using the Cloudflare `TURNSTILE_SECRET_KEY`. Verification checks bind the returned hostname to the request's allowlisted frontend origin and require the expected action. The existing secret stays in Cloudflare and must never be added to Wrangler vars or source control. The account API uses PBKDF2 password and private-phrase hashes, hashed session tokens, seven-day Secure HttpOnly SameSite=None Partitioned cookies, input bounds, origin checks and database-backed attempt throttles. These controls have not had an independent security review.

## Manual account review without email or a custom domain

Turnstile uses the existing site key and secret. The frontend runs at `campus-waymark.pages.dev` and `dewebcore.github.io`, so no custom domain is required. The Turnstile widget must allow both exact frontend hostnames. The Worker validates the returned Turnstile hostname against the allowlisted page origin. Account emails are identifiers only and are not treated as verified email addresses.

New registrations remain pending until an operator checks the student through an in-person or otherwise trusted channel. The user can submit their private verification phrase through the Turnstile-protected manual check screen. The Worker stores only a salted PBKDF2 hash and a timestamp indicating that the phrase check passed. The phrase does not activate an account or reset a password by itself.

In Cloudflare Dashboard, open **Workers & Pages → D1 → campus-waymark-db → Console**. To review pending requests:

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

1. Take a D1 recovery point: `npx wrangler d1 time-travel info campus-waymark-db --config worker/wrangler.jsonc`.
2. `npx wrangler d1 migrations apply campus-waymark-db --remote --config worker/wrangler.jsonc`. Read the list it prints. It should name only migrations you have not applied (the newest is `0008_owner_rotation_entitlements.sql`; there are two files numbered `0007`, both additive). Stop if it lists anything you did not expect.
3. `npm ci && npm run verify`, then deploy (see Worker deployment below).
4. Push `main` for the two frontend workflows.

Every migration is additive. Migrate before deploying the Worker that needs it.

## Worker deployment

The Worker exists in two forms that are always generated from each other's source:

| File | What it is | Use it for |
| --- | --- | --- |
| `worker/index.ts` | Maintained TypeScript source (imports `shared.ts`, `payments.ts` and others) | `npx wrangler deploy --config worker/wrangler.jsonc` (default, `main` is `index.ts`) and all development |
| `worker/index.js` | Generated, single self contained ES module with no imports | Dashboard upload or Quick Edit, or `npx wrangler deploy worker/index.js --config worker/wrangler.jsonc` (dry run tested) |

Deploy the TypeScript with `npm run deploy:worker`, which also stamps the build ID shown by `/api/status`. Regenerate the JavaScript with `npm run build:worker`. `npm run check:worker` and the test suite fail if `index.js` is out of date, and `npm run test:js` runs the release tests against `index.js` itself. Do not edit `index.js` by hand.

The Worker also needs the D1 binding `DB`, the assets binding `ASSETS` (the `dist` folder, built by `npm run build`) and the vars and secrets listed in this document. Pasting `index.js` into the dashboard alone does not create bindings or serve the web app: set the bindings in the Worker's settings, and deploy `dist` through Pages or `wrangler deploy`. `run_worker_first` for `/api/*` is part of the assets configuration in `wrangler.jsonc`.

## Account recovery

Offline route (always available, no email needed):

1. A university or platform administrator confirms the person through the university's trusted offline process.
2. **Profile & settings → University operations → Account recovery**: enter the email and a note, tick the confirmation and create the code.
3. The code is shown once. Hand it over through the same trusted channel. Only its hash is stored.
4. The person opens **Profile & settings** while signed out and enters the code and a new password. It expires after 30 minutes, works once, signs out every session and does not sign them in.

University administrators are limited to their own university and cannot recover another university or platform administrator. A new code replaces the previous one. The security phrase plays no part in recovery.

Optional email route: set `EMAIL_RELAY_URL` (HTTPS) and `EMAIL_RELAY_TOKEN` as Worker secrets. The relay receives `POST` JSON `{to,subject,text}` with `Authorization: Bearer <token>`. A signed in student must first verify their address from Profile & settings. Recovery links go only to verified addresses. No relay or provider has been tested.

Break glass (the only platform administrator is locked out): run `node scripts/create-temporary-password.mjs` on a trusted computer, then in the D1 Console set `users.password_hash` to the printed hash for that exact user ID, delete that user's rows from `sessions` and `recovery_tokens`, and record why.

## Platform owner provisioning

There is no way to become owner through registration. The server grants the role itself, only when all of these hold:

* `OWNER_EMAIL` (Cloudflare secret) names the one authorised address, and the request uses that address.
* `OWNER_BOOTSTRAP_SECRET` (Cloudflare secret, at least 32 characters) is presented and matches.
* That exact secret has never been used before. Only its hash is remembered, so it cannot be replayed.
* Either no platform administrator exists yet, or the only one is that same account (see "Owner assigned by hand" below).

**First setup**

1. Choose the address you can read, then run:
   `npx wrangler secret put OWNER_EMAIL --config worker/wrangler.jsonc`
2. Generate a secret with `openssl rand -base64 32`, then run:
   `npx wrangler secret put OWNER_BOOTSTRAP_SECRET --config worker/wrangler.jsonc`
   (or Dashboard → the Worker → Settings → Variables and Secrets → add both as Secrets). Do not save the value in a file or chat.
3. Open `https://campus-waymark.pages.dev/#owner-claim`, enter the owner email, choose an owner password (12 or more characters) and paste the secret.
4. Sign in with that email and password. Then delete `OWNER_BOOTSTRAP_SECRET` (`npx wrangler secret delete OWNER_BOOTSTRAP_SECRET --config worker/wrangler.jsonc`).

The claim creates the account if it does not exist, or takes over a pre registered one (the holder of the secret outranks whoever registered the address), marks it verified and sets the password you chose. It is recorded in the audit log as `owner_bootstrapped`.

**Later owner sign in** is ordinary sign in with that email and password. Owners can create universities, assign university administrators and moderators, and issue recovery codes.

**Recovering ownership (password lost, or access suspected stolen)**

1. Create a new secret and set it as `OWNER_BOOTSTRAP_SECRET` (same commands as above).
2. Repeat step 3 with the owner email and a new password. A new secret is accepted once, only for the recorded owner; it replaces the password, signs out every session, revokes recovery codes and writes `owner_recovered` to the audit log.
3. Delete the secret again.

**Owner assigned by hand (adoption).** If the platform administrator role was granted directly in the database before any claim existed, the claim endpoint is not locked out. With the correct secret, `OWNER_EMAIL` and that account's *current* password, it records the account as owner of record and consumes the secret. It changes nothing else: the password, sessions and roles stay as they were, and `owner_adopted` is written to the audit log. After that, rotation based recovery works as described above. Adoption is refused when more than one administrator exists or when the administrator is a different account.

**Reading the response.** The endpoint says plainly when owner setup is switched off (`503`: `OWNER_EMAIL` or a 32 character `OWNER_BOOTSTRAP_SECRET` is missing), when a field is missing or the password length is wrong (`400`), and when the security check failed (`403`). It deliberately gives one generic refusal for a wrong email, wrong or already used secret, wrong password or an existing administrator, so an attacker learns nothing. To see the real reason as the operator, run `npx wrangler tail campus-waymark-server` and repeat the attempt: each refusal logs an `owner_claim_refused` line with a reason code, never a secret or a password. Attempts are limited to 5 per 15 minutes per address.

Every other refusal returns the same message, so the endpoint reveals nothing about which condition failed. Attempts are rate limited and need a Turnstile token. Because this is not a verified email loop (no mail provider is configured), the Cloudflare secrets are what proves ownership: keep access to the Cloudflare account protected with two factor authentication.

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

Where a challenge is asked for:

| Journey | Challenge |
| --- | --- |
| Browsing, navigation, all signed in features | Never |
| Sign in | Only after 3 failed attempts for that account, or 10 from one address, within 15 minutes. The server answers 428 and the form then shows one widget |
| Registration, manual verification check | Always, one widget |
| Account recovery (code or email link), owner claim | Always, one widget at a time |
| Password change | None: it needs the current password and a session, and is rate limited |

The Worker verifies each token with Cloudflare, requires the matching action (`login`, `register`, `manual-check`, `recover`, `owner-claim`), and accepts only the hostnames `campus-waymark.pages.dev` and `dewebcore.github.io` (plus the Worker host). Expired, reused or wrong action tokens get 403. If Cloudflare cannot be reached or `TURNSTILE_SECRET_KEY` is missing the Worker answers 503 and never lets the request through. The widget resets after every submission, refreshes itself when a token expires and offers a retry if its script fails to load. In the widget settings keep exactly those hostnames allowed.

## Study assistant (Gemini) and plans

The assistant is server side only. The browser never sees the key and never calls Google.

Set these in Cloudflare (Settings → Variables and Secrets):

| Name | Type | Notes |
| --- | --- | --- |
| `GEMINI_API_KEY` | Secret | Create it in Google AI Studio. Restrict it and set a spending cap in Google Cloud |
| `AI_DAILY_REQUEST_CAP` | Plain variable (optional) | A whole number. Platform wide ceiling on successful AI requests per UTC day, across all students, to bound spend whatever the per student quotas add up to. Unset means no ceiling. Reached ceiling answers 503 "at capacity" and does not use up anyone's monthly allowance |
| `GEMINI_MODEL` | Plain variable or secret | A model name that your key can use. There is deliberately no default, because Google retires names over time. Until both are set the assistant answers 503 and the app says it is not switched on |

Behaviour: `POST /api/ai/ask` needs a session, is rate limited, reserves one request from the student's monthly allowance before calling Google, and gives it back if Google fails. Answers are grounded only in published and verified catalog entries for the student's own university; the system instruction forbids stating venues, deadlines, fees or policies that are not in those entries, and every answer is returned with a notice that it is AI guidance and not official information. Token counts per call go to `ai_usage_log` (no prompts or answers are stored). Check cost with:
`npx wrangler d1 execute campus-waymark-db --remote --config worker/wrangler.jsonc --command "SELECT substr(created_at,1,7) month,model,COUNT(*) calls,SUM(input_tokens) input_tokens,SUM(output_tokens) output_tokens FROM ai_usage_log GROUP BY 1,2"`
and multiply by Google's current price for your model. The app does not guess prices.

Plans: `plans` holds limits only (free 20 requests a month, premium 300, editable in D1). A student is premium only while a verified payment's subscription is unexpired. To sell it, add to `PAYMENT_ITEMS` an item with a grant, for example `{"id":"premium-month","universityId":"oau","label":"Premium, 30 days","amountMinor":AMOUNT,"currency":"NGN","grant":{"plan":"premium","days":30}}` and decide the amount yourself. Renewal extends from the current expiry. A refunded or reversed payment cancels its subscription. Expiry is evaluated on every request, so no scheduled job is needed.

## Browser checks

`scripts/ui-check.py` (needs `pip install playwright`) drives the built app at phone and desktop widths and covers signed in sync, communities and payment screens against stubbed API responses. Start the app with `npx wrangler dev --config worker/wrangler.jsonc --port 8787` first.

## Password hashing limit

Cloudflare's production runtime rejects PBKDF2 above 100,000 iterations, so that is what the app uses. This is below current OWASP guidance. Hashes made at 210,000 cannot be verified on Workers. If sign up fails with a CPU limit error (1102), the Worker needs a paid plan.

## Deployment verification

After deployment, verify the expected production URL, load the app shell, check `/api/status`, read the public catalog, register and sign in with a test account, sync and reload a harmless workspace record, then sign out. Test community isolation with accounts from different university tenants if more universities are enabled. Remove any test accounts and content afterward.

The reference URL `https://campus-waymark.pages.dev` is not proof of an active deployment. Confirm it directly after deployment and record the actual Worker URL and custom-domain state. Do not claim a production launch until remote migrations, deployment and smoke checks all succeed.

## Current deployment record

Read only inspection of the live D1 database on 24 December 2026: migrations 0001 to 0011 are recorded as applied, including both files numbered `0007`. It held one university, one account (the platform administrator, assigned by hand), no owner claim row and no campus locations. Email delivery, Paystack and Gemini results against real services are not recorded here because they have not been exercised. The Worker version actually running is shown by `build` in `/api/status` and the frontend version by the footer.

## Study Workspace

Needs `GEMINI_API_KEY` and `GEMINI_MODEL` for anything AI based. Without them students can still store, organise, view, download and delete text materials.

* Limits: free plan 10 materials, 10 flashcards and 5 quiz questions per generation; premium 100 materials, 20 flashcards and 15 questions, plus key concepts and revision schedules. Limits live in `limitsFor` in `worker/study.ts` and plan quotas in the `plans` table. Every AI action (reading a PDF or image, generating, asking) uses one request from the shared monthly quota, and a failed call is refunded.
* Uploads: PDF, PNG, JPEG or WebP up to 4 MB, checked by file signature. The file is sent to Gemini once to extract text, then discarded. Only text (up to 200,000 characters) is stored in D1. Adding object storage (R2) would be needed to keep originals.
* Material is treated as data. Questions send only the best matching sections to the model, and only labels that were actually sent are accepted as citations.
* Apply migration `0010_study_workspace.sql` before deploying.

## Campus navigation

No coordinates are bundled. Campus locations are created by administrators in **Profile & settings → University operations → Campus map**, each with a source and a verified flag. Unverified places are labelled as such on the map. Enter OAU data only from a survey, official map or your own on site GPS readings, and set the campus centre the same way.

Providers are configured with plain variables in `worker/wrangler.jsonc` (none are secrets):

| Variable | Meaning | Default |
| --- | --- | --- |
| `MAP_TILE_URL` | tile template with `{z}/{x}/{y}` | `https://tile.openstreetmap.org/{z}/{x}/{y}.png` |
| `MAP_TILE_ATTRIBUTION` | credit shown on the map | OpenStreetMap contributors |
| `MAP_ROUTING_URL` | OSRM compatible walking profile base URL | `https://routing.openstreetmap.de/routed-foot` |
| `MAP_ROUTING_PROVIDER` | `osrm`, or `none` to switch routing off | `osrm` |

Cost and quota: both defaults are free community services with usage policies and no guarantees. OpenStreetMap's tile servers are not meant for heavy production traffic, and the public routing server is shared infrastructure. Before real launch, point `MAP_TILE_URL` at a paid or self hosted tile provider (any XYZ tile service, using its own key in the URL if it needs one) and `MAP_ROUTING_URL` at a hosted or self run OSRM. Keys placed in a tile URL are visible to browsers, so use a provider's domain restricted public key, never a secret key. If routing fails or is off, students get a clearly labelled straight line estimate instead of a fake route. Student coordinates are sent only to the Worker to calculate a route and are not stored.

Google Maps is not used.


## Operators, invitations, notifications and analytics

Applies after migration `0011_invitations_notification_prefs.sql`.

* **Invite an operator.** Profile & settings, Administrators and moderators, Invite. The person needs a verified account with that email in the same university. The code is shown once and expires in 7 days. Send it through a trusted channel. They enter it under Accept an invitation. Creating a new invitation for the same person and role cancels the previous one.
* **Suspend or remove.** The same screen. Suspending ends the person's sessions immediately and blocks sign in until reinstated. Removing deletes their operator roles but keeps the account. Owners are never listed or changeable here, and nobody can change their own access.
* **Notifications.** Students see them in the Action centre and can mute types. Muted types are never created.
* **Analytics (owner only).** Aggregates of stored data. To get an AI cost estimate set `AI_COST_INPUT_USD_PER_M` and `AI_COST_OUTPUT_USD_PER_M` as plain vars in `worker/wrangler.jsonc`, using the current prices for your Gemini model. Without them the screen says so rather than guessing. Revenue shown is the gross amount of verified payments as recorded, before provider fees and refunds not yet reconciled.
* **Payment settings.** Shows whether each setting is present. Change them with `wrangler secret put` or in `wrangler.jsonc`, never in the app.

## Migration numbering

There are two files numbered `0007` (`0007_university_maps.sql` and `0007_workspace_revision.sql`). Wrangler records migrations by file name, so both apply, in name order. Do not rename either: on a database that already applied one, a rename would run its `ALTER TABLE` again and fail. Run `npx wrangler d1 migrations list campus-waymark-db --remote --config worker/wrangler.jsonc` first and apply only what is listed.

## Service worker and updates

`public/sw.js` caches only the public app shell, the icon, the manifest and hashed build assets. It never handles requests to `/api/`, and cross origin API calls never reach it, so no signed in response is ever stored. Page loads go to the network first. On install it re-fetches the shell with `cache: 'reload'` so an old copy in the browser's HTTP cache cannot pin an old build, and it deletes assets from earlier builds. When a new version is installed the app shows "A new version is ready" with a Reload button; nothing reloads until the student chooses. `public/_headers` keeps `/sw.js` uncached and `/assets/*` immutable.

## Request rules enforced by the Worker

* Every request that changes data (anything but GET, HEAD and OPTIONS) must carry an `Origin` header from this app's own origin or one of the two frontends. Anything else is refused with 403 before authentication. The Paystack webhook is the one exception, because it is authenticated by its signature instead.
* CORS allows credentials only for those origins, with methods GET, POST, PUT, PATCH, DELETE and OPTIONS.
* Unexpected errors return a generic message and a request id. The details (error name, never the message body or any secret) go to the Worker log.
