# Campus Waymark

An independent university experience workspace, initially oriented toward Obafemi Awolowo University. Campus Waymark has no claimed university endorsement.

## Current scope

The application provides a responsive React workspace with a dashboard, personal academic planner, financial planner, campus guide, fresher checklist, community planning notes, opportunity tracker, notices and a connected action centre. Profile and personal entries are saved in the current browser. The Worker serves the public institutional catalog from D1 and the built frontend from Worker assets.

This is a **development build**. It has no account system, cross-device sync, live community discussion, remote content administration, payment processing or institutional integrations. Do not use it to store sensitive information on shared devices. Production launch requires independent security engineering and review.

## Local development

Use Node.js 24 or later and npm.

1. Run `npm install`.
2. Run `npm run dev` and open the Vite URL.
3. Run `npm test` for the dependency-free business logic and Worker routing tests.
4. Run `npm run typecheck` and `npm run build`.
5. To run the integrated Worker locally, run `npm run worker:dev`. Wrangler may require Cloudflare tooling prerequisites. The local D1 database starts separately from production.

The browser workspace works without a catalog connection. The integrated build requests the catalog from the same origin. `VITE_API_URL` can override the API origin at build time when the hosting arrangement supports cross-origin requests.

## Data and architecture

See [architecture](docs/architecture.md) and [operations](docs/operations.md). The application deliberately does not seed fabricated university locations, opportunities or official announcements. Personal starter tasks are suggestions.

## Delivery status

The repository and Cloudflare production resources have not been changed. The configuration references the specified existing Worker and D1 binding. Production deployment, migrations and account features require further work as described in the operations guide.
## Local preview fallback

If the development dependency optimizer cannot run in a restricted filesystem, use `npm run dev:preview` to build and serve the production frontend locally. Restart after source changes. The preview alone does not run the Worker API.

The campus guide includes an OAU directory sourced from the [university website](https://oauife.edu.ng/), with a [library source](https://holibrary.oauife.edu.ng/about-us/) and links to [orientation resources](https://oauife.edu.ng/student-affairs/). Directory names are sourced listings and do not supply verified walking routes.
