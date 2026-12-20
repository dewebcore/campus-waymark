# Operations

## Cloudflare configuration

The configuration in `worker/wrangler.jsonc` names the existing Worker `campus-waymark-server`, the existing D1 database `campus-waymark` with ID `87b53da7-d89a-4acb-8f9d-fc42e698cde0`, and the binding `DB`. The assets binding serves the Vite build. No secrets are included.

## Database and migrations

The versioned migration `worker/migrations/0001_catalog.sql` creates the public catalog and index. `0002_catalog_details.sql` adds editorial metadata columns. Before any production migration, the owner must inspect the actual database schema and migration history, compare the migration with existing structures and arrange a recovery point. Do not reset or recreate the database. The migration has not been applied to production.

For local experimentation, build the frontend and use Wrangler's local D1 migration workflow with this configuration. Consult the installed Wrangler help for the exact command syntax. Verify the catalog and readiness endpoint in the local Worker afterward.

## Deployment

The build output is `dist`. The Worker configuration references that directory. Production deployment has not been performed. Before release, complete the account, permissions and data protection work, inspect the existing Worker configuration and bindings, and verify the resulting frontend and API against the intended environment. No DNS changes or live payment activation are included.

## API

- `GET /api/status` checks D1 connectivity.
- `GET /api/catalog?university=...&area=...&q=...&limit=50&offset=0` returns published catalog entries. Query parameters are optional. The response includes `items` and `nextOffset`, which is null on the last page.
- Other API paths return 404. Non-GET API requests return 405.

## Testing

`npm test` runs model calculations, action ordering, directory searches, catalog metadata and Worker routing tests, including migrations against an in-memory SQLite database. These tests do not exercise a live D1 instance. `npm run typecheck` checks application types and `npm run build` produces the production frontend.

## Outstanding work

Account registration, authenticated sessions, permission management, tenant isolation for private records, remote moderation, multi-user communities, notifications, payment integration, email delivery and independent security assessment remain outstanding. Turnstile, payment and email credentials have not been configured. No claim of regulatory compliance is made. The Nigeria Data Protection Act and retention, consent and deletion processes require specialist review before launch.

## Troubleshooting

If the catalog is unavailable, check the Worker endpoint and whether the catalog migration exists in the intended local or production environment. If the workspace cannot save, check browser storage availability. If the app shows old content after a build, refresh and inspect the browser service worker update state.

## Local verification

The two catalog migrations were applied successfully to a separate local D1 state directory using:

```powershell
npm exec -- wrangler d1 migrations apply campus-waymark --local --persist-to .wrangler/waymark-verification --config worker/wrangler.jsonc
```

The local Worker startup attempt in this workspace failed because the build tool could not read a parent directory. The frontend preview and SQLite-backed catalog tests ran successfully. No remote D1 migration or deployment was performed.

Browser checks covered academic entry dates and times, expense recording, local discussion replies, OAU directory search and mobile navigation at 390 × 844. Browser test records are labelled "Workflow test" in the local preview's browser storage.
