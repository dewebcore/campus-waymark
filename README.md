# Campus Waymark

Campus Waymark is an independent student workspace initially focused on Obafemi Awolowo University. It does not claim university endorsement.

## Implemented

- Responsive workspace for academic plans, budgets, campus directory, fresher checklist, opportunities, notices and a unified action centre.
- Local-first planner with optional account sign-in and cross-device workspace sync.
- Worker-backed account registration, sign-in, sign-out and persistent secure sessions.
- University-scoped course, faculty, department and study group communities with posts, comments, reporting and moderator-only post actions.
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

The Worker uses the existing `campus-waymark-server` Worker and `campus-waymark` D1 database binding `DB`. Migrations 0001–0004 are additive. Before applying them in production, inspect the live schema and migration history and take a recovery point. Never reset the database. See [operations](docs/operations.md) and [architecture](docs/architecture.md).

The application still needs an email delivery provider for account verification and password recovery. Administrative role grants need a trusted operator bootstrap. Paystack and Remita credentials are not configured, so live payment actions are not available. Institutional integrations and privileged OAU data are not assumed. Only sources explicitly marked as verified should be presented as independently verified university information.

No security audit, regulatory compliance review or live production deployment is claimed by this README. Confirm the production domain and run a post-deployment smoke check after migrations and deployment.
