# Security policy

## Supported versions

Security fixes are currently applied to the latest version on the default branch.

## Reporting a vulnerability

Please do not publish exploitable security details in a public issue. Contact the repository maintainer privately through the contact method listed on their GitHub profile. Include the affected route/file, impact, and reproducible steps where possible.

## Before deploying

- Use HTTPS and set `NODE_ENV=production`.
- Keep `.env` and all credentials out of Git.
- Configure password-reset email delivery with trusted HTTPS endpoints.
- Use a transactional database and a shared session/rate-limit store for multi-instance deployments.
- Review cookie, proxy, CORS/CSRF, logging, privacy, and data-retention settings for the hosting environment.
- Never use real learner data in screenshots, demos, or public fixtures.

Scriptly is an educational prototype and is not represented as production-ready software.
