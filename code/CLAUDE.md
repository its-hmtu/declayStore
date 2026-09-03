# CLAUDE.md — Declay Store

Ground truth for AI agents working in this repo. Verified against the code on **2026-08-09**.
When this file and the code disagree, the code wins — and the file should be corrected.

Companion docs: [`AGENTS.md`](./AGENTS.md) (quick reference), `../docs/business-analysis/` (BRD/SRS,
gap analysis, work plan, UAT), `../docs/DEPLOYMENT.md`.

---

## Project Purpose

Declay Store is an e-commerce platform for handmade figures, sold both domestically (Vietnam) and
internationally. Three surfaces:

- **Storefront** (`web-fe`, route groups `(storefront)` + `(auth)`) — catalogue, cart, checkout,
  order tracking, returns, wishlist, blog (Journals), careers, AI chatbot + live chat with staff.
- **Admin dashboard** (`web-fe`, `app/admin/(protected)`) — 19 management screens plus an AI
  assistant that can take write actions through tool use.
- **API** (`web-api`) — Express + TypeScript REST backend serving both surfaces, 41 feature modules.

Guests are first-class: they can browse, add to cart, check out, look up an order and use live chat
without an account (identified by an `X-Guest-Session` header / `declay_guest` cookie).

---

## Repository Layout

```
code/
├── web-api/                    # Express + TypeScript backend
│   ├── src/
│   │   ├── app.ts              # Express app assembly (middleware order matters — see below)
│   │   ├── server.ts           # Boot: DB, Redis, queues, HTTP listen
│   │   ├── config/             # env.ts, sequelize.ts, redis.ts, passport-google.ts
│   │   ├── lib/                # Cross-cutting infra: queues, email, claude, logger, pricing, storage
│   │   ├── middlewares/        # auth, admin, validate, cache, rate-limit, audit, error-handler
│   │   ├── modules/            # 41 feature modules (see Module Pattern)
│   │   ├── routes/index.ts     # Single place where every router is mounted
│   │   ├── types/
│   │   └── utils/              # response.ts, http-error.ts, jwt.ts
│   ├── migrations/             # 36 numbered migrations, each a .js + .sql pair
│   ├── scripts/                # migrate.js + operational scripts (GHN, VNPay, data import)
│   ├── seeders/seed.js
│   ├── vitest.config.ts        # unit
│   ├── vitest.integration.config.ts
│   └── docker-compose.yml      # Postgres 15 + Redis 7
└── web-fe/                     # Next.js 16 + React 19 + Tailwind v4
    ├── app/
    │   ├── (auth)/             # login, register, verify-email, reset-password, OAuth callback
    │   ├── (storefront)/       # customer pages
    │   └── admin/              # /admin/login (public) + (protected)/ (auth-gated)
    ├── components/{ui,storefront,admin}/
    └── lib/                    # api.ts, auth.ts, sse.ts, admin-table.ts, i18n/, cart/
```

Two module directories are **empty placeholders**: `modules/admin/` and `modules/role/`. Do not
assume they contain anything; role logic lives in `middlewares/admin.middleware.ts`.

---

## Tech Stack

| Layer | Technology | Notes |
|---|---|---|
| Backend runtime | Node.js ≥ 20 + TypeScript 5 | path alias `@/*` → `src/*` (via `tsconfig-paths`) |
| Backend framework | Express 4 | helmet, cors, morgan, express-session |
| Database | PostgreSQL 15 (Docker) | host port **5431** |
| ORM | Sequelize 6 | `underscored: true` — camelCase in code, snake_case in DB |
| Cache / pub-sub / queues | Redis 7 (Docker) via ioredis | host port **6378** |
| Background jobs | BullMQ 5 | 5 queues, see Background Jobs |
| Validation | Zod 4 | |
| Auth | JWT access+refresh (customer), separate JWT (admin), Passport Google OAuth 2.0 | |
| Payments | Stripe, VNPay, bank transfer (VietQR), COD | region-gated, see Payments |
| Shipping | GHN (domestic), Easyship (international), mock provider | `modules/shipping-provider/` |
| File storage | Cloudinary | |
| Email | Nodemailer over SMTP, queued via BullMQ | |
| AI | `@anthropic-ai/sdk` | model per surface, configurable via env |
| Frontend | Next.js 16 (App Router), React 19, Tailwind v4 | Radix UI primitives, lucide-react, sonner |
| Tests | Vitest + supertest (backend only) | frontend has **no** test setup yet |

---

## Local Development

```bash
# 1. Infrastructure
cd web-api && docker-compose up -d      # Postgres :5431, Redis :6378

# 2. Backend
cd web-api
cp .env.example .env                    # fill in secrets
npm install
npm run dev                             # runs migrations first (predev), then nodemon

# 3. Frontend
cd web-fe
npm install
npm run dev                             # Next.js on :3000
```

Storefront <http://localhost:3000> · Admin <http://localhost:3000/admin/login>

The backend listens on `PORT` (code default `3000`; **set `PORT=3001` in `.env`** — the frontend's
`NEXT_PUBLIC_API_URL` defaults to `http://localhost:3001/api`).

---

## Module Pattern (backend)

Every feature lives in `src/modules/<name>/` and uses this file set:

```
<name>.entity.ts      # Sequelize model + associations
<name>.interface.ts   # TypeScript types
<name>.validate.ts    # Zod schemas
<name>.service.ts     # Business logic — must not import Express types
<name>.controller.ts  # HTTP handlers — no business logic
<name>.route.ts       # Router factory: createXRouter() / createAdminXRouter()
```

Rules that hold across all 41 modules and must keep holding:

- **Services never import from `express`.** Controllers never contain business logic.
- Route files export **factory functions** (`createProductRouter()`), not router instances.
- Public and admin routers for the same feature live in the **same** `*.route.ts` file, exported as
  two factories. `routes/index.ts` mounts the public one under `/api/<x>` and the admin one under
  `/api/admin/<x>`.
- Register every new router in `src/routes/index.ts` — nowhere else.
- Not every module needs all six files (e.g. `recommendation` has no `.validate.ts`, `health` is
  minimal). Add only what the feature needs, but never move logic across the service/controller line.

---

## Core Conventions

### Responses — exact signatures

```ts
sendSuccess<T>(res, data, message = 'OK', statusCode = 200, meta?)
sendError(res, message, statusCode = 500, meta?)
```

`meta` is the **fifth** argument of `sendSuccess`, after `statusCode`. Pagination goes in `meta`.
Never call `res.json()` directly from a controller.

### Errors

```ts
import { httpError, AppError } from '@/utils/http-error';

throw httpError(404, 'Product not found');           // preferred, concise
throw httpError(400, 'Validation error', details);   // third arg becomes `details`
throw new AppError('…', { statusCode: 409, code: 'BAD_REQUEST', details });
```

`AppError` takes an **options object**, not positional `(message, status, code)`. `ErrorCode` is a
closed union: `BAD_REQUEST | UNAUTHORIZED | FORBIDDEN | NOT_FOUND | INTERNAL_SERVER_ERROR |
DATABASE_ERROR | REDIS_ERROR`. `middlewares/error-handler.ts` formats everything; never swallow.

### Validation

```ts
validate(schema)             // body (default)
validate(schema, 'params')
validate(schema, 'query')
```

The middleware **replaces** `req[source]` with the parsed value, so downstream code gets coerced
types. Validate in routes only — never inside controllers or services.

### Caching

```ts
import { cache, keyWithQuery, invalidateCache, invalidateCacheKey } from '@/middlewares/cache.middleware';

router.get('/', cache({ ttl: 600, keyGenerator: keyWithQuery('collections', ['withProducts']) }), c.list);
```

The export is `cache({ ttl, keyGenerator })` — an options object, not `cacheMiddleware(ttl)`. TTL is
in **seconds**, default 3600. Responses carry an `X-Cache: HIT|MISS` header.

⚠️ A `keyGenerator` that ignores the query string makes different responses share one entry. This
caused two real bugs (`/collections?withProducts=8` and `/articles?limit=3`). Always use
`keyWithQuery(base, params)` and list the params the route actually reads. Invalidate from the
service on mutation.

### Authentication & authorization

| Middleware | File | Effect |
|---|---|---|
| `routeProtect` | `middlewares/auth.middleware.ts` | requires customer JWT → `req.user` |
| `optionalAuth` | same | attaches `req.user` if a valid token is present, otherwise continues as guest |
| `adminProtect` | `middlewares/admin.middleware.ts` | requires admin JWT → `req.admin` |
| `requireRole(...roles)` | same | 403 unless `req.admin.role` matches |

The customer middleware is `routeProtect`, **not** `authMiddleware`. Both auth middlewares check a
Redis denylist (`lib/token-revocation.ts`) for revoked `jti` and for tokens issued before a
session-wide revocation.

**Roles:** `super_admin`, `admin`, `editor`. Current wiring (19 route files, 37 call sites):
`requireRole('admin', 'super_admin')` on most write routes, `requireRole('super_admin')` on
admin-user management, `requireRole('editor', 'admin', 'super_admin')` on content routes.
`/admin/inbox` (live chat) is deliberately `adminProtect` only — answering customers is core staff
work. Apply a role gate on every new admin write route.

### Rate limiting

`middlewares/rate-limit.middleware.ts` exports `authLimiter`, `chatLimiter`, `assistantLimiter`,
`uploadLimiter`. Apply a limiter to any new endpoint that touches credentials, the Claude API, or
accepts public file uploads.

### Audit

`auditAdminWrites` is mounted globally on `/api` in `app.ts` and records admin write actions to the
`audit_log` table (migration 006). Do not reimplement per-route auditing.

### Middleware order in `app.ts` — do not reorder

1. `/api/webhooks` mounts with `express.raw()` **before** `express.json()` — Stripe signature
   verification needs the raw body.
2. session → helmet → cors → json → urlencoded → morgan → static → passport.
3. `/api/health` → `auditAdminWrites` → `createRoutes()` → `errorHandler` (last).

---

## Domain Model

### Users vs admins
Customers live in `users` (email/password + Google OAuth, email verification, password reset).
Admins live in `admin_users` with their own JWT secret and expiry (`JWT_ADMIN_EXPIRED_IN`, default
8h) plus refresh. Never mix the two tables or the two middlewares.

### Products, variants, pricing
- `Product` is the parent figure; `ProductVariant` carries **price, stock and images**.
- Never put price or stock on `Product`.
- A variant's displayed price is computed by `lib/pricing.ts`:

```ts
effectiveUnitPrice(basePrice, specialPrice?, campaignPercent?) // → lowest valid price
```

  with `PriceSource = 'base' | 'special' | 'campaign'` so the storefront can label a discount as
  "Sale" vs "Campaign" rather than guessing. **The server is the single source of truth for price** —
  the API returns `basePrice`, `effectivePrice`, `discountPercent` and `source`; the frontend only
  displays them. Do not recompute prices in `web-fe`.
- `product-option`, `tag`, `collection`, `campaign`, `banner` support merchandising.

### Cart
Keyed by `variantId` (never `productId`). Guests get a cart via the `X-Guest-Session` header.

### Orders — lifecycle and stock

```
pending_payment → paid → processing → shipped → delivered
                                                    ↓
                                                 returned
        ↓ (any pre-shipment state)
    cancelled
```

Seven statuses, including `returned`. `partialReturned` is a boolean flag on a `delivered` order,
not a status.

**Stock is reserved at order creation, not at payment.** `order.service.createCheckout` decrements
with a floor guard inside the transaction:

```ts
ProductVariant.update({ stock: literal(`stock - ${qty}`) },
  { where: { id, stock: { [Op.gte]: qty } }, transaction: t });
// 0 rows affected → 409, someone else took the last unit
```

Unpaid orders are auto-expired by the reservation queue after `RESERVATION_TTL_MS` (default 30 min),
which releases the stock. Payment settlement (`markAsPaid`, `markVnpayPaid`) therefore **must not
decrement stock again** — it only locks the order row, checks `status === 'pending_payment'`, counts
discount usage and clears the cart. This guard plus the `processed_webhook_events` table (migration
027) is what makes duplicate webhook deliveries safe. Preserve both.

### Payments

```ts
type PaymentMethodId = 'vnpay' | 'bank_transfer' | 'cod' | 'stripe';
```

Availability is region-gated by `PAYMENTS_DOMESTIC` (default `bank_transfer,cod`) and
`PAYMENTS_INTERNATIONAL` (default `stripe`) — see `modules/payment/payment.methods.ts`.

- **Stripe** — PaymentIntent created at checkout, confirmed by webhook `POST /api/webhooks/stripe`.
- **VNPay** — redirect to a signed pay URL; the IPN is retried until it gets `RspCode 00`, so
  `markVnpayPaid` is idempotent by design. Refund API is **disabled by default**
  (`VNPAY_REFUND_ENABLED`); when off, refunds are recorded `pending` for manual handling.
- **COD** — order goes straight to `processing`, cart cleared immediately, no reservation timer.
  Reconciled by admins at `/api/admin/cod`.
- **Bank transfer** — VietQR details from `BANK_ID` / `BANK_ACCOUNT_NO` / `BANK_ACCOUNT_NAME`.

Payments and refunds are recorded in their own ledger tables, separate from `orders`.
Never trust a client-side payment confirmation.

### Cancellations & returns
Customer-initiated requests reviewed by an admin: `/api/orders/:id/cancel`, `/api/orders/:id/returns`;
admin side under `/api/admin/orders/cancellations/*` and `/api/admin/orders/returns/*`
(approve / reject / receive). Customers upload evidence photos via `/api/returns`. Design rationale
lives in `docs/business-analysis/07-cancellation-return-refund-design.md`.

### Shipping
GHN is the domestic carrier. `GHN_MODE` selects `mock | preview | readonly | live`, and creating a
real waybill additionally requires `GHN_ALLOW_WRITE=true` — **write mode costs real money**. A sync
job polls GHN for status as a safety net when webhooks don't arrive. `shipping-method` holds
store-level options; `SHIPPING_FREE_OVER_VND` / `SHIPPING_SUBSIDY_VND` express the fee policy.

### Content, careers, engagement
`article` (Journals — MVP-must), `page` (CMS: terms, policies), `banner`, `collection`, `campaign`,
`tag`, `product-review` (verified-purchase), `wishlist`, `notification` (in-app bell + low-stock
alerts), `job` + `job-application` (public CV upload to Cloudinary, rate-limited),
`recommendation` (co-occurrence engine fed by an event queue), `report` (admin analytics),
`site-setting`.

---

## Background Jobs (BullMQ, `src/lib/`)

Five BullMQ queues, each defining its own `Queue` **and** `Worker` in the same file:
`email-queue` · `reservation-queue` · `ghn-sync-queue` · `recommendation-queue` ·
`return-expiry-queue`.

Alongside them: `chat-bus` (Redis pub/sub fan-out for SSE — publishes are fire-and-forget and must
never break the HTTP request), `order-email` / `chat-email` (message builders), `token-revocation`,
`storage`, `logger`, `audit`, `pricing`.

Anything slow, external or retryable belongs in a queue, not in the request cycle.

---

## AI Features

### Storefront chatbot — `POST /api/chat`
`optionalAuth` + `chatLimiter`. Read-only by construction. It has a small read-only tool set
(e.g. `list_my_orders`). It must never write to the database. Keep the system prompt factually
aligned with the real store — it previously advertised payment methods and a return window the
store does not offer.

### Live chat handoff — `/api/chat/live` (customer) and `/api/admin/inbox` (staff)
Same session IDs as the bot, so a conversation can escalate in place. SSE streams plus Redis pub/sub;
staff presence via heartbeat; out-of-hours messages fall back to email. Guests supported.

### Admin assistant — `POST /api/admin/assistant`
Gated by `adminProtect` + `requireRole('admin', 'super_admin')` + `assistantLimiter`.
Twelve tools in `assistant.tools.ts`: `search_products`, `get_order`, `list_orders`, `list_articles`,
`create_product`, `update_product`, `create_category`, `create_discount`, `create_banner`,
`update_order_status`, `publish_article`, `delete_product`.

Each tool carries a `destructive` flag. Destructive tools pause and emit an SSE `confirm` event; the
pending action is held in Redis with a 10-minute TTL, scoped to the requesting admin, and executed
only via `POST /api/admin/assistant/confirm`. `MAX_TOOL_ROUNDS` bounds the agent loop.

When adding a tool: classify by **financial and customer impact**, not by how hard it is to undo. A
discount code has direct revenue impact even though deleting it is easy.

Models come from `ANTHROPIC_STOREFRONT_MODEL` / `ANTHROPIC_ADMIN_MODEL`; the in-code defaults are
Haiku for cheap testing and must be overridden in production.

---

## Database & Migrations

The project uses a **custom runner** (`scripts/migrate.js`), not `sequelize-cli`. Each migration is a
pair:

- `NNN_name.sql` — the forward DDL
- `NNN_name.js` — exports `up()` (reads and executes the `.sql`) and `down()` (inline DDL)

Applied migrations are tracked in `schema_migrations`. Files are ordered by their numeric prefix, so
**always use the next free number**.

```bash
npm run migrate           # apply pending  (also runs automatically via predev / prestart)
npm run migrate:down      # roll back the most recent
npm run migrate:status    # list applied / pending
npm run seed
```

Write a migration for every schema change. Never use `sync({ force: true })` or `alter: true`
outside a throwaway local database.

---

## Frontend Conventions

- **Route groups:** `(auth)` for credential pages, `(storefront)` for customer pages,
  `admin/(protected)` for the dashboard. Auth gating lives in the group layout, not per page.
- **All API calls go through `lib/api.ts`.** It injects the bearer token and the guest-session
  header, and transparently refreshes an expired admin access token before retrying — which is why
  ad-hoc `fetch()` calls break the session-expiry UX. Never hardcode a base URL.
- **Admin design system** (`components/admin/`, `lib/admin-table.ts`): build new admin screens from
  `PageHeader`, `FormPage`, `DataTable`, `TableToolbar`, `Modal`, `ConfirmDialog`. Never use
  `window.confirm`. `/admin/products` is the reference implementation. Migrating the remaining
  screens onto these primitives is tracked as W-83.
- Server components for data fetching; client components (`*Client.tsx`, `'use client'`) for
  interactivity. SSE consumers use `lib/sse.ts`.
- **Visual style:** warm / artisan — earthy palette, textured surfaces, generous whitespace.
  See `../nike-design-language-declay.md`.

---

## Testing

Backend: **Vitest + supertest, 52 test files.**

```bash
npm test                  # unit
npm run test:watch
npm run test:integration  # vitest.integration.config.ts
```

Money and stock flows have integration coverage — keep it that way when touching
`order.service`, `payment`, or `discount`.

Frontend: **no test framework yet** (tracked as W-45). If you add one, use Vitest + React Testing
Library. Do not introduce Jest.

---

## Environment Variables

All backend env access goes through `src/config/env.ts`. Add new variables there — never read
`process.env` inline in a module.

| Group | Variables |
|---|---|
| Server | `NODE_ENV`, `PORT`, `APP_PUBLIC_URL`, `TRUST_PROXY` |
| Database | `DB_HOST`, `DB_PORT=5431`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` |
| Redis | `REDIS_HOST`, `REDIS_PORT=6378`, `REDIS_PASSWORD`, `REDIS_DB` |
| JWT | `JWT_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ADMIN_SECRET`, `JWT_ADMIN_EXPIRED_IN` |
| OAuth / session | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL`, `SESSION_SECRET`, `FRONTEND_URL` |
| Stripe | `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET` |
| VNPay | `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET`, `VNPAY_PAY_URL`, `VNPAY_RETURN_URL`, `VNPAY_EXPIRE_MINUTES`, `VNPAY_REFUND_ENABLED`, `VNPAY_REFUND_API_URL` |
| Bank / methods | `BANK_ID`, `BANK_ACCOUNT_NO`, `BANK_ACCOUNT_NAME`, `PAYMENTS_DOMESTIC`, `PAYMENTS_INTERNATIONAL` |
| GHN | `GHN_TOKEN`, `GHN_SHOP_ID`, `GHN_BASE_URL`, `GHN_MODE`, `GHN_ALLOW_WRITE`, `GHN_FROM_DISTRICT_ID`, `GHN_FROM_WARD_CODE`, `GHN_SERVICE_TYPE_ID`, `GHN_SYNC_ENABLED`, `GHN_SYNC_INTERVAL_MS`, `GHN_SYNC_BATCH_SIZE`, `GHN_SHOP_NAME`, `GHN_SHOP_PHONE`, `GHN_SHOP_ADDRESS`, `SHIPPING_FREE_OVER_VND`, `SHIPPING_SUBSIDY_VND` |
| Easyship | `EASYSHIP_API_KEY`, `EASYSHIP_WEBHOOK_SECRET`, `EASYSHIP_BASE_URL`, `EASYSHIP_SANDBOX`, `EASYSHIP_INCOTERM` |
| Storage | `CLOUDINARY_URL` **or** `CLOUDINARY_CLOUD_NAME` + `CLOUDINARY_API_KEY` + `CLOUDINARY_API_SECRET` |
| Email | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` |
| AI | `ANTHROPIC_API_KEY`, `ANTHROPIC_STOREFRONT_MODEL`, `ANTHROPIC_ADMIN_MODEL` |
| Ops | `RESERVATION_TTL_MS`, `LOW_STOCK_THRESHOLD`, `RATE_LIMIT_AUTH_MAX`, `RATE_LIMIT_CHAT_MAX`, `RATE_LIMIT_ASSISTANT_MAX`, `RATE_LIMIT_UPLOAD_MAX` |

Frontend (`web-fe/.env.local`): `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`.

---

## Useful Commands

```bash
# Backend
npm run dev / build / start
npm run migrate | migrate:down | migrate:status | seed
npm test | test:watch | test:integration
npm run ghn:check | ghn:probe | ghn:sync | ghn:webhook-test    # GHN diagnostics
npm run vnpay:diagnose | address:check

# Frontend
npm run dev / build / start / lint

# Infra
docker-compose up -d | down
stripe listen --forward-to localhost:3001/api/webhooks/stripe
```

---

## Debugging

| Symptom | Cause | Fix |
|---|---|---|
| DB won't connect | wrong port | `DB_PORT=5431`, check `docker ps` |
| Redis errors | wrong port | `REDIS_PORT=6378` |
| 401 on a valid customer token | wrong secret name | it's `JWT_SECRET`, not `JWT_ACCESS_SECRET` |
| Admin logged out mid-session | refresh path bypassed | admin refresh is handled inside `lib/api.ts` — don't bypass it with raw `fetch` |
| A list endpoint returns the wrong shape | cache key ignores the query string | use `keyWithQuery(base, params)` |
| Stripe webhook signature invalid | body was parsed | the `/api/webhooks` mount must stay above `express.json()` |
| Stripe webhook never fires locally | no tunnel | `stripe listen --forward-to localhost:3001/api/webhooks/stripe` |
| VNPay IPN loops | handler not returning `RspCode 00` | it retries until it does; keep settlement idempotent |
| GHN 404 on every call | trailing slash in `GHN_BASE_URL` | `env.ts` strips it — don't bypass `config` |
| GHN always reports `delivered` in dev | mock mode | expected; `GHN_MODE=mock` fakes status |
| Order stock decremented twice | a settlement path decrementing again | stock is reserved at creation only |
| Google OAuth fails | redirect mismatch | `GOOGLE_CALLBACK_URL` must match the Cloud Console entry exactly |

---

## What Not to Do

- Don't put business logic in controllers, or Express types in services.
- Don't call `res.json()` directly — use `sendSuccess` / `sendError` with the correct arg order.
- Don't construct `AppError` positionally — it takes an options object.
- Don't read `process.env` outside `src/config/env.ts`.
- Don't use `authMiddleware` / `cacheMiddleware(ttl)` — those names don't exist. It's `routeProtect`
  and `cache({ ttl })`.
- Don't add an admin write route without `requireRole`.
- Don't add a Claude-backed or public-upload endpoint without a rate limiter.
- Don't put price or stock on `Product` — they live on `ProductVariant`.
- Don't recompute prices in the frontend; consume `effectivePrice` / `source` from the API.
- Don't decrement stock at payment time — it's already reserved at order creation.
- Don't let the storefront chatbot write to the database.
- Don't write a `keyGenerator` that ignores the query string.
- Don't set `GHN_ALLOW_WRITE=true` casually — it creates real, billable waybills.
- Don't use `sync({ force: true })` / `alter: true`, or `sequelize-cli` for migrations.
- Don't use `window.confirm` in admin UI — use `ConfirmDialog`.
- Don't add features or abstractions beyond what the current task requires.

---

## Known Open Items

Current status is tracked in `docs/business-analysis/05-implementation-workplan.md` (W-IDs) and
`04-feature-backlog-roadmap-gap-analysis.md`. As of 2026-08-09 the notable open ones are: W-83
(17 admin screens not yet on the shared table/form primitives), W-45 (no frontend test framework),
W-44 (campaigns not yet surfaced to customers), and the P2 backlog. Check those documents before
assuming a feature is missing — they are kept current, and they are the authority on *status*, while
this file is the authority on *how the code works*.
