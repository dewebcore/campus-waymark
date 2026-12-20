# Manual Cloudflare deployment

## Release status

Repository: https://github.com/dewebcore/campus-waymark

No commit has been pushed from this workspace. The connected GitHub account reported pull access and no push access. The repository had no visible `main` branch when checked. After publishing, record the commit with `git rev-parse HEAD` and confirm the remote with `git ls-remote origin refs/heads/main`.

The current application is a development build. Its Worker provides public catalog reads and a database readiness response. Student planning data remains in browser storage.

## Existing resources

| Resource | Value |
| --- | --- |
| Worker | `campus-waymark-server` |
| D1 database | `campus-waymark` |
| D1 ID | `87b53da7-d89a-4acb-8f9d-fc42e698cde0` |
| D1 binding | `DB` |
| Assets binding | `ASSETS` |
| Worker configuration | `worker/wrangler.jsonc` |
| Worker source | `worker/index.ts` |
| Existing Pages reference | https://campus-waymark.pages.dev |

The Pages reference has not been verified. No production resource was changed during preparation.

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

The current implementation requires no application secrets or Worker environment variables. Authentication, email, Turnstile and payments are not implemented. Do not assume that adding credentials enables those features.

After deployment, copy the actual Worker URL from Cloudflare. Open it and check `/api/status` and `/api/catalog?university=Obafemi%20Awolowo%20University`. The status response should report database readiness. The catalog response should contain the published records and a `nextOffset` value. Test the campus guide and an academic entry in the browser.

## Frontend and Pages

The integrated Worker deployment above is the recommended path. With `VITE_API_URL` unset, the production frontend requests the API from its own origin. No Worker hostname is hardcoded.

For a separate Cloudflare Pages project, use these build settings.

| Setting | Value |
| --- | --- |
| Build command | `npm run build` |
| Output directory | `dist` |
| Node.js version | 24 |
| Build variable | `VITE_API_URL` set to the confirmed Worker origin |

Pages provides its default SPA fallback when there is no top-level `404.html`. The Pages build is static and does not host the Worker API. The current Worker does not support cross-origin browser access, so a separate Pages origin cannot use the API as delivered. Use the integrated Worker route for a functioning deployment, or have the next implementation stage address separate-origin hosting before enabling it. Verify the browser's catalog connection after any such change.

Cloudflare documents the [Pages SPA fallback](https://developers.cloudflare.com/pages/configuration/serving-pages/).

## Common problems

- **Catalog unavailable** — Check the actual API URL, response content and whether the database migrations were applied. A static HTML response indicates the request did not reach the API.
- **Missing catalog column** — Compare `PRAGMA table_info('catalog');` with the ordered scripts and run only missing additions.
- **Duplicate column error** — Stop and inspect the schema. Do not rerun an already applied addition.
- **Worker build cannot find assets** — Run `npm run build` from the project root before deployment.
- **Pages shows the app but no catalog** — A separate Pages origin has the limitation described above. The integrated Worker serves both components.
- **Local build reports parent directory access denied** — The frontend preview can be built with `npm run dev:preview`. In this restricted workspace Wrangler's local Worker bundling also failed on parent-directory access.

## Remaining functionality

Accounts, authentication, persistent multi-user data, administrative permissions, shared community discussions, notification delivery, payment integrations and specialist security review remain outstanding. Personal financial and academic entries are local to the browser. The catalog is read-only through the API. There is no remote content management interface. The application is not ready for production student accounts.

## Git publication

The local workspace initially had no commits or remote. After committing the intended files, add the remote if it is absent and inspect its branches before pushing.

```powershell
git remote add origin https://github.com/dewebcore/campus-waymark.git
git ls-remote --heads origin
git branch -M main
git push -u origin main
```

If `origin` already exists, inspect `git remote -v` and use the existing correct remote. If `main` exists remotely, fetch and reconcile its changes before pushing. Do not force-push. The account used for the push needs write access to this repository. After pushing, compare `git rev-parse HEAD` with `git ls-remote origin refs/heads/main`.
