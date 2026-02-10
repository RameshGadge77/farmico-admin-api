# 🚀 Quick Start Guide - Simplified Transaction APIs

## What You Have Now

Two simple, powerful APIs for tracking user transactions:

### 1. 🏪 Seller API
```
GET /transactions/seller/listings
```
Returns all commodity listings with full details, sorted by most recent.

### 2. 🛒 Buyer API  
```
GET /transactions/buyer/activity
```
Returns all orders + fund deposits with full details, sorted by most recent.

---

## Test It Right Now

### Step 1: Start Your Server
```bash
npm run start:dev
```

### Step 2: Get Your Token
Log in as a user to get your JWT token.

### Step 3: Test Seller API
```bash
curl -X GET "http://localhost:3000/transactions/seller/listings?page=1&limit=10" \
  -H "Authorization: Bearer YOUR_TOKEN"
```

### Step 4: Test Buyer API
```bash
curl -X GET "http://localhost:3000/transactions/buyer/activity?page=1&limit=10" \
  -H "Authorization: Bearer YOUR_TOKEN"
```

---

## How It Works

### Automatic Transaction Logging

**When a seller creates a listing:**
```javascript
// You don't need to do anything!
// The system automatically logs the transaction
POST /product-listings
```

**When a buyer places an order:**
```javascript
// Transaction is automatically logged
POST /orders
```

**When admin approves funds:**
```javascript
// Transaction is automatically logged
POST /funds/requests/process
```

### Viewing Transactions

**Sellers see their listings:**
```javascript
const response = await fetch('/transactions/seller/listings?page=1&limit=20', {
  headers: { 'Authorization': `Bearer ${token}` }
});
const data = await response.json();

// data.transactions contains all listings with:
// - Product details (name, SKU, category)
// - Listing details (units, images, videos, description)
// - Storage location
// - Approval status
```

**Buyers see their activity:**
```javascript
const response = await fetch('/transactions/buyer/activity?page=1&limit=20', {
  headers: { 'Authorization': `Bearer ${token}` }
});
const data = await response.json();

// data.transactions contains:
// - All orders placed (with order details, product info)
// - All fund deposits (with amount, purpose, who approved)
// Both sorted by most recent
```

---

## Example Responses

### Seller Listings Response
```json
{
  "transactions": [
    {
      "_id": "...",
      "transactionType": "COMMODITY_LISTING",
      "productId": {
        "name": "Premium Wheat",
        "sku": "WHEAT-001"
      },
      "productListingId": {
        "availableUnits": 500,
        "description": "High-quality wheat",
        "images": ["url1.jpg", "url2.jpg"],
        "status": "active",
        "stockApproved": true
      },
      "createdAt": "2024-01-15T10:30:00.000Z"
    }
  ],
  "pagination": {
    "currentPage": 1,
    "totalPages": 5,
    "totalTransactions": 95,
    "hasNext": true,
    "hasPrev": false
  }
}
```

### Buyer Activity Response
```json
{
  "transactions": [
    {
      "_id": "...",
      "transactionType": "ORDER_PLACED",
      "amount": 5000,
      "productId": {
        "name": "Premium Rice"
      },
      "orderId": {
        "side": "BUY",
        "price": 50,
        "quantity": 100,
        "status": "OPEN"
      },
      "createdAt": "2024-01-15T11:00:00.000Z"
    },
    {
      "_id": "...",
      "transactionType": "FUND_APPROVED",
      "amount": 10000,
      "fundRequestId": {
        "purpose": "Trading Capital"
      },
      "approvedBy": {
        "name": "Admin User"
      },
      "createdAt": "2024-01-15T09:00:00.000Z"
    }
  ],
  "pagination": { ... }
}
```

---

## Quick Integration

### React Example
```jsx
function MyTransactions() {
  const [data, setData] = useState([]);
  const userRole = 'seller'; // or 'buyer'
  
  useEffect(() => {
    const endpoint = userRole === 'seller' 
      ? '/transactions/seller/listings'
      : '/transactions/buyer/activity';
      
    fetch(`${endpoint}?page=1&limit=20`, {
      headers: { 'Authorization': `Bearer ${token}` }
    })
    .then(res => res.json())
    .then(data => setData(data.transactions));
  }, []);
  
  return (
    <div>
      {data.map(transaction => (
        <div key={transaction._id}>
          {/* Display transaction details */}
        </div>
      ))}
    </div>
  );
}
```

### JavaScript/Fetch Example
```javascript
// Fetch seller listings
async function getSellerListings(page = 1, limit = 20) {
  const response = await fetch(
    `/transactions/seller/listings?page=${page}&limit=${limit}`,
    {
      headers: {
        'Authorization': `Bearer ${localStorage.getItem('token')}`
      }
    }
  );
  return await response.json();
}

// Fetch buyer activity
async function getBuyerActivity(page = 1, limit = 20) {
  const response = await fetch(
    `/transactions/buyer/activity?page=${page}&limit=${limit}`,
    {
      headers: {
        'Authorization': `Bearer ${localStorage.getItem('token')}`
      }
    }
  );
  return await response.json();
}

// Usage
const sellerData = await getSellerListings(1, 10);
const buyerData = await getBuyerActivity(1, 10);
```

---

## Files You Need

### For Testing
📄 `docs/SIMPLIFIED_APIs.http` - Copy/paste HTTP requests

### For Reference
📖 `docs/SIMPLIFIED_TRANSACTION_APIS.md` - Complete API documentation
📋 `SIMPLIFIED_APIS_COMPLETE.md` - Implementation summary

---

## Common Use Cases

### Dashboard: Show Recent Activity
```javascript
// Show last 5 transactions for quick overview
const recent = await fetch('/transactions/seller/listings?page=1&limit=5');
```

### Full History Page
```javascript
// Show paginated full history
const history = await fetch('/transactions/buyer/activity?page=1&limit=20');
```

### Infinite Scroll
```javascript
let page = 1;
async function loadMore() {
  page++;
  const more = await fetch(`/transactions/seller/listings?page=${page}&limit=20`);
  // Append to existing data
}
```

---

## Key Points

✅ **Automatic** - Transactions log automatically when actions happen
✅ **Detailed** - All related data is included (no extra API calls needed)
✅ **Sorted** - Always shows most recent first
✅ **Simple** - Just 2 endpoints to remember
✅ **Paginated** - Efficient loading with page/limit
✅ **Secure** - Users see only their own data

---

## Need Help?

1. **Testing** → Use `docs/SIMPLIFIED_APIs.http`
2. **Details** → Read `docs/SIMPLIFIED_TRANSACTION_APIS.md`
3. **Examples** → Check `SIMPLIFIED_APIS_COMPLETE.md`

---

## Backfill Historical Data

If you already have existing data in your database (product listings, orders, fund requests), you need to run the backfill API to populate the transaction table with historical data:

### One-Time Setup
```bash
# Run this ONCE after implementing the transaction system
POST /transactions/backfill
Authorization: Bearer <admin-token>
```

This will:
- ✅ Create COMMODITY_LISTING transactions for all existing product listings
- ✅ Create ORDER_PLACED transactions for all existing orders
- ✅ Create FUND_APPROVED transactions for all approved fund requests
- ✅ Preserve original timestamps (shows actual historical dates)
- ✅ Skip any records that already have transactions (safe to run multiple times)

**See:** `BACKFILL_API_COMPLETE.md` for complete details

---

## What's Next?

1. ✅ **Run backfill** (if you have existing data)
2. ✅ Test the APIs with the HTTP file
3. ✅ Integrate into your frontend
4. ✅ Build a transaction history page
5. ✅ Show recent activity on dashboard

---

**Ready to use!** 🎉

Start with:
1. **Backfill:** `POST /transactions/backfill` (if needed)
2. **Test:** Use `docs/SIMPLIFIED_APIs.http`
