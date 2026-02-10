# Simplified Transaction APIs

## Overview

Two simplified transaction APIs for sellers and buyers, sorted by most recent activity.

## API Endpoints

### 1. Seller Listings API

**Endpoint:** `GET /transactions/seller/listings`

**Description:** Returns all commodity listings created by the seller with full details, sorted by most recent first.

**Authentication:** Required (User JWT Token)

**Query Parameters:**
- `page` (optional) - Page number (default: 1)
- `limit` (optional) - Items per page (default: 50, max: 200)

**Response:**
```json
{
  "transactions": [
    {
      "_id": "65f1234567890abcdef12345",
      "userId": {
        "_id": "65f1234567890abcdef12346",
        "name": "John Seller",
        "email": "seller@example.com",
        "phone": "+1234567890"
      },
      "userModel": "User",
      "transactionType": "COMMODITY_LISTING",
      "userRole": "SELLER",
      "amount": 0,
      "productId": {
        "_id": "65f1234567890abcdef12347",
        "name": "Premium Wheat",
        "sku": "WHEAT-001",
        "category": "Grains",
        "qualityType": "Grade A",
        "packagingType": "50kg Bags"
      },
      "productListingId": {
        "_id": "65f1234567890abcdef12348",
        "availableUnits": 500,
        "description": "High-quality wheat from organic farm",
        "images": [
          "https://s3.amazonaws.com/bucket/image1.jpg",
          "https://s3.amazonaws.com/bucket/image2.jpg"
        ],
        "videos": [
          "https://s3.amazonaws.com/bucket/video1.mp4"
        ],
        "status": "active",
        "stockApproved": true,
        "storageUnit": {
          "_id": "65f1234567890abcdef12349",
          "name": "Warehouse A",
          "location": "Mumbai, Maharashtra",
          "capacity": 10000
        }
      },
      "status": "COMPLETED",
      "description": "Listed 500 units of product",
      "metadata": {
        "quantity": 500,
        "timestamp": "2024-01-15T10:30:00.000Z"
      },
      "createdAt": "2024-01-15T10:30:00.000Z",
      "updatedAt": "2024-01-15T10:30:00.000Z"
    }
  ],
  "pagination": {
    "currentPage": 1,
    "totalPages": 3,
    "totalTransactions": 125,
    "hasNext": true,
    "hasPrev": false
  }
}
```

**Example Request:**
```bash
curl -X GET "http://localhost:3000/transactions/seller/listings?page=1&limit=20" \
  -H "Authorization: Bearer YOUR_TOKEN"
```

**What's Included:**
- ✅ All commodity listings by the seller
- ✅ Full product details (name, SKU, category, quality, packaging)
- ✅ Complete listing information (units, description, images, videos)
- ✅ Storage unit details
- ✅ Listing status and approval status
- ✅ Sorted by most recent first (createdAt DESC)

---

### 2. Buyer Activity API

**Endpoint:** `GET /transactions/buyer/activity`

**Description:** Returns all orders placed and funds deposited for the buyer with full details, sorted by most recent first.

**Authentication:** Required (User JWT Token)

**Query Parameters:**
- `page` (optional) - Page number (default: 1)
- `limit` (optional) - Items per page (default: 50, max: 200)

**Response:**
```json
{
  "transactions": [
    {
      "_id": "65f1234567890abcdef12350",
      "userId": {
        "_id": "65f1234567890abcdef12351",
        "name": "Jane Buyer",
        "email": "buyer@example.com",
        "phone": "+1234567891"
      },
      "userModel": "User",
      "transactionType": "ORDER_PLACED",
      "userRole": "BUYER",
      "amount": 5000,
      "productId": {
        "_id": "65f1234567890abcdef12352",
        "name": "Premium Rice",
        "sku": "RICE-001",
        "category": "Grains",
        "qualityType": "Basmati",
        "packagingType": "25kg Bags",
        "images": [
          "https://s3.amazonaws.com/bucket/rice1.jpg"
        ]
      },
      "orderId": {
        "_id": "65f1234567890abcdef12353",
        "symbol": "RICE-001",
        "side": "BUY",
        "orderType": "LIMIT",
        "price": 50,
        "quantity": 100,
        "status": "OPEN",
        "filledQuantity": 0,
        "remainingQuantity": 100,
        "createdAt": "2024-01-15T11:00:00.000Z"
      },
      "orderSide": "BUY",
      "orderType": "LIMIT",
      "orderPrice": 50,
      "orderQuantity": 100,
      "status": "COMPLETED",
      "description": "LIMIT BUY order placed for 100 units",
      "metadata": {
        "timestamp": "2024-01-15T11:00:00.000Z"
      },
      "createdAt": "2024-01-15T11:00:00.000Z",
      "updatedAt": "2024-01-15T11:00:00.000Z"
    },
    {
      "_id": "65f1234567890abcdef12354",
      "userId": {
        "_id": "65f1234567890abcdef12351",
        "name": "Jane Buyer",
        "email": "buyer@example.com",
        "phone": "+1234567891"
      },
      "userModel": "User",
      "transactionType": "FUND_APPROVED",
      "userRole": "BUYER",
      "amount": 10000,
      "fundRequestId": {
        "_id": "65f1234567890abcdef12355",
        "requestedAmount": 10000,
        "description": "Initial funding for commodity purchases",
        "purpose": "Trading Capital",
        "status": "APPROVED",
        "processedAt": "2024-01-15T09:00:00.000Z"
      },
      "approvedBy": {
        "_id": "65f1234567890abcdef12356",
        "name": "Admin User",
        "email": "admin@example.com"
      },
      "status": "COMPLETED",
      "description": "Fund request approved: Initial funding for commodity purchases",
      "metadata": {
        "timestamp": "2024-01-15T09:00:00.000Z"
      },
      "createdAt": "2024-01-15T09:00:00.000Z",
      "updatedAt": "2024-01-15T09:00:00.000Z"
    }
  ],
  "pagination": {
    "currentPage": 1,
    "totalPages": 5,
    "totalTransactions": 230,
    "hasNext": true,
    "hasPrev": false
  }
}
```

**Example Request:**
```bash
curl -X GET "http://localhost:3000/transactions/buyer/activity?page=1&limit=20" \
  -H "Authorization: Bearer YOUR_TOKEN"
```

**What's Included:**
- ✅ All orders placed (BUY orders - both Market and Limit)
- ✅ All fund deposits (approved fund requests)
- ✅ Full product details for orders
- ✅ Complete order information (price, quantity, status, filled amount)
- ✅ Fund request details (amount, purpose, approval info)
- ✅ Admin who approved the funds
- ✅ Sorted by most recent first (createdAt DESC)
- ✅ Both transaction types mixed and sorted by time

---

## Usage Examples

### Example 1: Get Seller's Recent Listings

```javascript
// Fetch seller's commodity listings
const response = await fetch('/transactions/seller/listings?page=1&limit=10', {
  headers: {
    'Authorization': `Bearer ${userToken}`
  }
});

const data = await response.json();

// Display listings
data.transactions.forEach(transaction => {
  console.log(`
    Listing: ${transaction.productId.name}
    Units: ${transaction.productListingId.availableUnits}
    Status: ${transaction.productListingId.status}
    Approved: ${transaction.productListingId.stockApproved}
    Created: ${new Date(transaction.createdAt).toLocaleDateString()}
  `);
});
```

### Example 2: Get Buyer's Recent Activity

```javascript
// Fetch buyer's orders and fund deposits
const response = await fetch('/transactions/buyer/activity?page=1&limit=10', {
  headers: {
    'Authorization': `Bearer ${userToken}`
  }
});

const data = await response.json();

// Display activity
data.transactions.forEach(transaction => {
  if (transaction.transactionType === 'ORDER_PLACED') {
    console.log(`
      Type: Order
      Product: ${transaction.productId.name}
      Side: ${transaction.orderSide}
      Price: $${transaction.orderPrice}
      Quantity: ${transaction.orderQuantity}
      Status: ${transaction.orderId.status}
      Created: ${new Date(transaction.createdAt).toLocaleDateString()}
    `);
  } else if (transaction.transactionType === 'FUND_APPROVED') {
    console.log(`
      Type: Fund Deposit
      Amount: $${transaction.amount}
      Purpose: ${transaction.fundRequestId.purpose}
      Approved By: ${transaction.approvedBy.name}
      Created: ${new Date(transaction.createdAt).toLocaleDateString()}
    `);
  }
});
```

### Example 3: Pagination

```javascript
// Function to fetch a specific page
async function fetchTransactions(type, page) {
  const endpoint = type === 'seller' 
    ? '/transactions/seller/listings'
    : '/transactions/buyer/activity';
  
  const response = await fetch(`${endpoint}?page=${page}&limit=20`, {
    headers: {
      'Authorization': `Bearer ${userToken}`
    }
  });
  
  return await response.json();
}

// Usage
const sellerPage1 = await fetchTransactions('seller', 1);
const buyerPage2 = await fetchTransactions('buyer', 2);
```

---

## Response Fields Explanation

### Common Fields (Both APIs)
- `_id` - Transaction ID
- `userId` - User details (id, name, email, phone)
- `userModel` - "User" or "Admin"
- `transactionType` - Type of transaction
- `userRole` - "SELLER" or "BUYER"
- `amount` - Transaction amount (0 for listings, actual amount for orders/funds)
- `status` - Transaction status
- `description` - Human-readable description
- `metadata` - Additional metadata
- `createdAt` - When transaction was created
- `updatedAt` - When transaction was last updated

### Seller Listing Specific Fields
- `productId` - Full product details
- `productListingId` - Complete listing information including:
  - `availableUnits` - Number of units available
  - `description` - Listing description
  - `images` - Array of image URLs
  - `videos` - Array of video URLs
  - `status` - Listing status (active/inactive)
  - `stockApproved` - Whether stock is approved
  - `storageUnit` - Storage location details

### Buyer Activity Specific Fields

**For ORDER_PLACED:**
- `productId` - Full product details
- `orderId` - Complete order information including:
  - `symbol` - Product symbol
  - `side` - Order side (always "BUY" for buyers)
  - `orderType` - "MARKET" or "LIMIT"
  - `price` - Order price
  - `quantity` - Order quantity
  - `status` - Order status (OPEN, FILLED, etc.)
  - `filledQuantity` - How much has been filled
  - `remainingQuantity` - How much remains
- `orderSide`, `orderType`, `orderPrice`, `orderQuantity` - Quick access fields

**For FUND_APPROVED:**
- `fundRequestId` - Fund request details including:
  - `requestedAmount` - Amount requested
  - `description` - Fund request description
  - `purpose` - Purpose of funds
  - `status` - Always "APPROVED"
  - `processedAt` - When it was approved
- `approvedBy` - Admin who approved (id, name, email)

---

## Error Responses

### 401 Unauthorized
```json
{
  "statusCode": 401,
  "message": "Unauthorized"
}
```

### 404 Not Found (Invalid User ID)
```json
{
  "statusCode": 404,
  "message": "Invalid user ID"
}
```

### 400 Bad Request (Invalid Query Parameters)
```json
{
  "statusCode": 400,
  "message": "Invalid query parameters"
}
```

---

## Best Practices

1. **Use Pagination**
   - Always specify reasonable page sizes
   - Default limit is 50, maximum is 200

2. **Sort Order**
   - Transactions are always sorted by `createdAt` DESC (newest first)
   - This is automatic and cannot be changed

3. **Caching**
   - Consider caching responses on the frontend
   - Refresh when user creates new listings/orders

4. **Loading States**
   - Show loading indicators while fetching
   - Handle pagination loading separately

5. **Error Handling**
   - Always check response status
   - Handle network errors gracefully

---

## Performance Notes

- Both APIs use database indexes for fast queries
- Populated fields are loaded efficiently
- Pagination prevents large data transfers
- Typical response time: 50-200ms

---

## Testing

### Test Seller Listings API
```bash
# Step 1: Create a product listing
POST /product-listings
{
  "productId": "...",
  "storageUnit": "...",
  "availableUnits": 100
}

# Step 2: Verify it appears in listings
GET /transactions/seller/listings?page=1&limit=10
```

### Test Buyer Activity API
```bash
# Step 1: Place an order
POST /orders
{
  "productId": "...",
  "side": "BUY",
  "orderType": "LIMIT",
  "price": 50,
  "quantity": 100
}

# Step 2: Verify it appears in activity
GET /transactions/buyer/activity?page=1&limit=10

# Step 3: Admin approves fund request
POST /funds/requests/process
{
  "requestId": "...",
  "action": "APPROVED"
}

# Step 4: Verify fund approval appears in activity
GET /transactions/buyer/activity?page=1&limit=10
```

---

## Migration from Old APIs

If you were using the old transaction APIs, here's how to migrate:

**Old Way:**
```javascript
// Old: Multiple calls with filters
const listings = await fetch('/transactions/my?transactionType=COMMODITY_LISTING&userRole=SELLER');
const orders = await fetch('/transactions/my?transactionType=ORDER_PLACED&userRole=BUYER');
const funds = await fetch('/transactions/my?transactionType=FUND_APPROVED&userRole=BUYER');
```

**New Way:**
```javascript
// New: Single call per role
const sellerData = await fetch('/transactions/seller/listings');
const buyerData = await fetch('/transactions/buyer/activity'); // Includes both orders and funds
```

---

## Support

For questions or issues:
1. Check this documentation
2. Test with the provided examples
3. Contact the development team

---

**Last Updated:** January 2026
**API Version:** 2.0
**Status:** Production Ready ✅
