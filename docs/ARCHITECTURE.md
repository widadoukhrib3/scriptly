# Architecture overview

## Request flow

```text
Browser
  │
  ├── HTML / CSS / browser JavaScript
  │
  ▼
Express application (backend/server.js)
  │
  ├── Baseline response security headers
  ├── JSON request parsing
  ├── Cookie parsing and session authentication
  ├── Role checks on protected routes
  ├── REST-style application endpoints
  │
  ▼
Store module (backend/store.js)
  │
  └── Local JSON file (data/scriptly.json)
```

## Main responsibilities

- `backend/server.js`: Express configuration, authentication, authorization, API routes, and static frontend hosting.
- `backend/middleware/security-headers.js`: common browser security headers and no-store caching policy for API responses.
- `backend/store.js`: curriculum seed data, application state loading, and local JSON persistence with rotating backups.
- `backend/promote-admin.js`: local command-line utility for promoting an existing account.
- `public/assets/js/`: browser-side application behavior and shared UI modules.
- `test/api.test.js`: API behavior, access-control, persistence, and local asset/link tests.

## Current design constraints

The store is a single-process JSON persistence layer. Writes are synchronous and the application is not designed for concurrent multi-instance hosting. The next architectural milestone is a relational database with schema migrations and repository boundaries, followed by shared session and rate-limit storage.
