# Al-Nibras — Backend API

Cloudflare Worker that serves the API for the **النبراس** platform: an in-person
tutor platform for secondary-school teachers (groups, lessons, homework, exams,
attendance, subscriptions, AI study tools).

## Stack

- Cloudflare Workers (ES modules)
- D1 (SQLite) for all data
- JWT in an httpOnly cookie for sessions
- Web Crypto (PBKDF2) for password hashing

## Constraints we build against

The Workers Free plan gives 100,000 requests/day and **10 ms CPU per request**.
The design follows from that:

- **No KV sessions.** KV allows 1,000 writes/day on the free plan. Auth is a
  signed JWT cookie, verified with HMAC on every call. No storage writes.
- **No bcrypt.** It blows the 10 ms CPU budget. PBKDF2 via Web Crypto, tuned to
  stay inside it.
- **Index everything.** D1 bills *rows read*, not queries. Every column used in a
  `WHERE` or `ORDER BY` needs an index, or a 5M rows/day budget disappears fast.
- **No static files here.** HTML/CSS/JS are served by Cloudflare Pages. This
  Worker only ever answers `/api/*`.

## Planned layout

```
src/
  index.js          router entry
  routes/           one module per resource (auth, groups, lessons, ...)
  db/               queries + migrations
  lib/              jwt, password, validation, responses
migrations/         D1 schema, numbered
wrangler.toml
```

## Deploy

This repo is connected to Cloudflare so that a push to `main` deploys.

Secrets are set with `wrangler secret put` and never committed. Local dev uses
`.dev.vars`, which is gitignored.
