# Campus Waymark

Campus Waymark is an independent student workspace initially focused on Obafemi Awolowo University. It does not claim university endorsement.

Live sites: [Cloudflare Pages](https://campus-waymark.pages.dev) · [GitHub Pages](https://dewebcore.github.io/campus-waymark). The Worker endpoint is an API backend and a Cloudflare dashboard preview fallback.

## Implemented

- Responsive workspace for academic plans, budgets, campus directory, fresher checklist, opportunities, notices and a unified action centre.
- Local-first planner with optional account sign-in and cross-device workspace sync.
- Worker-backed account registration, sign-in, sign-out and persistent secure sessions.
- Turnstile protects registration, account recovery, manual verification checks and owner setup. Sign-in asks for it only after repeated failures. Every token is verified on the server (action, hostname, expiry, single use). New accounts wait for manual student review by a university operator.
- Hashed private verification phrase for manual review and administrator issued, single use offline recovery codes. Optional email recovery needs a relay that is not configured.
- University-scoped course, faculty, department and study group communities with posts, comments, reporting and moderator-only post actions.
- Database-driven university selection for registration and workspace profiles. Only universities provisioned in the production `universities` table are available; OAU is currently the only provisioned institution.
- Tenant-scoped operator console for student review, community report moderation, catalog publishing, university provisioning, and moderator/university administrator assignment. The first platform owner is claimed once with a Cloudflare secret.
- Server side study assistant (Gemini) with plans, monthly quotas and premium entitlements granted only by verified payments.
- Paystack checkout with server side verification and signed webhooks. Off until credentials and approved items are configured.
- Published catalog reads from D1, source and verification labels, and installable PWA shell with offline asset caching.
- Campus map with university specific, administrator verified locations, search without location access and walking routes (OpenStreetMap by default).
- Study Workspace: materials by course and topic, PDF, image and text upload, AI summaries, notes, flashcards, practice questions and grounded questions, with free and premium limits enforced on the server.
- Persistent notifications with preferences, operator invitations, suspension and removal, owner analytics and an administrator payment settings view.
- Audit log for sensitive actions.

## Local development

Use Node.js 24 or later and npm.

1. Run `npm install`.
2. Run `npm run dev` for the Vite frontend.
3. Run `npm test` for business logic, SQLite migrations and Worker route workflows.
4. Run `npm run typecheck` and `npm run build`.
5. Run `npm run worker:dev` for the integrated Worker and local D1.

The browser planner remains usable while signed out. Signed-in workspace records are private to their account. The API uses the same-origin app by default. Set `VITE_API_URL` at build time only when the API is deliberately hosted on a different origin. The two published frontends use credentialed CORS to the Worker.

## Database and deployment

The Worker uses the existing `campus-waymark-server` Worker and `campus-waymark-db` D1 database binding `DB`. Migrations 0001 to 0011 are additive (two files are numbered 0007; keep both names). Before applying migrations in another environment, inspect its live schema and migration history and take a recovery point. Never reset the database. See [operations](docs/operations.md) and [architecture](docs/architecture.md).

Email delivery is not configured. Paystack credentials are not configured, so no payments are available, and Remita is not implemented. Institutional integrations and privileged OAU data are not assumed. Only sources explicitly marked as verified should be presented as independently verified university information.

The code supports multi-university operation, but the production tenant directory currently contains only OAU. Additional institutions need reviewed local content, trusted student-verification processes, moderator coverage, privacy review, and a support owner before students are invited. The first platform administrator uses the one time owner claim. No independent security audit or regulatory compliance review is claimed. See [operations](docs/operations.md) for operator setup and rollout steps.

## Status and deployment

See [docs/status.md](docs/status.md) for what is and is not built, and [docs/operations.md](docs/operations.md) for release order, Worker deployment (`worker/index.ts` and the generated `worker/index.js`), owner provisioning and every secret. Run `npm run verify` before releasing.
