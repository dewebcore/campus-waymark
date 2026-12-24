# Implementation status

This is the honest state of the product against the transformation brief. Nothing here is marked done unless code and tests exist for it. "Mocked" means an automated test that replaces the external service. Nothing has been run against live Paystack, Gemini, Remita, Cloudflare Turnstile or email delivery.

## Done and tested

| Area | What exists | Verified by |
| --- | --- | --- |
| Roles and access | platform owner, university administrator, moderator, student, enforced in the Worker; tenant isolation on accounts, communities, reports, catalog, payments, recovery | automated tests (in memory D1) |
| Owner provisioning | pinned `OWNER_EMAIL` plus one time `OWNER_BOOTSTRAP_SECRET`, server side role, replay refused, rotation based recovery, audit trail | automated tests |
| Administrators | owners create universities and assign university administrators and moderators by email of an existing verified account. **Invitations**: owners (any operator role) and university administrators (moderators in their own university) issue hashed, single use, 7 day codes bound to one email and university; the invitee redeems while signed in. **Suspend, reinstate and remove access**: owners manage all operators, university administrators only their own moderators; suspension ends sessions at once; owners cannot be managed here | automated tests |
| Account security | PBKDF2 within the Workers limit, sessions, logout, password change that revokes other sessions, offline recovery codes (hashed, single use, expiring), optional email recovery code path (relay needed) | automated tests |
| Verification | risk based sign in challenge, single widget per form, server side token, hostname, action, expiry and reuse checks, fail closed | automated tests (mocked Cloudflare), browser checks |
| Payments | Paystack initialize, server side verify, signed webhook (new timestamped scheme and legacy), idempotency, history, reconciliation, administrator review, provider registry | automated tests (mocked Paystack) |
| Entitlements | plans, subscriptions, monthly usage counters, atomic quota reservation, premium grants from verified payments, expiry, refund revocation, server enforcement | automated tests |
| AI layer | provider interface, Gemini adapter, server side key, grounding in verified catalog entries only, disclaimers, failure handling that refunds quota, token usage log | automated tests (mocked Gemini) |
| Community | communities, membership, posts, comments, reports, moderation, hidden posts closed | automated tests |
| Planner and sync | academic, finance, opportunities, announcements, action centre with revision checked sync, conflict merge, retry, status indicator | automated and browser checks (stubbed API) |
| Campus navigation | per university map configuration, searchable location records with categories, aliases and a verified flag, interactive map (OpenStreetMap tiles, configurable), search without location, location permission explained before it is requested, handled denial, timeout, unavailable and poor accuracy, manual start point, walking route with distance, time, steps and landmarks, live recalculation, labelled straight line estimate when routing fails, administrator add, edit, verify and remove. **No OAU coordinates are bundled**: the map shows an honest empty state until verified locations are entered | automated tests, browser checks (stubbed map and routing services) |
| Study Workspace | materials organised by course, topic, semester and session; paste text or upload PDF and images (type checked by file signature, 4 MB limit, text extracted by AI); view, rename, download extracted text, delete; AI summary, notes, flashcards, practice quiz (free), key concepts and revision schedule (premium, enforced on the server); questions answered only from the most relevant sections with page or part citations; saved outputs, Q and A history, flashcard and quiz progress; per plan limits and the shared monthly AI quota; owner and university isolation | automated tests (mocked Gemini), browser journey (stubbed API) |
| Notifications | persistent per student, server side read state, expiry, per type preferences, idempotent (a payment verified three times notifies once). Raised by payment results, premium activation, verification decisions and role grants. Shown in the Action centre | automated tests, browser checks (stubbed API) |
| Owner analytics | registrations, active accounts, sign ins, per university counts, payments by status and currency, verified revenue as recorded (gross), subscriptions, feature counts, AI requests and tokens, cost estimate only when the owner sets model prices | automated tests, browser checks (stubbed API) |
| Payment settings | administrator screen showing which provider settings are present or missing, approved items, webhook path. Never shows a secret value | automated tests, browser checks |
| Delivery | `worker/index.ts` and generated `worker/index.js`, kept in sync by a test; the release suite also passes against `index.js` | `npm run verify` |

## Not built yet

These were in the brief and do **not** exist. They are listed so nobody assumes otherwise.

* **Study Workspace gaps.** Word and PowerPoint files are not read (export to PDF). Original uploaded files are not kept: only extracted text is stored, because no object storage is configured. Scanned handwriting depends on how well the AI model reads it. Page level citations exist only for PDFs, where the transcription marks pages.
* **Email verification at registration.** Registration still ends in manual review, because no email provider is configured. Email verification and recovery code paths exist but are untested against a real provider.
* **Remita adapter.** The provider interface and registry are ready; no official documentation or credentials were available, so nothing is simulated.
* **Multi university configuration.** Universities can be created and are isolated. Faculties, departments, courses, sessions, branding, per university policies and onboarding workflows are not modelled.
* **Notifications** are not yet raised for announcements, study reminders, deadlines or community replies, and there is no scheduling or push delivery. **Opportunity filters, bookmarks and expiry**, **campus services directory**, **budgets, recurring expenses and forecasts**, **role adaptive dashboards**, **tutoring, sponsored listings and referrals**, **community privacy controls and resource sharing**.
* **Editing payment settings in the app.** Prices and approved items stay in `worker/wrangler.jsonc` on purpose, so they are server controlled and reviewed in source control.

## External requirements

| Needed | For |
| --- | --- |
| `OWNER_EMAIL`, `OWNER_BOOTSTRAP_SECRET` | owner provisioning |
| `PAYSTACK_SECRET_KEY`, `PAYSTACK_WEBHOOK_SECRET`, approved `PAYMENT_ITEMS`, webhook URL in the Paystack dashboard | payments and premium |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | study assistant |
| `EMAIL_RELAY_URL`, `EMAIL_RELAY_TOKEN` and a sending domain | email recovery and verification |
| Remita merchant credentials and official API document | Remita |
| Verified OAU location data | campus navigation |
| `AI_COST_INPUT_USD_PER_M`, `AI_COST_OUTPUT_USD_PER_M` (current model prices) | AI cost estimate in analytics |
| Workers paid plan if sign up hits the CPU limit | password hashing |

## Production readiness audit (December 2026)

Fixed in this audit, each with a test:

* Owner bootstrap could not succeed once an administrator had been assigned by hand, and every failure looked the same. It now adopts that account without changing it, explains configuration and input problems, and logs the real reason for the operator.
* CORS did not allow `DELETE`, so deleting study materials or campus locations from the Pages site was blocked by the browser.
* Only some routes required an `Origin` header on writes. All writes now do.
* AI cost accounting ignored the model's thinking tokens. They are now counted as output tokens. Added an optional platform wide daily request ceiling and made a failed usage log write no longer refund a delivered answer.
* The service worker could pin an old build from the HTTP cache and never removed old assets. It now revalidates, prunes, and offers a Reload button for new versions.
* A rendering error left a blank screen. An error boundary now shows a recovery message.
* Documentation named the wrong D1 database in its commands and described a long finished manual procedure.

Not resolved by this audit:

* **Medium.** No Content Security Policy header. Turnstile, map tiles and Paystack checkout make a safe policy a deliberate piece of work.
* **Medium.** Password hashing is 100,000 PBKDF2 iterations, the most Workers allow, below current OWASP guidance.
* **Low.** There is no automated accessibility audit beyond the browser checks (keyboard focus, labels and overflow).
* Everything under "Not built yet" above, and every item that needs an external service to be exercised for real.
