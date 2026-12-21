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

## Manual password recovery

The phrase check is not sufficient to reset an account. Confirm identity through the same trusted offline process. On a trusted computer, run `node scripts/create-temporary-password.mjs`. It prints a random temporary password and the Worker-compatible PBKDF2 hash. Keep the terminal output private and deliver the temporary password through the same trusted offline channel.

In D1 Console, replace the two placeholders below and apply both statements:

```sql
UPDATE users
SET password_hash = 'PASTE_PBKDF2_HASH_HERE',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE id = 'REPLACE_WITH_REVIEWED_USER_ID'
  AND verification_status = 'verified';

DELETE FROM sessions WHERE user_id = 'REPLACE_WITH_REVIEWED_USER_ID';
```

The user signs in with Turnstile and the temporary password, then changes it in **Profile & settings → Password**. Password change verifies the current password and a fresh Turnstile token, then revokes the account's other sessions. Do not send temporary passwords through public posts or ordinary email.

## Roles and administration

Community moderation checks `user_roles` for `platform_admin`, `university_admin` or `moderator` on the matching university. No administrator account is seeded automatically. After the first account is verified, bootstrap the platform owner through D1 Console by substituting the owner's account email:

```sql
INSERT INTO user_roles(user_id, university_id, role, granted_by)
SELECT id, NULL, 'platform_admin', id
FROM users
WHERE email = lower('REPLACE_WITH_VERIFIED_OWNER_EMAIL')
  AND status = 'active'
  AND verification_status = 'verified'
  AND NOT EXISTS (
    SELECT 1 FROM user_roles r
    WHERE r.user_id = users.id AND r.role = 'platform_admin' AND r.university_id IS NULL
  );
```

After that one-time bootstrap, platform admins can provision universities and grant university administrator roles in **Profile & settings → University operations**. University administrators can assign moderators only within their own university. Each target account must already be manually verified. Never grant a role to an account based only on an email claim.

University administrators can submit sourced catalog entries and publish or reject pending items in the operator console. Publishing marks the source as reviewed by that university's operator. Public API reads return published rows only.

## Provision another university

The registration and signed-out profile selectors read from `/api/universities`. A platform administrator can create a tenant in the operator console. A tenant is not ready merely because a row exists. Before inviting students, the platform administrator must prepare reviewed institution-specific catalog content and sources, assign university administrators, and record the institution's identity-check and escalation process. University administrators then assign moderators and cover the review queue. Test two separate accounts for cross-university isolation before launch. Do not bulk-copy OAU catalog content into another tenant. The deployed database currently has only the OAU tenant.

## Payments and external services

Payment tables support provider references, transaction state and idempotent provider event identifiers. No provider credentials are set, and there are no live transaction initiation or webhook verification endpoints. Do not initiate or represent payments as verified until Paystack or Remita signing and server-side verification are implemented with test credentials first.

Turnstile server-side verification is configured on the Worker; confirm the Cloudflare Turnstile widget allows both `campus-waymark.pages.dev` and `dewebcore.github.io`. Email delivery is not configured. The PWA caches app assets only, not API responses or private account data.

## Deployment verification

After deployment, verify the expected production URL, load the app shell, check `/api/status`, read the public catalog, register and sign in with a test account, sync and reload a harmless workspace record, then sign out. Test community isolation with accounts from different university tenants if more universities are enabled. Remove any test accounts and content afterward.

The reference URL `https://campus-waymark.pages.dev` is not proof of an active deployment. Confirm it directly after deployment and record the actual Worker URL and custom-domain state. Do not claim a production launch until remote migrations, deployment and smoke checks all succeed.

## Current deployment record

The production D1 already contained the schema shapes from migrations 0001–0005, but its Wrangler migration ledger was empty. After checking the live table and column inventory, the ledger was baselined with those five migration filenames without rerunning DDL. The live database had no university, account, catalog, or community rows; the intended OAU university seed was restored. There are no published D1 catalog entries or production test accounts. The OAU directory bundled in the frontend remains available. The API Worker is at `https://campus-waymark-server.dewebcore.workers.dev`; user-facing sites are `https://campus-waymark.pages.dev` and `https://dewebcore.github.io/campus-waymark`. The dashboard Worker preview shows a link to Cloudflare Pages because that preview runtime does not include static assets.

The deployed Worker retains the existing database binding and Turnstile keys. The Pages frontends use credentialed CORS to the Worker API and partitioned Secure HttpOnly cookies. The operator console handles account review, reports, catalog publication, tenant provisioning, and scoped operator assignment after platform-admin bootstrap. Email delivery and live payment integrations remain unavailable. Production role bootstrap and multi-university onboarding have not yet been completed.
