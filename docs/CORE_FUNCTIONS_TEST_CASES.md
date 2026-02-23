# Farmico Admin API - Core Function Test Cases

## 1. Scope
This document defines manual/API test cases for core platform functions in `farmico-admin-api`.

Core areas covered:
- Authentication and authorization
- User onboarding and profile lifecycle
- Verification, licenses, and addresses
- Products, receipts, and product listings
- Marketplace, watchlist, and orderbook trading
- Funds, order status, atomic orders, and dispatch
- Transactions, analytics, storage, and dashboard
- Validation, access control, and error handling

## 2. Environment and Preconditions
- API is running and reachable.
- MongoDB and Redis are connected.
- Test accounts exist:
  - `super_admin`
  - `admin`
  - `seller_user` (approved)
  - `buyer_user` (approved)
  - `pending_user` (not approved)
- JWT tokens are available for each persona.
- Seed data exists for at least one product, commodity, attribute set, and storage unit.

## 3. Core Test Cases

| ID | Module | Test Case | Preconditions | Steps | Expected Result |
|---|---|---|---|---|---|
| AUTH-01 | Auth | Admin login success | Admin account exists | Call `POST /auth/login` with valid credentials | `200`, token returned, role claims present |
| AUTH-02 | Auth | Admin login failure | Admin account exists | Call `POST /auth/login` with invalid password | `401`/error, no token |
| AUTH-03 | Auth | Super admin creates admin | Super admin token | Call `POST /auth/admin` with valid payload | `201`/success, admin persisted |
| AUTH-04 | Auth | Non-superadmin cannot create admin | Admin token | Call `POST /auth/admin` | `403` forbidden |
| AUTH-05 | Auth | Logout endpoint guarded | No token | Call `POST /auth/logout` without token | `401` unauthorized |
| USER-01 | Users | Public sign-up success | Unique email/phone | Call `POST /users/sign-up` | User created in pending/expected initial state |
| USER-02 | Users | User login success | Existing user credentials | Call `POST /users/login` | JWT returned for user guard flows |
| USER-03 | Users | Register with KYC docs | Valid files and payload | Call `POST /users/register` multipart with PDFs/images | User created; document URLs saved |
| USER-04 | Users | Reject invalid document type | Invalid file type (`.exe`) | Call `POST /users/register` with bad MIME | `400` with file validation message |
| USER-05 | Users | Send OTP (email/phone) | Reachable provider mock/live | Call `POST /users/send-otp` | OTP flow response returned |
| USER-06 | Users | Verify OTP failure path | Incorrect OTP provided | Call `POST /users/verify-otp` with wrong OTP | Verification denied |
| USER-07 | Users | Admin approves pending user | Pending user exists, admin token | Call `PUT /users/:id/approve` | User status becomes approved |
| USER-08 | Users | User profile update (self) | User token | Call `PUT /users/update-info` | Profile fields updated for authenticated user |
| USER-09 | Users | Upload profile picture | User token + valid image | Call `POST /users/me/profile-picture` | Image uploaded; URL saved |
| USER-10 | Users | Approval-only endpoints block pending user | Pending user token | Call `/users/me/*` business endpoints | Access denied or expected pending-state response |
| VERIFY-01 | Verification | Aadhaar verification endpoint works | Valid payload | Call `POST /verification/aadhaar` | Verification response structure valid |
| VERIFY-02 | Verification | PAN verification endpoint works | Valid payload | Call `POST /verification/pan` | Verification response structure valid |
| VERIFY-03 | Verification | GST verification endpoint works | Valid payload | Call `POST /verification/gst` | Verification response structure valid |
| LIC-01 | Licenses | Create license | Admin/super admin token | Call `POST /licenses` | License saved and retrievable |
| LIC-02 | Licenses | Upgrade license | Valid owner + upgrade payload | Call `POST /licenses/upgrade` | Active license tier reflects upgrade |
| LIC-03 | Licenses | User gets active license | User token | Call `GET /licenses/active` or `GET /licenses/my-licenses` | Active license shown for authenticated user |
| ATTR-01 | Product Attributes | Create attribute | Admin token | Call `POST /product-attributes` | Attribute created |
| ATTR-02 | Product Attributes | Filter by categories/quality/packaging | Seed attributes exist | Call `GET /product-attributes/categories`, `/quality`, `/packaging` | Correct grouped responses |
| PROD-01 | Products | Create product | Admin token + valid payload | Call `POST /products` | Product created |
| PROD-02 | Products | Product listing/search works | Products exist | Call `GET /products` with query filters | Paginated and filtered response correct |
| PROD-03 | Products | Upload product media | Product exists | Call `POST /products/:id/media/images` (or videos/docs) | Media URL added to product |
| RCPT-01 | Receipts | Create receipt | Seller/admin token + items | Call `POST /receipts` | Receipt created with items |
| RCPT-02 | Receipts | Add/update/delete receipt item | Receipt exists | Call `POST/PUT/DELETE /receipts/:id/items...` | Items reflect exact mutation |
| LIST-01 | Product Listings | Create listing from receipt | Receipt with available quantity | Call `POST /product-listings/from-receipt` | Listing created with `receiptId` and generated `skuId` |
| LIST-02 | Product Listings | Approve listing stage 1 | Pending listing + admin token | Call `POST /product-listings/stage1/:id/approve` | Listing status advances to next stage |
| LIST-03 | Product Listings | Upload listing media stage 2 | Stage 1 approved listing | Call `POST /product-listings/stage2/:id/upload-media` | Media attached to listing |
| LIST-04 | Product Listings | Approve listing stage 2 | Stage 2 ready listing + admin token | Call `POST /product-listings/stage2-admin/:id/approve` | Listing becomes tradable/listed |
| LIST-05 | Product Listings | Reject listing path | Pending listing + admin token | Call reject endpoints | Rejection reason/status persisted |
| LIST-06 | Product Listings | Listed quantity tracking | Existing listing | Call `PATCH /product-listings/:id/update-listed-quantity` | `listedQuantity` updates and constraints enforced |
| LIST-07 | Product Listings | Mark fully listed | Listing sold out | Call `POST /product-listings/:id/mark-fully-listed` | `fullyListed=true`; receipt status updated when applicable |
| MKT-01 | Marketplace | Marketplace list endpoint | Tradable listings exist | Call `GET /marketplace` | Tradable catalog response returned |
| WTL-01 | Watchlist | Add/remove watchlist item | User token + product ID | Call `POST /watchlist/add`, then `POST /watchlist/remove` | Item appears then disappears from watchlist |
| ORD-01 | Orderbook | Place valid order | Buyer/seller tokens, tradable symbol | Call `POST /orders` | Order accepted and stored |
| ORD-02 | Orderbook | Invalid order rejected | Bad quantity/price | Call `POST /orders` invalid payload | `400` with validation error |
| ORD-03 | Orderbook | Matching creates trades | Opposite orders available | Place compatible buy/sell orders | Trade created; order states updated |
| ORD-04 | Orderbook | User order retrieval | Existing orders | Call `GET /orders/my` or role views | Correct subset returned for actor |
| ORD-05 | Orderbook | Last trade price by SKU works | Trades exist for listing `skuId` | Call `GET /orders/last-trade-price/:skuId` | Latest trade price returned |
| FUND-01 | Funds | Set/approve funds by admin | Admin token | Call `PUT /funds/set` or `POST /funds/approve` | User fund balance/limit updated |
| FUND-02 | Funds | User can view own balance | User token | Call `GET /funds/my/balance` | Correct balance visible |
| FUND-03 | Funds | Insufficient balance blocks decrease/order | Low-balance user | Trigger decrease/order flow | Rejected with business error |
| FUND-04 | Funds | Fund request lifecycle | User + admin tokens | `POST /funds/request` then `POST /funds/requests/process` | Request moves pending -> approved/rejected correctly |
| OSTS-01 | Order Status | Admin approval flow | Trade/order status record exists | Call `POST /order-status/:id/approve` | Status transitions to approved state |
| OSTS-02 | Order Status | Admin rejection flow | Trade/order status record exists | Call `POST /order-status/:id/reject` | Status transitions to rejected state |
| OSTS-03 | Order Status | History endpoint auditability | Status changed multiple times | Call `GET /order-status/:id/history` | Transition history is complete and ordered |
| AORD-01 | Atomic Orders | Grouped-by-location retrieval | Atomic orders exist | Call `GET /atomic-orders/admin/grouped-by-location` | Grouped structure matches data |
| AORD-02 | Atomic Orders | Mark ready for dispatch | Eligible atomic orders exist | Call `POST /atomic-orders/admin/mark-ready-for-dispatch` | Atomic order state updated |
| DSP-01 | Dispatch | Create dispatch from atomic orders | Ready atomic orders exist | Call `POST /dispatch/create-from-atomic-orders` | Dispatch created and linked correctly |
| DSP-02 | Dispatch | Mark orders ready via dispatch | Dispatch + orders exist | Call `POST /dispatch/mark-orders-ready` | Associated orders move to ready state |
| TXN-01 | Transactions | Create transaction | Valid trade/order context | Call `POST /transactions` | Transaction persisted |
| TXN-02 | Transactions | Seller analytics endpoint | Seller token with history | Call `GET /transactions/seller/analytics` | Aggregated metrics returned |
| TXN-03 | Transactions | Buyer analytics endpoint | Buyer token with history | Call `GET /transactions/buyer/analytics` | Aggregated metrics returned |
| TXN-04 | Transactions | Backfill endpoint safety | Existing historical data | Call `POST /transactions/backfill` in non-prod test env | No duplicates; expected created/updated counts |
| STG-01 | Storage Units | Create storage unit | Admin token | Call `POST /storage-units` | Storage unit created |
| STG-02 | Storage Units | Assign/remove SKU to unit | Storage + SKU exist | Call `POST /storage-units/:id/skus` then `DELETE .../:skuId` | SKU mapping added then removed |
| STG-03 | Storage Units | Utilization stats correctness | Known capacity/inventory | Call `GET /storage-units/:id/utilization` | Computed percentages are accurate |
| ADR-01 | User Addresses | Add and fetch my addresses | User token | `POST /user-addresses`, then `GET /user-addresses/me` | Address appears for owner |
| ADR-02 | User Addresses | Set default address | Multiple addresses exist | Call `PATCH /user-addresses/:id/default` | Exactly one default address remains |
| DSH-01 | Dashboard | Summary endpoint returns key metrics | Seed data exists | Call `GET /dashboard/summary` | Response includes expected KPI fields |
| SEC-01 | Security | Role guard enforcement | User token without admin role | Access admin-only endpoint | `403` forbidden |
| SEC-02 | Security | JWT guard enforcement | Missing/invalid token | Access protected endpoint | `401` unauthorized |
| SEC-03 | Validation | DTO whitelist/forbid check | Any protected endpoint | Send unknown extra fields | `400` due to `forbidNonWhitelisted=true` |
| SEC-04 | Validation | Invalid ObjectId handling | Endpoint with `:id` param | Pass malformed id | Controlled error, no server crash |

## 4. Regression Focus (High Risk)
- SKU/receipt/listing linkage integrity after listing updates.
- Trade matching consistency across MongoDB and Redis-backed orderbook state.
- Funds deduction/approval race conditions with concurrent orders.
- Order-status transitions and dispatch creation side effects.
- Role-guard boundaries between user, admin, and super-admin endpoints.

## 5. Suggested Execution Order
1. Auth and roles (`AUTH-*`, `SEC-*`).
2. User onboarding + verification + licenses (`USER-*`, `VERIFY-*`, `LIC-*`, `ADR-*`).
3. Product setup and listing pipeline (`ATTR-*`, `PROD-*`, `RCPT-*`, `LIST-*`, `STG-*`).
4. Trading and post-trade operations (`MKT-*`, `WTL-*`, `ORD-*`, `FUND-*`, `OSTS-*`, `AORD-*`, `DSP-*`, `TXN-*`).
5. Dashboard and final regression (`DSH-*` + full smoke rerun of critical happy paths).

## 6. Exit Criteria
- All high-priority happy-path cases pass.
- No Sev-1/Sev-2 defects open in trading, funds, order-status, or auth.
- Regression checks complete for SKU/receipt/listing and transaction analytics endpoints.
