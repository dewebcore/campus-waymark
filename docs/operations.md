# Operations

## Local checks

Run `npm test`, `npm run typecheck` and `npm run build` before deployment. The Worker route tests apply the catalog, account and community migrations to in-memory SQLite and exercise registration, sessions, workspace persistence, community creation, posting, comments, reports and authorization. They do not contact production D1 or Cloudflare.

For local integrated development, run `npm run worker:dev`. Wrangler uses the existing `worker/wrangler.jsonc` configuration and a separate local D1 state. Do not point destructive local commands at a remote database.

## Production database

The Worker configuration preserves the existing `campus-waymark-server` Worker, `campus-waymark` database ID and `DB` binding. New migrations are in `worker/migrations/0003_accounts_workspace.sql` and `0004_communities_moderation.sql`, after the existing catalog migrations.

Before remote migration:

1. Confirm the authenticated Cloudflare account and Worker/database names.
2. Read the live D1 migration history and inspect the actual schema, especially whether account/community tables already exist.
3. Take a recovery point and compare each pending migration with the live schema.
4. Apply only pending additive migrations. Do not reset, recreate or rename the database or binding.
5. Verify the schema, then deploy the Worker and assets.

Registration currently trusts the selected OAU university context and immediately creates an active account. Add the configured email delivery and verification flow before opening general registration. The account API uses PBKDF2 password hashes, hashed session tokens, seven-day secure HttpOnly SameSite=Lax cookies, input bounds, origin checks and database-backed attempt throttles. These controls have not had an independent security review.

## Roles and administration

Community moderation checks `user_roles` for `platform_admin`, `university_admin` or `moderator` on the matching university. No administrator account is seeded automatically. Establish the first trusted operator through a separately reviewed, audited operational procedure after confirming the exact account and tenant. Do not grant roles from a public route.

Catalog rows support pending/published status and source and verification metadata. Public API reads return published rows only. No full remote catalog editor or user-management dashboard is currently exposed.

## Payments and external services

Payment tables support provider references, transaction state and idempotent provider event identifiers. No provider credentials are set, and there are no live transaction initiation or webhook verification endpoints. Do not initiate or represent payments as verified until Paystack or Remita signing and server-side verification are implemented with test credentials first.

Turnstile and email delivery are not configured. The PWA caches app assets only, not API responses or private account data.

## Deployment verification

After deployment, verify the expected production URL, load the app shell, check `/api/status`, read the public catalog, register and sign in with a test account, sync and reload a harmless workspace record, then sign out. Test community isolation with accounts from different university tenants if more universities are enabled. Remove any test accounts and content afterward.

The reference URL `https://campus-waymark.pages.dev` is not proof of an active deployment. Confirm it directly after deployment and record the actual Worker URL and custom-domain state. Do not claim a production launch until remote migrations, deployment and smoke checks all succeed.

## Current deployment record

The existing D1 catalog schema matched migrations 0001 and 0002, but its Wrangler migration history was empty. Those two existing migrations were recorded in the history table without altering catalog data. Migrations 0003 and 0004 were then applied to the existing database. The Worker and frontend were deployed to `https://campus-waymark-server.dewebcore.workers.dev`. Post-deployment checks confirmed the app shell returns 200, `/api/status` reports the database ready, the catalog endpoint responds, unauthenticated account/community requests return 401, and malformed registration returns 400. No test account was created in production.

The deployed Worker retains the existing database binding and public Turnstile site key. Turnstile is not yet wired into registration or login because server-side Siteverify has not been configured. The deployment is reachable, but account email verification/recovery, full administration and live payment integrations remain release work.
