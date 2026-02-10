# Transaction Backfill API

## Overview

The backfill API allows administrators to migrate all existing data (product listings, orders, and fund requests) into the transaction table. This is useful for populating historical transaction data that was created before the transaction system was implemented.

## Endpoint

**POST** `/transactions/backfill`

**Authentication:** Required (Admin or Super Admin only)

**Description:** Scans all existing product listings, orders, and approved fund requests in the database and creates corresponding transaction records. Automatically skips any data that already has a transaction record.

---

## Request

### Headers
```
Authorization: Bearer <admin-token>
Content-Type: application/json
```

### Body
No request body required.

### Example Request
```bash
curl -X POST "http://localhost:3000/transactions/backfill" \
  -H "Authorization: Bearer YOUR_ADMIN_TOKEN"
```

---

## Response

### Success Response (200 OK)

```json
{
  "message": "Backfill completed successfully",
  "results": {
    "productListings": {
      "processed": 150,
      "created": 145,
      "skipped": 5,
      "errors": 0
    },
    "orders": {
      "processed": 500,
      "created": 480,
      "skipped": 20,
      "errors": 0
    },
    "fundRequests": {
      "processed": 75,
      "created": 70,
      "skipped": 5,
      "errors": 0
    },
    "totalCreated": 695
  }
}
```

### Response Fields

**productListings:**
- `processed` - Total number of product listings found
- `created` - Number of new transactions created
- `skipped` - Number of listings that already had transactions
- `errors` - Number of errors encountered

**orders:**
- `processed` - Total number of orders found
- `created` - Number of new transactions created
- `skipped` - Number of orders that already had transactions
- `errors` - Number of errors encountered

**fundRequests:**
- `processed` - Total number of approved fund requests found
- `created` - Number of new transactions created
- `skipped` - Number of fund requests that already had transactions
- `errors` - Number of errors encountered

**totalCreated:** Total number of transaction records created across all categories

---

## What Gets Backfilled

### 1. Product Listings → COMMODITY_LISTING Transactions

**Source:** All records in `ProductListing` collection

**Creates:**
- Transaction type: `COMMODITY_LISTING`
- User role: `SELLER`
- Includes: Product ID, Listing ID, quantity, seller info
- Amount: 0 (listings don't have prices)
- Status: `COMPLETED`
- Preserves original `createdAt` timestamp

### 2. Orders → ORDER_PLACED Transactions

**Source:** All records in `Order` collection

**Creates:**
- Transaction type: `ORDER_PLACED`
- User role: `BUYER` (for BUY orders) or `SELLER` (for SELL orders)
- Includes: Order details, product info, price, quantity
- Amount: price × quantity
- Status: `COMPLETED`
- Preserves original `createdAt` timestamp

### 3. Approved Fund Requests → FUND_APPROVED Transactions

**Source:** All records in `FundRequest` collection with `status: 'APPROVED'`

**Creates:**
- Transaction type: `FUND_APPROVED`
- User role: `BUYER`
- Includes: Fund request details, approved amount, admin who approved
- Amount: Approved fund amount
- Status: `COMPLETED`
- Preserves original `processedAt` or `createdAt` timestamp

---

## Features

### ✅ Duplicate Prevention
- Automatically checks if a transaction already exists before creating
- Skips records that have already been backfilled
- Safe to run multiple times

### ✅ Timestamp Preservation
- Maintains original `createdAt` timestamps from source data
- Ensures transaction history reflects actual occurrence time

### ✅ Metadata Tracking
- Adds `backfilled: true` flag to metadata
- Stores `originalDate` for reference
- Helps identify backfilled vs. real-time transactions

### ✅ Error Handling
- Continues processing even if individual records fail
- Reports errors in the response
- Logs detailed error messages to console

### ✅ Comprehensive Reporting
- Returns detailed statistics for each category
- Shows processed, created, skipped, and error counts
- Easy to verify backfill success

---

## Use Cases

### Initial Setup
Run once after implementing the transaction system to populate historical data:
```bash
POST /transactions/backfill
```

### After System Downtime
If the transaction logging system was temporarily disabled, run backfill to catch up:
```bash
POST /transactions/backfill
```

### Data Recovery
If transaction records were accidentally deleted, backfill can recreate them from source data:
```bash
POST /transactions/backfill
```

---

## Example Scenarios

### Scenario 1: First-Time Backfill

**Situation:** You just implemented the transaction system and have 6 months of historical data.

**Action:**
```bash
curl -X POST "http://localhost:3000/transactions/backfill" \
  -H "Authorization: Bearer <admin-token>"
```

**Result:**
```json
{
  "message": "Backfill completed successfully",
  "results": {
    "productListings": {
      "processed": 250,
      "created": 250,
      "skipped": 0,
      "errors": 0
    },
    "orders": {
      "processed": 1500,
      "created": 1500,
      "skipped": 0,
      "errors": 0
    },
    "fundRequests": {
      "processed": 100,
      "created": 100,
      "skipped": 0,
      "errors": 0
    },
    "totalCreated": 1850
  }
}
```

All historical data is now in the transaction table!

---

### Scenario 2: Re-running Backfill

**Situation:** You ran backfill once, and now want to run it again to catch any new data.

**Action:**
```bash
curl -X POST "http://localhost:3000/transactions/backfill" \
  -H "Authorization: Bearer <admin-token>"
```

**Result:**
```json
{
  "message": "Backfill completed successfully",
  "results": {
    "productListings": {
      "processed": 260,
      "created": 10,
      "skipped": 250,
      "errors": 0
    },
    "orders": {
      "processed": 1550,
      "created": 50,
      "skipped": 1500,
      "errors": 0
    },
    "fundRequests": {
      "processed": 105,
      "created": 5,
      "skipped": 100,
      "errors": 0
    },
    "totalCreated": 65
  }
}
```

Only new data (created after the first backfill) gets added!

---

### Scenario 3: Partial Success with Errors

**Situation:** Some records have data issues.

**Result:**
```json
{
  "message": "Backfill completed successfully",
  "results": {
    "productListings": {
      "processed": 100,
      "created": 95,
      "skipped": 3,
      "errors": 2
    },
    "orders": {
      "processed": 500,
      "created": 498,
      "skipped": 0,
      "errors": 2
    },
    "fundRequests": {
      "processed": 50,
      "created": 50,
      "skipped": 0,
      "errors": 0
    },
    "totalCreated": 643
  }
}
```

Check server logs for detailed error messages about the 4 failed records.

---

## Security

### Authorization Required
- Only administrators (ADMIN or SUPER_ADMIN roles) can run backfill
- Requires valid JWT token
- Unauthorized requests will receive 403 Forbidden

### Safe to Run Anytime
- Read-only on source collections
- Only creates new records, never updates or deletes
- Duplicate prevention ensures data integrity

---

## Performance Considerations

### Processing Time
- Depends on amount of data
- Typical rates:
  - 100-200 records per second for listings
  - 100-200 records per second for orders
  - 50-100 records per second for fund requests

### Estimated Times
- 1,000 records: ~10-15 seconds
- 10,000 records: ~1-2 minutes
- 100,000 records: ~10-20 minutes

### Best Practices
- Run during off-peak hours for large datasets
- Monitor server logs for progress
- Check response for any errors
- Verify results in transaction table after completion

---

## Verification

After running backfill, verify the results:

### 1. Check Transaction Counts
```bash
# Get total transaction count
GET /transactions/statistics

# Expected: totalTransactions should match processed count from backfill
```

### 2. Check Seller Listings
```bash
# Get a seller's listing transactions
GET /transactions/seller/listings?page=1&limit=10

# Verify: Should see historical listings with backfilled flag in metadata
```

### 3. Check Buyer Activity
```bash
# Get a buyer's activity
GET /transactions/buyer/activity?page=1&limit=10

# Verify: Should see historical orders and fund approvals
```

### 4. Verify Timestamps
Check that transaction `createdAt` matches the original data timestamps, not the backfill execution time.

---

## Troubleshooting

### Issue: Some Records Not Backfilled

**Check:**
1. Are they already in the transaction table? (check `skipped` count)
2. Are there errors? (check `errors` count in response)
3. Check server logs for specific error messages

**Solution:**
- Review server logs for detailed error information
- Fix data issues in source collections
- Re-run backfill

---

### Issue: Backfill Takes Too Long

**Solution:**
- This is normal for large datasets
- Let it complete (don't interrupt)
- Consider running during off-peak hours
- Future: Can be enhanced with batch processing

---

### Issue: Need to Re-backfill After Data Cleanup

**Situation:** You deleted transactions and want to recreate them.

**Solution:**
1. Clear transaction table (if needed): Use database tools
2. Run backfill again: `POST /transactions/backfill`
3. All transactions will be recreated from source data

---

## Example HTTP Request File

```http
### Backfill Existing Data (Admin Only)
POST http://localhost:3000/transactions/backfill
Authorization: Bearer YOUR_ADMIN_TOKEN

### Verify Backfill Results - Check Statistics
GET http://localhost:3000/transactions/statistics
Authorization: Bearer YOUR_ADMIN_TOKEN

### Verify Backfill Results - Check Seller Listings
GET http://localhost:3000/transactions/seller/listings?page=1&limit=10
Authorization: Bearer YOUR_SELLER_TOKEN

### Verify Backfill Results - Check Buyer Activity
GET http://localhost:3000/transactions/buyer/activity?page=1&limit=10
Authorization: Bearer YOUR_BUYER_TOKEN
```

---

## Technical Details

### Source Collections
- `productlistings` - All product listings
- `orders` - All orders (buy and sell)
- `fundrequests` - Only approved fund requests

### Duplicate Detection
Uses `findOne` query to check if transaction exists:
- For listings: matches `productListingId` + `COMMODITY_LISTING` type
- For orders: matches `orderId` + `ORDER_PLACED` type
- For fund requests: matches `fundRequestId` + `FUND_APPROVED` type

### Transaction Creation
- Preserves original timestamps
- Sets status to `COMPLETED`
- Adds metadata with `backfilled: true` flag
- Includes all relevant IDs and details

---

## FAQs

**Q: Can I run this multiple times?**
A: Yes! The API automatically skips records that already have transactions.

**Q: Will it affect existing transactions?**
A: No, it only creates new transactions. Existing ones are never modified.

**Q: What if I have millions of records?**
A: The API can handle it, but it may take time. Consider running during off-peak hours.

**Q: How do I know which records failed?**
A: Check the `errors` count in the response and review server logs for details.

**Q: Can I backfill specific date ranges?**
A: Not currently. The API processes all existing records. Feature can be added if needed.

**Q: Will this affect system performance?**
A: During backfill, there may be slight database load. It's read-only on source data.

---

## Next Steps After Backfill

1. ✅ Verify transaction counts match expectations
2. ✅ Check a few transactions manually to ensure data accuracy
3. ✅ Test the seller and buyer APIs to see historical data
4. ✅ Review any errors and fix source data if needed
5. ✅ Monitor ongoing transaction creation for new data

---

**Status:** Production Ready ✅
**Version:** 1.0.0
**Last Updated:** January 2026
