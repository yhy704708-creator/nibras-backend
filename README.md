# Al-Nibras — Backend API

Cloudflare Worker serving the API for the **النبراس** platform.

The frontend stays a static site on Cloudflare Pages. Only real API calls reach
this Worker, so page loads never consume the request budget.

## Session transport

The same signed token works two ways, so the API is usable before the custom
domain exists:

- `Authorization: Bearer <token>` — the frontend stores it and sends it. Needed
  whenever the frontend and the API are on different sites, such as a
  workers.dev host, because browsers drop cookies on cross-site requests.
- httpOnly `__Host-nibras_session` cookie — used once both hosts share a domain.
  The token never touches JavaScript.

`POST /api/auth/login` and `/register` return `{ student, token, expiresIn }` and
also set the cookie, so the frontend can pick either.

## Bindings

| Binding | Service | Purpose |
| --- | --- | --- |
| `DB`  | D1  | All platform data (22 tables) |
| `KV`  | KV  | Login rate limits, revoked sessions |

## Endpoints implemented

```
GET  /api/health              bindings check
GET  /api/config              public config (AI fallback endpoint lives here)
POST /api/auth/register       create a student account, start a session
POST /api/auth/login          phone + password
POST /api/auth/logout         revoke this session
GET  /api/auth/me             current student
```

The current frontend also uses the guarded `/api/db` endpoint for allowlisted platform statements. Student registration now defaults to `pending_approval`; `AUTO_APPROVE_STUDENTS=true` is an explicit opt-in override. In-person registrations must provide a valid `groupId` for the selected `gradeId`; online-only registrations do not require one. Payment decisions update subscription entitlement only and must not change account-access approval.

Everything else (dedicated group, lesson, assignment, exam, attendance, payment, forum moderation, and admin APIs) is still pending and follows the same shape.

## First-time setup

```bash
npm install

# 1. Create the two bindings
npx wrangler d1 create nibras
npx wrangler kv namespace create KV

# 2. Paste both ids into wrangler.toml (database_id and id)

# 3. Set the session secret
npx wrangler secret put JWT_SECRET      # paste 32+ random bytes

# 4. Create the tables
npm run db:migrate:remote

# 5. Ship it
npm run deploy
```

Then in the Cloudflare dashboard: **Workers & Pages → nibras-api → Settings →
Domains & Routes → Add custom domain** and add `api.<your-domain>`.

For auto-deploy on every push, connect this repository under **Workers & Pages →
Create → Connect to Git**, pick this repo, and set the deploy command to
`npx wrangler deploy`.

## Local development

```bash
npm run db:migrate:local
npm run dev
npm test          # 14 integration tests against a real D1 + KV
npm run typecheck
```

## Design constraints we build against

Workers Free allows 100,000 requests/day and **10 ms CPU per request**.

- **Sessions are signed JWTs in an httpOnly cookie**, not KV rows. Verifying a
  session costs no write.
- **`__Host-` cookie prefix.** The browser only accepts it when it is Secure,
  `Path=/` and has no Domain attribute, which stops any sibling subdomain from
  overwriting the session.
- **PBKDF2 via Web Crypto, not bcrypt.** `PBKDF2_ITERATIONS` is a plain var:
  10,000 keeps login inside the free plan's CPU budget, 100,000 is the target
  once the account is on Workers Paid.
- **Passwords are stored as `password_hash`, never plaintext.**
- **Every filtered column is indexed.** D1 bills rows read, not queries.
- **KV writes only happen on real events** (a failed login, a logout). KV allows
  1,000 writes/day on the free plan, so nothing writes per request.
