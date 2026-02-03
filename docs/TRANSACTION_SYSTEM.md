# Transaction System Documentation

## Overview

The Transaction System is a comprehensive tracking mechanism that logs all major user activities in the Farmico platform. It provides a centralized way to track and audit user actions across different modules.

## Features

### Transaction Types

The system tracks three main types of transactions:

1. **COMMODITY_LISTING** - When a seller lists a commodity/product
2. **ORDER_PLACED** - When a buyer or seller places an order (Market or Limit)
3. **FUND_APPROVED** - When a fund request is approved for a buyer

### User Roles

- **SELLER** - User listing products or placing sell orders
- **BUYER** - User placing buy orders or receiving approved funds

### Transaction Status

- **PENDING** - Transaction initiated but not completed
- **COMPLETED** - Transaction successfully completed
- **CANCELLED** - Transaction was cancelled
- **FAILED** - Transaction failed to complete

## Schema Structure

```typescript
{
  userId: ObjectId,              // Reference to User or Admin
  userModel: 'User' | 'Admin',   // Model type
  transactionType: enum,         // Type of transaction
  userRole: 'SELLER' | 'BUYER',  // Role in this transaction
  amount: Number,                // Transaction amount
  
  // Optional fields based on transaction type
  productId: ObjectId,           // Product reference
  productListingId: ObjectId,    // Listing reference
  orderId: ObjectId,             // Order reference
  orderSide: 'BUY' | 'SELL',    // Order side
  orderType: 'MARKET' | 'LIMIT', // Order type
  orderPrice: Number,            // Order price
  orderQuantity: Number,         // Order quantity
  fundRequestId: ObjectId,       // Fund request reference
  approvedBy: ObjectId,          // Admin who approved
  
  status: enum,                  // Transaction status
  description: String,           // Transaction description
  metadata: Object,              // Additional data
  
  createdAt: Date,               // Auto-generated
  updatedAt: Date                // Auto-generated
}
```

## API Endpoints

### User Endpoints

#### Get My Transactions
```http
GET /transactions/my
Authorization: Bearer <token>
Query Parameters:
  - page: number (default: 1)
  - limit: number (default: 50)
  - transactionType: COMMODITY_LISTING | ORDER_PLACED | FUND_APPROVED
  - userRole: SELLER | BUYER

Response:
{
  "transactions": [...],
  "pagination": {
    "currentPage": 1,
    "totalPages": 10,
    "totalTransactions": 500,
    "hasNext": true,
    "hasPrev": false
  }
}
```

#### Get My Transaction Statistics
```http
GET /transactions/my/statistics
Authorization: Bearer <token>

Response:
{
  "totalTransactions": 150,
  "totalAmount": 50000,
  "commodityListings": 30,
  "ordersPlaced": 100,
  "fundsApproved": 20,
  "sellerTransactions": 30,
  "buyerTransactions": 120,
  "completedTransactions": 145,
  "pendingTransactions": 5
}
```

#### Get Single Transaction
```http
GET /transactions/:id
Authorization: Bearer <token>

Response:
{
  "_id": "...",
  "userId": {...},
  "transactionType": "ORDER_PLACED",
  "userRole": "BUYER",
  "amount": 1000,
  ...
}
```

### Admin Endpoints

#### Get All Transactions
```http
GET /transactions/all
Authorization: Bearer <admin-token>
Query Parameters:
  - page: number
  - limit: number
  - userId: string
  - transactionType: enum
  - userRole: enum
  - status: enum
  - startDate: ISO string
  - endDate: ISO string

Response:
{
  "transactions": [...],
  "pagination": {...}
}
```

#### Get User's Transactions (Admin)
```http
GET /transactions/user/:userId
Authorization: Bearer <admin-token>
Query Parameters:
  - page: number
  - limit: number
```

#### Get Transaction Statistics (Admin)
```http
GET /transactions/statistics
Authorization: Bearer <admin-token>
Query Parameters:
  - userId: string (optional - for specific user stats)

Response:
{
  "totalTransactions": 5000,
  "totalAmount": 2000000,
  "commodityListings": 500,
  "ordersPlaced": 4000,
  "fundsApproved": 500,
  ...
}
```

#### Update Transaction Status (Admin)
```http
PATCH /transactions/:id/status
Authorization: Bearer <admin-token>
Body:
{
  "status": "COMPLETED" | "CANCELLED" | "FAILED"
}
```

#### Create Transaction Manually (Admin)
```http
POST /transactions
Authorization: Bearer <admin-token>
Body:
{
  "userId": "string",
  "userModel": "User" | "Admin",
  "transactionType": "COMMODITY_LISTING" | "ORDER_PLACED" | "FUND_APPROVED",
  "userRole": "SELLER" | "BUYER",
  "amount": number,
  ... (other optional fields)
}
```

## Integration Points

### 1. Product Listings Service

When a seller creates a product listing:

```typescript
// In product-listings.service.ts - create method
await this.transactionsService.logCommodityListing({
  userId: sellerId,
  userModel: 'User' | 'Admin',
  productId: productId,
  productListingId: listingId,
  amount: 0,
  quantity: availableUnits,
  description: 'Listed X units of product'
});
```

### 2. Matching Service (Orderbook)

When an order is placed:

```typescript
// In matching.service.ts - placeOrder method
await this.transactionsService.logOrderPlaced({
  userId: userId,
  userModel: 'User' | 'Admin',
  orderId: orderId,
  productId: productId,
  orderSide: 'BUY' | 'SELL',
  orderType: 'MARKET' | 'LIMIT',
  orderPrice: price,
  orderQuantity: quantity,
  amount: price * quantity,
  description: 'Order placed'
});
```

### 3. Funds Service

When a fund request is approved:

```typescript
// In funds.service.ts - processFundRequest method
if (action === 'APPROVED') {
  await this.transactionsService.logFundApproved({
    userId: userId,
    fundRequestId: requestId,
    amount: approvedAmount,
    approvedBy: adminId,
    description: 'Fund request approved'
  });
}
```

## Database Indexes

The transaction schema includes the following indexes for optimal query performance:

- `userId` + `createdAt` (descending) - User transaction history
- `transactionType` + `createdAt` (descending) - Filter by type
- `userRole` + `createdAt` (descending) - Filter by role
- `status` - Filter by status
- `productId` - Product-related transactions
- `orderId` - Order-related transactions
- `fundRequestId` - Fund-related transactions

## Usage Examples

### Frontend Integration

#### Fetch User's Transaction History
```javascript
const response = await fetch('/transactions/my?page=1&limit=20', {
  headers: {
    'Authorization': `Bearer ${token}`
  }
});
const data = await response.json();
```

#### Filter by Transaction Type
```javascript
const response = await fetch(
  '/transactions/my?transactionType=ORDER_PLACED&userRole=BUYER',
  {
    headers: {
      'Authorization': `Bearer ${token}`
    }
  }
);
```

#### Get Statistics
```javascript
const response = await fetch('/transactions/my/statistics', {
  headers: {
    'Authorization': `Bearer ${token}`
  }
});
const stats = await response.json();
```

## Error Handling

The transaction logging is designed to be non-blocking:
- If transaction logging fails, the original operation (listing, order, fund approval) still succeeds
- Errors are logged to the console for debugging
- This ensures that transaction logging issues don't impact core functionality

## Best Practices

1. **Always include descriptive messages** - Use the `description` field to provide context
2. **Use metadata for additional context** - Store extra information in the `metadata` object
3. **Query with pagination** - Always use pagination for large datasets
4. **Filter appropriately** - Use filters to reduce data transfer
5. **Monitor failed transactions** - Regularly check for FAILED status transactions

## Future Enhancements

Potential improvements for the transaction system:

1. **Trade Execution Tracking** - Log when trades are executed
2. **Refund Transactions** - Track refunds and cancellations
3. **Batch Operations** - Support for bulk transaction logging
4. **Analytics Dashboard** - Real-time transaction analytics
5. **Export Functionality** - Export transactions to CSV/Excel
6. **Webhook Notifications** - Real-time notifications for transaction events
7. **Transaction Search** - Full-text search across transactions

## Security Considerations

- Users can only view their own transactions
- Admins have full access to all transactions
- Transaction creation is logged with userId and timestamp
- Sensitive information should not be stored in metadata
- All endpoints require authentication

## Performance

- Indexed queries ensure fast retrieval
- Pagination prevents large data transfers
- Asynchronous logging doesn't block main operations
- Caching can be implemented for frequently accessed statistics

## Monitoring

Monitor these metrics for system health:
- Transaction creation rate
- Failed transaction count
- Average transaction processing time
- API response times
- Database query performance

## Support

For issues or questions about the transaction system, contact the development team or refer to the main API documentation.
