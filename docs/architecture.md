# Architecture

## Application and data ownership

The React client uses a local workspace model for academic schedules and assessments, personal finance tracking, onboarding, opportunity tracking, campus saves and action items. Browser local storage supports signed-out use. When signed in, the client syncs the workspace through the Worker and stores each account's JSON workspace on its own user record. Workspace writes are validated and scoped to the authenticated user and university.

The Worker serves the frontend assets, a database-driven list of provisioned universities, published institutional catalog, account routes and university-scoped community routes. D1 stores accounts, session token hashes, catalog content, communities, memberships, posts, comments, reports, administrative role assignments, audit records, notifications, payment state and manual verification requests. Queries use prepared statements. Registration, login and password changes require server-validated Turnstile tokens. New accounts stay pending for an operator's offline student check. OAU is currently the only provisioned university; adding an institution requires an operator to provision its tenant and verified content first.

## University content and provenance

Catalog rows carry a source, verification label, status, publication timestamp, targeting fields and optional editorial attribution. Public catalog reads include only `Published` rows. The UI keeps local personal entries separate from catalog results. The OAU Campus guide includes an interactive OpenStreetMap embed centered on the campus and an attributed OAU directory. Map buildings and paths come from community-maintained OpenStreetMap data and are not independently verified by the university. No walking-route or accessibility guarantee is made; other university tenants need their own reviewed map configuration.

Community content is limited to the account's university. A student joins before posting or commenting. Reports record the reporter, target and reason. Moderator actions require a matching university role (or a platform role) and write an audit entry. The operator console provides tenant-scoped student review, report handling, catalog submission and publication, tenant provisioning, and scoped operator assignment. The first platform administrator still requires a trusted D1 bootstrap.

## Personal finance

The finance module is a planning tool for a student's own estimates. Budgets, income, expenses and obligations are planner entries. It does not custody money or initiate payments. D1 payment tables provide a starting record and event model for future provider integrations, but there are no live payment or webhook routes until provider credentials and verification rules are configured.

## PWA and offline behavior

The web manifest and service worker make the app installable and cache its built shell assets. API requests are not cached. Navigation can fall back to the cached app shell when the network is unavailable. Planner changes are held in local storage and account sync requires a connection.

## Remaining integration boundary

Email delivery is not configured. Account approval is handled by the operator console after offline identity confirmation and the private phrase check; D1 procedures remain as a recovery path. Security questions are treated as manual review signals and cannot approve accounts or reset passwords alone. Password recovery still uses an offline temporary-password process. Live payment processing is not implemented. University portal access and private institutional systems are not used.
