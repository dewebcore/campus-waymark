# Architecture

## Application

The React application uses a shared navigation shell and a local workspace model. The model calculates planned balances and outstanding obligations and derives action items from dated entries and onboarding tasks. Entries can be edited, completed, dismissed or removed. Profile information and entries are stored in browser local storage.

The Worker handles public catalog reads and a database readiness endpoint. Other requests are delegated to the Worker assets binding. The catalog is filtered by university and optionally by area. Only published catalog records are returned. The D1 migrations define the catalog, lookup index and editorial metadata. Catalog results support pagination and text filtering. Publication and verification are separate fields.

## Data model

Catalog fields are id, university, area, title, detail, source, status and updated_at. Supported UI areas are academic, finance, campus, onboarding, community, opportunities, announcements and actions. Published catalog content is public. Personal financial data should never be placed in the public catalog.

Local entries have an id, area, title, detail, date, category, status, amount and source. Local data is specific to a browser and has no account synchronization. The starter checklist is personal guidance and carries no official status.

## Boundaries

The catalog does not yet provide remote submissions, moderation or a multi-user social service. Personal planning operations are local. Payment processing, messaging and institutional integrations are absent. A production design requires a separate review of identity, permissions, tenancy, data protection and operational controls before private data is introduced.

## Public OAU directory

The bundled directory in src/oau.ts uses the university’s public faculty navigation and links to its source. It contains names and faculty relationships, not surveyed coordinates or walking directions. The orientation links lead to university pages. Directory entries can be saved locally. The listing was checked on 20 December 2026 and should be refreshed periodically.

