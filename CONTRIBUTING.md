# Contributing

Thanks for your interest in improving Scriptly.

## Local setup

1. Install Node.js 18 or newer.
2. Copy `.env.example` to `.env` if you need optional configuration.
3. Run `npm ci`.
4. Run `npm run dev` and open `http://localhost:3002`.

## Before submitting a change

- Keep changes focused and explain the reason for them.
- Do not commit `.env`, local data, database files, logs, backups, or `node_modules`.
- Add or update tests for changed behavior.
- Run `npm test` and `npm run check`.
- Update the README when setup, behavior, or configuration changes.

## Code style

Use clear names, small focused functions, and the existing CommonJS / browser-JavaScript conventions unless a migration is discussed first.
