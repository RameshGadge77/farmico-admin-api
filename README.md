# farmico-admin-api

The backend API for **Farmico**, a B2B marketplace for agricultural commodities. Every Farmico client talks to this service: the mobile app (Farmico World), the website, the admin panel and the share-link site.

It handles accounts and KYC, licences, the product catalogue, warehouses and receipts, seller listings, an exchange-style order book with a matching engine, deal rooms, brokers, dispatch, a funds ledger, notifications, and AI quality grading.

| | |
|---|---|
| Live URL | `https://api.farmico.com` (also served as `api-farmico.blokminers.io`, the old vendor's domain) |
| Runs on | EC2 server 1 (`farmico-markets-redeploy`, ap-southeast-1), PM2 under the `ubuntu` user, port `5000`, behind nginx + Certbot SSL |
| Stack | NestJS 10 · Node 18 · TypeScript · MongoDB (Mongoose) · Redis (ioredis) · socket.io |
| Package manager | pnpm 9 |
| Database | MongoDB Atlas |

---

## Contents
- [Architecture](#architecture)
- [Modules](#modules)
- [Business flow](#business-flow)
- [Roles and authentication](#roles-and-authentication)
- [Realtime and background jobs](#realtime-and-background-jobs)
- [Environment variables](#environment-variables)
- [Run locally](#run-locally)
- [Build and deploy](#build-and-deploy)
- [Project structure](#project-structure)
- [Documentation in this repo](#documentation-in-this-repo)
- [Known issues](#known-issues)
- [Related repos](#related-repos)

---

## Architecture

```
Mobile app (Expo) ─┐
farmico-website ───┼──► farmico-admin-api ──► MongoDB Atlas (data)
Admin panel ───────┤          │            ──► Redis (order book, notification queue)
farmico-app-share ─┘          │            ──► AWS S3 (uploads)
                              │            ──► MSG91 (SMS OTP) · Titan SMTP (email)
                              │            ──► Instaveritas (KYC)
                              │            ──► Mistral AI (image quality grading)
                              │            ──► Expo push · Meta WhatsApp Cloud API
                              └──► socket.io: /orderbook and /price namespaces
```

## Modules

All modules are in `src/`.

| Area | Module(s) | What it does |
|---|---|---|
| Accounts | `users`, `auth`, `user-addresses` | App signup and login (OTP by SMS or email, Google, Apple, password), profiles, address book, account deletion. `auth` is the separate email + password login for admin-panel staff. |
| KYC | `verification` | Aadhaar, PAN and GST checks through Instaveritas. |
| Licences | `licenses` | Basic, premium, enterprise and broker tiers, upgrades, renewals, expiry, admin grants. A licence is what makes a user a buyer, seller or broker. |
| Catalogue | `products`, `product-attributes` | Commodities → products → SKUs. Packaging, quality and category attributes. Bulk CSV upload and product media. |
| Warehouses | `storage`, `receipts` | Storage units and cold stores. Warehouse intake receipts that SKUs and listings are created from. |
| Listings | `products` (product-listings) | Staged listing creation, media upload, lot metrics (seller-declared vs Farmico-verified vs AI-verified), admin approve/reject, ban, seller dashboards. |
| AI grading | `benchmark-suite` | Grades listing photos against benchmarks with Mistral's `pixtral-large-latest` and issues quality certificates. |
| Trading | `orderbook`, `watchlist` | BUY/SELL, LIMIT/MARKET orders, price-time matching in Redis, trades, market stats, last-trade price, marketplace search and facets, buyer/seller dashboards. |
| After the trade | `deal-room`, `broker`, `order-status` | A deal room per matched trade (checklist, messages, documents, broker commission); broker profiles, queues and ratings; admin review pipeline per trade. |
| Logistics | `atomic-orders`, `dispatch` | One record per trade, grouped by warehouse, then shipments (`pending → dispatched → delivered / cancelled`). |
| Money | `funds`, `transactions` | Trading-limit ledger (approved, available, reserved, spent), fund requests, lead forms, activity ledger and analytics. |
| Messaging | `notifications`, `integrations` | In-app, Expo push, email and SMS through a Redis queue. WhatsApp Business inbox for admins (Meta Cloud API). |
| Other | `support`, `share-links`, `app-config`, `dashboard`, `load-testing` | Support tickets; short product share codes; forced mobile-app updates; admin summary counts; synthetic load-test users. |
| Shared | `common`, `schemas`, `s3` | Guards, roles, pagination; KYC/OTP/watchlist schemas; S3 upload helper. |

### Main API groups

| Prefix | Purpose |
|---|---|
| `/users/*` | Signup, OTP, login, Google/Apple auth, profile, onboarding status, admin user management, bulk upload |
| `/auth/*` | Admin-panel login and admin account management |
| `/verification/*` | Aadhaar, PAN, GST |
| `/licenses/*` | Purchase, upgrade, renew, admin grant |
| `/commodities`, `/products/*`, `/product-attributes/*` | Catalogue |
| `/storage-units/*`, `/receipts/*` | Warehouses and receipts |
| `/product-listings/*` | Listing lifecycle, approval, media, seller views, marketplace |
| `/benchmark-suite/*` | AI grading, inspections, certificates |
| `/orders/*`, `/marketplace` | Orders, order book, trades, stats, dashboards |
| `/deal-rooms/*`, `/deal-rooms-admin` | Deal rooms |
| `/broker/*`, `/broker/operations/*` | Broker profile, deals, commission, ratings |
| `/order-status/*`, `/atomic-orders/*`, `/dispatch/*` | Post-trade review and logistics |
| `/funds/*`, `/transactions/*` | Funds ledger and activity |
| `/notifications/*`, `/devices/*` | Notifications and push-token registration |
| `/integrations/*`, `/webhooks/whatsapp` | WhatsApp |
| `/support/*`, `/share-links/*`, `/app/*`, `/dashboard/summary` | Support, share codes, app versions, admin counts |

Postman collections are in `postman/`, and `.http` examples are in `docs/`.

## Business flow

1. **Sign up**: OTP, Google or Apple login, then profile and business details.
2. **KYC**: Aadhaar, PAN and GST checks; an admin approves the user.
3. **Licence**: the user picks a buyer, seller or broker licence (a broker licence also creates a broker profile).
4. **Goods in a warehouse**: an admin records a warehouse receipt; SKUs are created from it.
5. **Listing**: the seller lists a lot from a receipt (`from-receipt`) or from an outside cold store (`stage1-external`) and uploads media. An AI quality grade is optional.
6. **Admin approval**: the admin enters Farmico-verified lot values (moisture, broken %, etc.) and approves. Seller inventory and an active SKU go live.
7. **Funds**: the buyer requests funds and an admin credits a trading limit.
8. **Order matching**: sellers place SELL orders and buyers place BUY orders, which reserve funds. Either side can assign a broker, who has 30 minutes to accept. On a match the engine creates a Trade, spends the buyer's funds, creates a DealRoom, an AtomicOrder and an OrderStatusFlow, notifies both sides and broadcasts over websockets.
9. **Deal room**: introductions, payment terms, quality, payment received, delivery, goods received, completed. Payment for the goods happens off-platform and is ticked here.
10. **Dispatch**: an admin reviews the trade and dispatches from the warehouse, or the buyer dispatches to their default address or keeps the goods stored. Then delivered.

## Roles and authentication

- **Two account collections** share one JWT secret, and tokens last 30 days.
  - `Admin` (`src/auth/admin.schema.ts`): roles `admin` and `superadmin`.
  - `User` (`src/users/user.schema.ts`): app users.
- Buyer, seller and broker are **not** account roles. They come from the user's active licence.
- `JwtAuthGuard` accepts admin and user tokens; `JwtUserAuthGuard` accepts user tokens only. Admin-only routes add `RolesGuard` + `@Roles(...)`.
- **There is no global guard.** A route without its own `@UseGuards` is public.

## Realtime and background jobs

- **socket.io**
  - `/orderbook` namespace: order book, trades, last-trade price and market stats.
  - `/price` namespace: per-SKU price updates.
- **Broker auto-reject sweep**: runs every 60 s by default and rejects broker assignments not accepted within 30 minutes. Toggle with `BROKER_ASSIGNMENT_AUTO_REJECT_CRON_ENABLED`.
- **Notification worker**: a Redis queue with retries and a dead-letter list. Toggle with `NOTIFICATIONS_WORKER_ENABLED`.

## Environment variables

Copy `.env.example` to `.env` and fill in the values. **Never commit `.env`.**

| Variable | Purpose |
|---|---|
| `PORT` | HTTP port (production uses `5000`) |
| `NODE_ENV` | `development` / `production` |
| `MONGODB_URI` | MongoDB Atlas connection string |
| `DNS_SERVERS` | DNS servers used to resolve the Atlas SRV record |
| `REDIS_HOST`, `REDIS_PORT` | Redis (defaults to `localhost:6379`) |
| `JWT_SECRET` | Signs all access tokens |
| `API_URL` | Public base URL of this API |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`, `AWS_S3_BUCKET` | File uploads to S3 |
| `EMAIL_USER`, `EMAIL_PASS` | SMTP (Titan) for email OTP and notifications |
| `SUPPORT_EMAIL`, `SUPPORT_PHONE` | Shown by `GET /support/contact` |
| `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`, `MSG91_SENDER_ID`, `MSG91_ROUTE` | SMS OTP |
| `TWILIO_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE` | Twilio (installed but not currently used) |
| `VERIFICATION_API_TOKEN`, `VERIFICATION_API_SECRET` | Instaveritas KYC |
| `MISTRAL_API_KEY`, `MISTRAL_MODEL` | AI quality grading |
| `APP_IOS_BUNDLE_ID`, `APP_IOS_APP_STORE_ID`, `APP_IOS_STORE_URL`, `APP_IOS_TESTFLIGHT_URL`, `APP_ANDROID_PACKAGE`, `APP_ANDROID_STORE_URL` | Mobile app identifiers and store links (version check) |
| `APP_STORE_CONNECT_ISSUER_ID`, `APP_STORE_CONNECT_KEY_ID`, `APP_STORE_CONNECT_PRIVATE_KEY`, `APP_STORE_CONNECT_APP_ID` | Reads the latest iOS build/version |
| `META_MOCK_MODE`, `WHATSAPP_PROVIDER`, `META_APP_ID`, `META_APP_SECRET`, `META_REDIRECT_URI`, `META_GRAPH_API_VERSION`, `META_ACCESS_TOKEN`, `META_WEBHOOK_VERIFY_TOKEN`, `META_TOKEN_ENCRYPTION_KEY` | Meta app / WhatsApp connection |
| `WHATSAPP_API_VERSION`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `WHATSAPP_WEBHOOK_SIGNATURE_VALIDATION` | WhatsApp Cloud API |
| `BROKER_AUTO_REJECT_TIME`, `BROKER_ASSIGNMENT_AUTO_REJECT_CRON_ENABLED`, `BROKER_ASSIGNMENT_AUTO_REJECT_SWEEP_MS`, `BROKER_ASSIGNMENT_AUTO_REJECT_SWEEP_SECONDS` | Broker auto-reject timing |
| `NOTIFICATIONS_WORKER_ENABLED` | Turns the notification queue worker on or off |
| `ENABLE_LOAD_TESTING` | Enables the `/load-testing` module. **Keep `false` in production.** |

## Run locally

Requirements: Node 18+, pnpm, Redis, and access to a MongoDB database.

```bash
corepack enable                      # provides pnpm
pnpm install
docker run -d --name redis -p 6379:6379 redis:7   # local Redis
cp .env.example .env                 # then fill in values
pnpm start:dev                       # http://localhost:5000 with watch mode
```

Other scripts:

| Script | What it does |
|---|---|
| `pnpm build` | Compile to `dist/` |
| `pnpm start` / `pnpm start:prod` | Run `dist/src/main.js` (512 MB heap cap) |
| `pnpm test` / `pnpm test:e2e` | Jest unit / e2e tests |
| `pnpm lint` / `pnpm format` | ESLint / Prettier |

## Build and deploy

Current production setup on server 1:

```bash
cd /home/ubuntu/farmico-admin-api
git pull
pnpm install
pnpm build
pm2 restart <process-name>   # PM2 runs under the ubuntu user: `sudo -u ubuntu pm2 list`
```

nginx proxies `api.farmico.com` → `http://localhost:5000`. SSL is managed by Certbot. Redis runs locally on the same server.

## Project structure

```
src/
  main.ts, app.module.ts     bootstrap, CORS, module wiring
  <module>/                  controller · service · dto · schema per feature
  common/                    guards, roles, pagination
  schemas/                   shared KYC / OTP / watchlist schemas
  scripts/                   one-off migrations
docs/                        feature write-ups and .http examples
postman/                     broker / deal-room Postman collections
scripts/                     address migration scripts
test/                        e2e test setup
sample-*-bulk-upload.csv     templates for bulk user/product upload
```

## Documentation in this repo

`docs/` covers:
- transactions: system, analytics, filters, backfill
- the SKU / receipt refactor and two-stage listing approval
- media upload and product categories
- storage-unit API examples
- websocket integration and REST → websocket migration
- notifications frontend integration and WhatsApp integration
- a manual test-case list

Some files predate later code changes.

## Known issues

Found during the November 2026 handover review. Fix these before adding features.

**Security (critical)**
- Debug routes under `/orders/debug/*` (including `nuke-everything`, `clean-mongodb`, `flush-redis-all`, `force-match`, `emergency-stop-matching`) have **no auth guard** (`src/orderbook/orderbook.controller.ts`).
- `POST /auth/superadmin` has its guard commented out (`src/auth/auth.controller.ts:28`).
- OTPs are returned in API responses (`src/users/users.service.ts`, "remove in production"). `verify-otp` compares client-supplied values. `login` / `sign-up` issue tokens from an email or phone alone.
- `google-auth` / `apple-auth` trust client-sent identity without verifying a provider token. `reset-password` needs no proof of identity.
- Unguarded routes: `/dispatch` CRUD, all `/storage-units`, all `/benchmark-suite`, `POST /receipts`, `POST /transactions/backfill`, `POST /users/test-email`, `POST /users/test-otp`.
- `GET /users` and `GET /users/:id` accept any logged-in app user.
- The email password, Mistral key, bearer tokens and OTPs are written to logs.
- CORS allows every origin with credentials.

**Functional**
- Aadhaar and GST verification return mocked data; GST overwrites the user's company name and address. PAN calls Instaveritas' `/dev` endpoint.
- Licences activate with a client-chosen price and no payment. `LicenseGuard` is defined but never applied.
- There's no payment gateway (funds are a ledger only) and no invoicing.
- The matching engine has no database transactions; a failure while charging funds is only logged.
- WhatsApp defaults to mock mode. Twilio is configured but unused.
- `Procfile` points to `dist/main.js`, but the build outputs `dist/src/main.js`.
- Automated test coverage is minimal.

**External dependencies held by the previous vendor**: the MongoDB Atlas account, and the S3 bucket `salusglobalclubbucket`, which is **not** in Farmico's AWS account.

## Related repos

| Repo | Role |
|---|---|
| [Farmico-admin-revamp](https://github.com/RameshGadge77/Farmico-admin-revamp) | Admin panel |
| [farmico-website](https://github.com/RameshGadge77/farmico-website) | Public website (`app.farmico.com`) |
| [farmico-app-share](https://github.com/RameshGadge77/farmico-app-share) | Share links / deep links (`app.farmico.world`) |
| [farmico-privacy](https://github.com/RameshGadge77/farmico-privacy) | Privacy, support and account-deletion pages |
| Mobile app (Expo, "FarmicoX-Expo") | **Not handed over yet** |

### Branches
- `main` is the code that was live on the server at handover (formerly `role&deleteion`).
- `legacy-main` is the previous vendor's old `main`, from October 2025.
- The other branches are the previous vendor's feature branches, kept for reference.
