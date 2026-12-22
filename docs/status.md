# Implementation status

This is the honest state of the product against the transformation brief. Nothing here is marked done unless code and tests exist for it. "Mocked" means an automated test that replaces the external service. Nothing has been run against live Paystack, Gemini, Remita, Cloudflare Turnstile or email delivery.

## Done and tested

| Area | What exists | Verified by |
| --- | --- | --- |
| Roles and access | platform owner, university administrator, moderator, student, enforced in the Worker; tenant isolation on accounts, communities, reports, catalog, payments, recovery | automated tests (in memory D1) |
| Owner provisioning | pinned `OWNER_EMAIL` plus one time `OWNER_BOOTSTRAP_SECRET`, server side role, replay refused, rotation based recovery, audit trail | automated tests |
| Administrators | owners create universities and assign university administrators and moderators by email of an existing verified account | existing tests |
| Account security | PBKDF2 within the Workers limit, sessions, logout, password change that revokes other sessions, offline recovery codes (hashed, single use, expiring), optional email recovery code path (relay needed) | automated tests |
| Verification | risk based sign in challenge, single widget per form, server side token, hostname, action, expiry and reuse checks, fail closed | automated tests (mocked Cloudflare), browser checks |
| Payments | Paystack initialize, server side verify, signed webhook (new timestamped scheme and legacy), idempotency, history, reconciliation, administrator review, provider registry | automated tests (mocked Paystack) |
| Entitlements | plans, subscriptions, monthly usage counters, atomic quota reservation, premium grants from verified payments, expiry, refund revocation, server enforcement | automated tests |
| AI layer | provider interface, Gemini adapter, server side key, grounding in verified catalog entries only, disclaimers, failure handling that refunds quota, token usage log | automated tests (mocked Gemini) |
| Community | communities, membership, posts, comments, reports, moderation, hidden posts closed | automated tests |
| Planner and sync | academic, finance, opportunities, announcements, action centre with revision checked sync, conflict merge, retry, status indicator | automated and browser checks (stubbed API) |
| Delivery | `worker/index.ts` and generated `worker/index.js`, kept in sync by a test; the release suite also passes against `index.js` | `npm run verify` |

## Not built yet

These were in the brief and do **not** exist. They are listed so nobody assumes otherwise.

* **Interactive campus navigation.** Only a per university map centre setting and embedded map exist (OAU centre is marked unverified). There is no destination search, location permission flow, route calculation, walking time, instructions, location records, or administrator location management. This needs a verified location dataset for OAU and a decision on a routing provider.
* **Study Workspace.** No document uploads, file storage, file validation, document processing, summaries, flashcards, practice tests, revision schedules or progress tracking. The AI layer and quotas it needs are in place; storage (R2) and extraction are not. The old planner is unchanged.
* **Email verification at registration.** Registration still ends in manual review, because no email provider is configured. Email verification and recovery code paths exist but are untested against a real provider.
* **Administrator invitations, suspension and a management screen** for owners. Assignment of operators to existing verified accounts works.
* **Remita adapter.** The provider interface and registry are ready; no official documentation or credentials were available, so nothing is simulated.
* **Multi university configuration.** Universities can be created and are isolated. Faculties, departments, courses, sessions, branding, per university policies and onboarding workflows are not modelled.
* **Notifications** (persistent, read state, preferences, scheduling), **opportunity filters, bookmarks and expiry**, **campus services directory**, **budgets, recurring expenses and forecasts**, **role adaptive dashboards**, **owner analytics and revenue reporting**, **tutoring, sponsored listings and referrals**, **community privacy controls and resource sharing**.
* **Payment settings screen for administrators.** Administrators can review and verify unconfirmed payments only.

## External requirements

| Needed | For |
| --- | --- |
| `OWNER_EMAIL`, `OWNER_BOOTSTRAP_SECRET` | owner provisioning |
| `PAYSTACK_SECRET_KEY`, `PAYSTACK_WEBHOOK_SECRET`, approved `PAYMENT_ITEMS`, webhook URL in the Paystack dashboard | payments and premium |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | study assistant |
| `EMAIL_RELAY_URL`, `EMAIL_RELAY_TOKEN` and a sending domain | email recovery and verification |
| Remita merchant credentials and official API document | Remita |
| Verified OAU location data | campus navigation |
| Workers paid plan if sign up hits the CPU limit | password hashing |
