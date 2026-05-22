# Farmico Broker Flow — Postman

## Import

1. Postman → **Import**
2. Import:
   - `Farmico_Broker_DealRoom_All_APIs.postman_collection.json` — all current broker + deal-room APIs and scenarios
   - `Farmico_Broker_Flow.postman_collection.json`
   - `Farmico_Broker_Flow_Local.postman_environment.json` (optional)
3. Select environment **Farmico Broker Flow — Local**

## Users (five logins)

| Role | Variables | Notes |
|------|-----------|--------|
| Seller | `sellerEmail` / `sellerPassword` | Places sell orders |
| Buyer | `buyerEmail` / `buyerPassword` | Places buy orders |
| **Seller-side broker** | `sellerBrokerEmail` / `sellerBrokerPassword` | Must have active broker license; **different user** from buyer broker |
| **Buyer-side broker** | `buyerBrokerEmail` / `buyerBrokerPassword` | Must have active broker license |

Run **0. Auth — all users** — saves `sellerBrokerUserId`, `buyerBrokerUserId`, and tokens.

Also set: `productId`, `productListingId`, `deliveryAddressId` (for buy orders if required).

## Scenarios (folder **Scenarios - run one folder from top to bottom**)

All scenarios in `Farmico_Broker_Flow.postman_collection.json` are order-first. They stop matching, place BUY/SELL orders, assign broker(s) where required, enable matching, force match, then continue into deal-room testing.

| Folder | Broker setup | Notes |
|--------|--------------|-------|
| **Scenario 1 - Both seller and buyer have broker** | Seller order has seller broker; buyer order has buyer broker | Full broker accept, checklist, delivery, both commission payments |
| **Scenario 2 - Seller has broker** | Seller order has seller broker | Seller-side broker accept/checklist/payment |
| **Scenario 3 - Buyer has broker** | Buyer order has buyer broker | Buyer-side broker accept/checklist/payment |
| **Scenario 4 - No one has broker** | No broker assignment | Direct checklist; buyer delivery completes deal |

## Broker lifecycle

1. Order match → deal room created; brokers stored as **invited** (`invitedBuyerBrokerId` / `invitedSellerBrokerId`).
2. Broker **accept** → `buyerBrokerId` / `sellerBrokerId` set; commission trigger `deal_ongoing`.
3. Broker commission `ratePercent` is taken from broker profile `defaultCommissionRatePercent`.
4. Buyer marking `delivery_confirmed` as `done`, or buyer/seller marking `deal_completed` as `done`, completes the deal.
5. Broker completes **their side** checklist → buyer/seller can mark commission paid.
6. Trigger becomes `deal_completed` for that broker when checklist + payment are done (per side).

## API quick reference

- `GET /broker/operations/overview`
- `GET /broker/operations/assigned-deals?filter=pending_acceptance|active|matched`
- `GET /broker/operations/deal-history`
- `GET /broker/operations/commission`
- `GET /broker/operations/alerts`
- `GET /broker/operations/deals/:dealRoomId`
- `POST /broker/operations/deals/:dealRoomId/accept|reject`
- `PATCH /broker/operations/deals/:dealRoomId/checklist/:itemKey`
- `PATCH /deal-rooms/:id/checklist/:itemKey` (buyer/seller party items)
- `PATCH /deal-rooms/:id/commission/payment` — body `{ "side": "buyer_broker"|"seller_broker", "paymentStatus": "paid"|"pending"|"manual_approval" }`
- `GET /deal-rooms/buyer` | `seller` | `broker`
- `PATCH /orders/:orderId/assign-broker` — body `{ "brokerId": "<userId>" }`

## Commission triggers

`pending_acceptance` → `deal_ongoing` → `deal_completed` (or `manual_approval`)
