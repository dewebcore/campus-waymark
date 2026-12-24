# Manual Cloudflare deployment

This page is a short checklist. [docs/operations.md](docs/operations.md) is the full reference for migrations, secrets, payments, AI, maps and recovery.

## Existing resources

| Resource | Value |
| --- | --- |
| Worker | `campus-waymark-server` |
| D1 database | `campus-waymark-db` (binding `DB`) |
| Assets binding | `ASSETS` (the built `dist` folder) |
| Worker configuration | `worker/wrangler.jsonc` |
| Worker source | `worker/index.ts` (maintained) and `worker/index.js` (generated) |
| Frontends | https://campus-waymark.pages.dev and https://dewebcore.github.io/campus-waymark |

## Release steps

Use Node.js 24 and npm, from the project root.

```powershell
npm ci
npm run verify
npx wrangler d1 migrations list campus-waymark-db --remote --config worker/wrangler.jsonc
```

Apply only the migrations that are listed as pending, with `npx wrangler d1 migrations apply campus-waymark-db --remote --config worker/wrangler.jsonc`. Never rename or reorder a migration. Two files are numbered `0007` on purpose.

```powershell
npm run build
npm run deploy:worker
```

`npm run deploy:worker` deploys `worker/index.ts` and stamps its build ID so `/api/status` reports the exact source that is running. A plain `wrangler deploy` also works, but then `/api/status` reports `build: "dev"`.

To deploy the generated JavaScript instead of the TypeScript, run `npx wrangler deploy worker/index.js --config worker/wrangler.jsonc`. Regenerate it with `npm run build:worker`; never edit it by hand.

## Frontends

Both frontends are built by GitHub Actions on every push to `main`, and **only after the tests pass**. A failing test therefore leaves the previous site online. Check the Actions tab first when a change does not appear.

* GitHub Pages builds with base `/campus-waymark/` automatically.
* Cloudflare Pages is deployed by `.github/workflows/deploy-cloudflare-pages.yml` when the repository secrets `CLOUDFLARE_API_TOKEN` (Pages edit permission only) and `CLOUDFLARE_ACCOUNT_ID` exist. Without them that step is skipped with a warning. Alternatively connect the Pages project to Git with build command `npm run build`, output directory `dist`, Node.js 24, and `VITE_API_URL` set to the Worker origin.

## Check what is running

* Frontend: the footer ends with `build xxxxxxxx`.
* Worker: open `https://campus-waymark-server.dewebcore.workers.dev/api/status`. It returns `database: true` and a `build` value.

If either shows `dev`, an old value, or no `build` field, that part has not been deployed from the current source.

## Common problems

* **A change does not appear.** The tests failed in GitHub Actions, the Cloudflare secrets are missing, or an upload to GitHub missed a file (the tests check that `worker/index.js` matches `worker/index.ts`). Upload folders with git rather than the web uploader, which drops files silently.
* **Catalog unavailable.** Open `/api/status`. A static HTML response means the request did not reach the Worker.
* **Worker build cannot find assets.** Run `npm run build` before deploying.
* **Email, payments and AI do nothing.** They stay off until their secrets exist. See operations.md.
