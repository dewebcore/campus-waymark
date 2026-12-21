# Campus Waymark

Campus Waymark is an independent student workspace initially focused on Obafemi Awolowo University. It does not claim university endorsement.

Live sites: [Cloudflare Pages](https://campus-waymark.pages.dev) · [GitHub Pages](https://dewebcore.github.io/campus-waymark). The Worker endpoint is an API backend and a Cloudflare dashboard preview fallback.

## Implemented

- Responsive workspace for academic plans, budgets, campus maps configured per university, fresher checklist, opportunities, notices and a unified action centre.
- Local-first planner with optional account sign-in and cross-device workspace sync.
- Worker-backed account registration, sign-in, sign-out and persistent secure sessions.
- Turnstile-protected registration, sign-in and password changes. New accounts wait for manual student review by a university operator.
- Account recovery with one-time offline administrator codes, optional verified-email links when an HTTPS relay is configured, and a one-time protected platform-owner claim.
- Paystack test/live provider integration with signed webhook verification and tenant-scoped payment items. Checkout stays disabled until configured.
- Hashed private verification phrase for manual review and an operator-run offline password recovery path when email delivery is unavailable.
- University-scoped course, faculty, department and study group communities with posts, comments, reporting and moderator-only post actions.
- Database-driven university selection for registration and workspace profiles. Only universities provisioned in the production `universities` table are available; OAU is currently the only provisioned institution.
- Tenant-scoped operator console for student review, community report moderation, catalog publishing, university provisioning, and moderator/university administrator assignment. Platform administrator bootstrap remains an explicit trusted D1 operation.
- Published catalog reads from D1, source and verification labels, and installable PWA shell with offline asset caching.
- Prepared D1 schemas for notification history, administrative roles, audit events and payment records.

## Local development

Use Node.js 24 or later and npm.

1. Run `npm install`.
2. Run `npm run dev` for the Vite frontend.
3. Run `npm test` for business logic, SQLite migrations and Worker route workflows.
4. Run `npm run typecheck` and `npm run build`.
5. Run `npm run worker:dev` for the integrated Worker and local D1.

The browser planner remains usable while signed out. Signed-in workspace records are private to their account. The API uses the same-origin app by default. Set `VITE_API_URL` at build time only when the API is deliberately hosted on a different origin. Cross-origin cookies and CORS are not configured by default.

## Database and deployment

The Worker uses the existing `campus-waymark-server` Worker and `campus-waymark` D1 database binding `DB`. Migrations 0001–0007 are additive. Before applying migrations in another environment, inspect its live schema and migration history and take a recovery point. Never reset the database. See [operations](docs/operations.md) and [architecture](docs/architecture.md).

Email delivery and payment credentials are not configured. Offline account recovery and the protected one-time owner claim are implemented; verified-email recovery and checkout require external service configuration. Remita is not implemented. Institutional map centers and catalog content must be reviewed by each university operator before being marked verified.

The code supports multi-university operation, but the production tenant directory currently contains only OAU. Additional institutions need reviewed local content, trusted student-verification processes, moderator coverage, privacy review, and a support owner before students are invited. Platform administrator access must be bootstrapped through a trusted D1 procedure. No independent security audit or regulatory compliance review is claimed. See [operations](docs/operations.md) for operator setup and rollout steps.
