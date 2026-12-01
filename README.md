# Scriptly

**A hands-on JavaScript learning platform.** Scriptly helps learners progress from JavaScript fundamentals to browser development and asynchronous application architecture through guided lessons, coding exercises, assessments, projects, and a learner community.

> **Project status:** Portfolio-ready educational prototype. The local development experience is supported; production deployment still requires a transactional database, shared session/rate-limit storage, HTTPS, and configured email delivery.

## Highlights

- Three structured learning paths: beginner, intermediate, and advanced
- 54 lessons organized into chapters
- Interactive coding exercises and lesson workspaces
- Chapter quizzes, a final assessment, points, and certificates
- Assignments and learner progress tracking
- Level-based community chat, reactions, pinned messages, and private conversation requests
- Notifications, bookmarks, profiles, and account preferences
- Instructor submission review and administrator course/user management
- Light and dark appearance preferences
- API tests using Node.js's built-in test runner

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | HTML5, CSS3, vanilla JavaScript |
| Backend | Node.js, Express 5 |
| Persistence | Local JSON file store (prototype) |
| Authentication | HTTP-only session cookie, hashed session tokens, PBKDF2 password hashes |
| Tests | `node:test` |

## Screenshots

Add current screenshots here before publishing the repository. Recommended captures:

1. Landing page
2. Learner dashboard and progress
3. Course lesson with coding practice
4. Quiz or assessment results
5. Community page
6. Instructor/admin dashboard

Store optimized images in `docs/screenshots/` and embed them with Markdown, for example `![Scriptly dashboard](docs/screenshots/dashboard.png)`.

## Quick start

### Requirements

- Node.js 18 or newer
- npm

### Install and run

```bash
git clone https://github.com/<your-username>/scriptly.git
cd scriptly
npm ci
npm run dev
```

Open [http://localhost:3002](http://localhost:3002). The API health endpoint is [http://localhost:3002/api/health](http://localhost:3002/api/health).

For a regular server start, use `npm start`. Express serves the frontend and API from the same origin; do not open the HTML files directly from the filesystem.

### Configuration

Use `.env.example` as a reference for the optional environment variables. The application reads variables from its process environment and does not automatically load `.env` files; set values in your shell or configure your hosting platform's environment settings. Do not commit a real `.env` file.

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | HTTP port | `3002` |
| `NODE_ENV` | Runtime mode | development |
| `SCRIPTLY_DATA_FILE` | JSON data file location | `data/scriptly.json` |
| `TRUST_PROXY` | Trust one configured reverse proxy | disabled |
| `SCRIPTLY_ADMIN_INVITE` | Invite secret for admin self-registration | unset |
| `PUBLIC_BASE_URL` | Public HTTPS base URL for password recovery | derived locally in development |
| `PASSWORD_RESET_EMAIL_URL` | HTTPS email delivery endpoint | unset |
| `PASSWORD_RESET_EMAIL_TOKEN` | Email service bearer token | unset |

Never commit `.env`, credentials, local learner data, logs, database files, or backups.

### Create an administrator

1. Register a normal learner account in the app.
2. Promote that account from the project directory:

```bash
npm run promote-admin -- learner@example.com
```

3. Sign out and sign back in so the new role is reflected in the session.

Keep the administrator email private when using real data. Do not enable public admin registration without a strong invite secret.

## Development commands

```bash
npm run dev       # Start with Node's watch mode
npm start         # Start normally
npm test          # Run automated API tests
npm run test:watch # Re-run tests when files change
npm run check     # Check JavaScript syntax
```

## Project structure

```text
scriptly/
├── backend/
│   ├── middleware/
│   │   └── security-headers.js
│   ├── server.js             # Express routes, auth, and static hosting
│   ├── store.js              # Seed curriculum and local JSON persistence
│   └── promote-admin.js      # Local admin promotion utility
├── data/                     # Generated local data; ignored by Git
├── docs/                     # Architecture notes and screenshots
├── .github/workflows/        # Continuous integration
├── public/
│   ├── assets/
│   │   ├── css/              # Site, theme, and landing-page styles
│   │   └── js/               # Browser application modules
│   └── *.html                # Application page shells
├── test/                     # Automated API and link tests
├── .env.example
├── .gitignore
├── CONTRIBUTING.md
├── SECURITY.md
├── package.json
└── README.md
```

## Architecture notes

The Express application serves both the static frontend and JSON API. The frontend uses browser JavaScript without a framework or build pipeline. The backend currently persists application state in a local JSON file and maintains local backup copies when data is saved.

This storage strategy is intentionally simple for a single-process portfolio prototype. It is **not** transactional, horizontally scalable, or suitable for multiple server instances. A production-oriented next step is to migrate persistence to MySQL or PostgreSQL, introduce migrations and indexes, and move sessions and rate limits to shared storage such as Redis.

## Security and privacy

The project includes password hashing, HTTP-only session cookies, hashed session tokens, role checks, login throttling, request-size limits, and baseline security headers. API responses are marked `no-store` to reduce the risk of private learner data being cached.

These controls do not make the prototype production-ready. Before hosting it for real users:

- Use HTTPS and set `NODE_ENV=production`.
- Review CSRF protections, cookie settings, CORS policy, and reverse-proxy configuration for the final hosting setup.
- Replace JSON persistence with a transactional database.
- Use a shared session and rate-limit store if deploying multiple instances.
- Configure and test password-reset email delivery.
- Add centralized monitoring, structured logging, backups, and a privacy/data-retention policy.
- Never publish real user data or secrets in the repository or screenshots.

See [SECURITY.md](SECURITY.md) for reporting guidance and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the current request flow and design constraints.

## Roadmap

- [ ] MySQL/PostgreSQL persistence and schema migrations
- [ ] Shared session and rate-limit storage
- [ ] Expanded integration and end-to-end test coverage
- [ ] Instructor course authoring and media upload workflow
- [ ] Richer learning analytics
- [ ] Containerized local development with Docker Compose
- [ ] Production deployment and monitoring

## License

No license has been selected yet. Add a license file before inviting others to reuse, modify, or redistribute this project.
