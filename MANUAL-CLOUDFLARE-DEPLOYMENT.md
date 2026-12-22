# Manual Cloudflare deployment

## Release status

Repository: https://github.com/dewebcore/campus-waymark

The workspace is on `main` with remote `https://github.com/dewebcore/campus-waymark.git`. This release passed local tests and the Worker dry run. Cloudflare D1 migrations 0006 and 0007 were applied and the Worker deployed. The Pages frontend was deployed directly; Git publication still needs a commit and push.

The release includes tenant-configured campus maps, protected account recovery and ownership bootstrap, and Paystack integration. Payment checkout defaults off; email recovery defaults off until credentials are configured.

## Existing resources

| Resource | Value |
| --- | --- |
| Worker | `campus-waymark-server` |
| D1 database | `campus-waymark-db` |
| D1 ID | `87b53da7-d89a-4acb-8f9d-fc42e698cde0` |
| D1 binding | `DB` |
| Assets binding | `ASSETS` |
| Worker configuration | `worker/wrangler.jsonc` |
| Worker source | `worker/index.ts` |
| Existing Pages reference | https://campus-waymark.pages.dev |

The existing Pages project is `campus-waymark`; the latest direct deployment URL is `https://e7896655.campus-waymark.pages.dev`. The Worker and D1 retain their existing names and IDs.

## D1 console procedure

Use the existing database identified above. The scripts are in `deployment/d1/`. They were tested against local SQLite. The production schema has not been inspected from this workspace.

1. Run `00-preflight.sql` first. Review the table definition, columns, indexes and any migration-history table shown. If `catalog` already exists, compare its base columns and constraints with `01-create-catalog.sql`. If they differ, stop and reconcile the schema before applying changes. If `d1_migrations` exists, inspect it with `SELECT * FROM d1_migrations ORDER BY id;`.
2. Run `01-create-catalog.sql` when the base table or its index is missing. It uses `IF NOT EXISTS`. Confirm that an existing index with the same name has the expected definition.
3. Run the `02a` through `02h` files in alphabetical order. Each adds one column. **Run only the files whose columns are absent** in `PRAGMA table_info('catalog');`. SQLite does not support an unconditional repeat of `ADD COLUMN`. If all columns already exist, skip all eight files. Check the column definitions if they already exist.
4. Inspect existing seed IDs if the table already contains data with `SELECT id, title FROM catalog WHERE id IN ('seed-oau-admissions','seed-oau-calendars','seed-oau-student-affairs');`. Run `03-seed-oau-links.sql` to add the three public orientation links. Existing IDs are left unchanged.
5. Run `04-verify.sql`. Expect the eight metadata columns, the catalog index and the three seed IDs unless an existing ID was retained. Review any retained rows before relying on them.

The console may require one statement at a time. Execute statements in the order shown in each file. These manual scripts do not update Wrangler's migration history. Do not subsequently apply the same migrations automatically without reconciling that history and the actual schema.

## Worker deployment

Build from the project root with Node.js 24 and npm.

```powershell
npm ci
npm test
npm run build
npm exec -- wrangler deploy --config worker/wrangler.jsonc
```

The final command publishes the Worker and the built frontend assets together. Run it only when the intended account and existing Worker configuration have been confirmed. The build output is `dist/`. The configuration retains the existing D1 identity and binding.

The Worker uses Turnstile plus optional email relay and Paystack secrets. See `docs/operations.md` for required settings and release checks. Never put secret values in the repository or chat.

After deployment, copy the actual Worker URL from Cloudflare. Open it and check `/api/status` and `/api/catalog?university=Obafemi%20Awolowo%20University`. The status response should report database readiness. The catalog response should contain the published records and a `nextOffset` value. Test the campus guide and an academic entry in the browser.

## Frontend and Pages

The integrated Worker serves the compiled frontend as well as the API. GitHub Pages and Cloudflare Pages frontends call the Worker API using credentialed CORS and partitioned Secure HttpOnly cookies.

For the separate Cloudflare Pages project, use these build settings.

| Setting | Value |
| --- | --- |
| Build command | `npm run build` |
| Output directory | `dist` |
| Node.js version | 24 |
| Build variable | `VITE_API_URL` set to the confirmed Worker origin |

Pages provides SPA fallback when there is no top-level `404.html`. Its frontend calls the deployed Worker API from the separate origin.

Cloudflare documents the [Pages SPA fallback](https://developers.cloudflare.com/pages/configuration/serving-pages/).

## Common problems

- **Catalog unavailable** — Check the actual API URL, response content and whether the database migrations were applied. A static HTML response indicates the request did not reach the API.
- **Missing catalog column** — Compare `PRAGMA table_info('catalog');` with the ordered scripts and run only missing additions.
- **Duplicate column error** — Stop and inspect the schema. Do not rerun an already applied addition.
- **Worker build cannot find assets** — Run `npm run build` from the project root before deployment.
- **Pages shows the app but no catalog** — A separate Pages origin has the limitation described above. The integrated Worker serves both components.
- **Local build reports parent directory access denied** — The frontend preview can be built with `npm run dev:preview`. In this restricted workspace Wrangler's local Worker bundling also failed on parent-directory access.

## External setup still required

Email recovery and checkout remain disabled until their service secrets and settings are configured. Each university must provide reviewed map coordinates and institution-specific content before inviting students. First platform ownership needs a one-time bootstrap secret; follow `docs/operations.md` and delete the secret after the claim.

## Git publication

The local workspace initially had no commits or remote. After committing the intended files, add the remote if it is absent and inspect its branches before pushing.

```powershell
git remote add origin https://github.com/dewebcore/campus-waymark.git
git ls-remote --heads origin
git branch -M main
git push -u origin main
```

If `origin` already exists, inspect `git remote -v` and use the existing correct remote. If `main` exists remotely, fetch and reconcile its changes before pushing. Do not force-push. The account used for the push needs write access to this repository. After pushing, compare `git rev-parse HEAD` with `git ls-remote origin refs/heads/main`.
