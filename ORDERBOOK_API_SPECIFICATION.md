# Orderbook API Specification

This document defines the complete API requirements for the Orderbook UI implementation. Each endpoint includes detailed request/response specifications, error handling, and integration notes.

## Base Configuration

### Base URL
```
http://localhost:5000
```

### Authentication
All endpoints require JWT authentication via Bearer token:
```
Authorization: Bearer <access_token>
```

### Content Type
```
Content-Type: application/json
```

---

## 1. Order Management Endpoints

### 1.1 Place Order
**Endpoint:** `POST /orders`

**Purpose:** Place a new buy or sell order in the market

**Request Body:**
```typescript
{
  userId: string;          // User placing the order (from JWT token)
  productId: string;       // MongoDB ObjectId of the product
  symbol: string;          // Trading symbol (e.g., "TURMERIC-AAA-25KG")
  side: 'BUY' | 'SELL';   // Order direction
  orderType: 'MARKET' | 'LIMIT'; // Order type
  price?: number;          // Required for LIMIT orders, optional for MARKET
  quantity: number;        // Quantity to trade (positive integer)
}
```

**Example Request:**
```json
{
  "userId": "507f1f77bcf86cd799439011",
  "productId": "507f1f77bcf86cd799439012",
  "symbol": "TURMERIC-AAA-25KG",
  "side": "BUY",
  "orderType": "LIMIT",
  "price": 105.50,
  "quantity": 100
}
```

**Success Response (201):**
```typescript
{
  order: {
    _id: string;                    // Order ID
    userId: string;                 // User ID
    productId: string;              // Product ID
    symbol: string;                 // Trading symbol
    side: 'BUY' | 'SELL';          // Order side
    orderType: 'MARKET' | 'LIMIT'; // Order type
    price?: number;                 // Order price (null for market orders)
    quantity: number;               // Original quantity
    filledQuantity: number;         // Quantity filled so far
    remainingQuantity: number;      // Quantity remaining
    status: 'OPEN' | 'PARTIALLY_FILLED' | 'FILLED' | 'CANCELLED';
    createdAt: string;              // ISO timestamp
    updatedAt: string;              // ISO timestamp
  };
  trades?: Array<{                  // Trades executed (if any)
    _id: string;
    buyOrderId: string;
    sellOrderId: string;
    price: number;
    quantity: number;
    createdAt: string;
  }>;
  message: string;                  // Success message
}
```

**Error Responses:**
```typescript
// 400 - Bad Request
{
  message: string;                  // "Invalid order parameters"
  errors: string[];                 // Specific validation errors
}

// 401 - Unauthorized
{
  message: "Authentication required";
}

// 403 - Forbidden
{
  message: "Insufficient permissions";
}

// 422 - Unprocessable Entity
{
  message: "Order validation failed";
  errors: {
    price?: string;                 // "Price must be positive"
    quantity?: string;              // "Quantity must be greater than 0"
    symbol?: string;                // "Invalid trading symbol"
  }
}
```

---

### 1.2 Get All Orders (Admin)
**Endpoint:** `GET /orders/all`

**Purpose:** Retrieve all orders in the system (admin only)

**Query Parameters:**
```typescript
{
  page?: number;           // Page number (default: 1)
  limit?: number;          // Items per page (default: 50, max: 200)
  symbol?: string;         // Filter by trading symbol
  status?: 'OPEN' | 'PARTIALLY_FILLED' | 'FILLED' | 'CANCELLED';
  side?: 'BUY' | 'SELL';  // Filter by order side
  userId?: string;         // Filter by user ID
  startDate?: string;      // ISO date string
  endDate?: string;        // ISO date string
}
```

**Success Response (200):**
```typescript
{
  orders: Array<{
    _id: string;
    userId: string;
    user?: {                       // Populated user info
      _id: string;
      name: string;
      email: string;
    };
    productId: string;
    product?: {                    // Populated product info
      _id: string;
      name: string;
      category: string;
    };
    symbol: string;
    side: 'BUY' | 'SELL';
    orderType: 'MARKET' | 'LIMIT';
    price?: number;
    quantity: number;
    filledQuantity: number;
    remainingQuantity: number;
    status: 'OPEN' | 'PARTIALLY_FILLED' | 'FILLED' | 'CANCELLED';
    createdAt: string;
    updatedAt: string;
  }>;
  pagination: {
    currentPage: number;
    totalPages: number;
    totalOrders: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}
```

---

### 1.3 Get User Orders
**Endpoint:** `GET /orders/my`

**Purpose:** Retrieve orders for the authenticated user

**Query Parameters:**
```typescript
{
  page?: number;           // Page number (default: 1)
  limit?: number;          // Items per page (default: 50)
  symbol?: string;         // Filter by trading symbol
  status?: 'OPEN' | 'PARTIALLY_FILLED' | 'FILLED' | 'CANCELLED';
  side?: 'BUY' | 'SELL';  // Filter by order side
}
```

**Success Response (200):**
```typescript
{
  orders: Array<{
    _id: string;
    userId: string;
    productId: string;
    symbol: string;
    side: 'BUY' | 'SELL';
    orderType: 'MARKET' | 'LIMIT';
    price?: number;
    quantity: number;
    filledQuantity: number;
    remainingQuantity: number;
    status: 'OPEN' | 'PARTIALLY_FILLED' | 'FILLED' | 'CANCELLED';
    createdAt: string;
    updatedAt: string;
  }>;
  pagination: {
    currentPage: number;
    totalPages: number;
    totalOrders: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}
```

---

### 1.4 Cancel Order
**Endpoint:** `DELETE /orders/{orderId}`

**Purpose:** Cancel an open order

**Path Parameters:**
```typescript
{
  orderId: string;         // MongoDB ObjectId of the order
}
```

**Success Response (200):**
```typescript
{
  message: string;         // "Order cancelled successfully"
  order: {
    _id: string;
    status: 'CANCELLED';
    cancelledAt: string;   // ISO timestamp
    updatedAt: string;
  };
}
```

**Error Responses:**
```typescript
// 404 - Not Found
{
  message: "Order not found";
}

// 403 - Forbidden
{
  message: "Cannot cancel order - not owner or insufficient permissions";
}

// 409 - Conflict
{
  message: "Cannot cancel order - already filled or cancelled";
}
```

---

## 2. Market Data Endpoints

### 2.1 Get Available Markets
**Endpoint:** `GET /orders/markets`

**Purpose:** Retrieve all available trading markets/symbols

**Success Response (200):**
```typescript
{
  markets: Array<{
    symbol: string;                // Trading symbol
    productId: string;             // Associated product ID
    product: {                     // Populated product details
      _id: string;
      name: string;
      description: string;
      category: string;
      images: string[];
    };
    attributes: {                  // Product specifications
      quality: string;             // e.g., "Grade A", "Premium"
      packaging: string;           // e.g., "25kg bags", "50kg sacks"
      origin: string;              // e.g., "India", "Vietnam"
      [key: string]: any;          // Additional attributes
    };
    isActive: boolean;             // Market trading status
    createdAt: string;
    lastTradeAt?: string;          // Last trade timestamp
  }>;
  total: number;                   // Total number of markets
}
```

---

### 2.2 Get Order Book
**Endpoint:** `GET /orders/orderbook/{symbol}`

**Purpose:** Retrieve current order book for a trading symbol

**Path Parameters:**
```typescript
{
  symbol: string;          // Trading symbol (e.g., "TURMERIC-AAA-25KG")
}
```

**Query Parameters:**
```typescript
{
  depth?: number;          // Number of price levels (default: 20, max: 100)
}
```

**Success Response (200):**
```typescript
{
  symbol: string;
  bids: Array<{                    // Buy orders (highest price first)
    price: number;                 // Price level
    quantity: number;              // Total quantity at this price
    count: number;                 // Number of orders at this price
    cumulative: number;            // Cumulative quantity from best price
  }>;
  asks: Array<{                    // Sell orders (lowest price first)
    price: number;                 // Price level
    quantity: number;              // Total quantity at this price
    count: number;                 // Number of orders at this price
    cumulative: number;            // Cumulative quantity from best price
  }>;
  spread?: {
    absolute: number;              // Absolute spread (ask - bid)
    percentage: number;            // Percentage spread
  };
  lastUpdate: string;              // ISO timestamp of last update
}
```

**Error Responses:**
```typescript
// 404 - Not Found
{
  message: "Market not found";
  symbol: string;
}
```

---

### 2.3 Get Trade History
**Endpoint:** `GET /orders/trades/{symbol}`

**Purpose:** Retrieve trade history for a specific symbol

**Path Parameters:**
```typescript
{
  symbol: string;          // Trading symbol
}
```

**Query Parameters:**
```typescript
{
  page?: number;           // Page number (default: 1)
  limit?: number;          // Items per page (default: 50, max: 500)
  startDate?: string;      // ISO date string
  endDate?: string;        // ISO date string
  minPrice?: number;       // Minimum trade price
  maxPrice?: number;       // Maximum trade price
}
```

**Success Response (200):**
```typescript
{
  trades: Array<{
    _id: string;
    symbol: string;
    buyOrderId: string;
    sellOrderId: string;
    buyUserId: string;             // Buyer user ID
    sellUserId: string;            // Seller user ID
    price: number;                 // Execution price
    quantity: number;              // Traded quantity
    value: number;                 // Total value (price * quantity)
    createdAt: string;             // Execution timestamp
  }>;
  pagination: {
    currentPage: number;
    totalPages: number;
    totalTrades: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
  summary: {
    totalVolume: number;           // Total traded quantity
    totalValue: number;            // Total traded value
    averagePrice: number;          // Volume-weighted average price
    priceRange: {
      high: number;
      low: number;
    };
  };
}
```

---

### 2.4 Get All Trades (Admin)
**Endpoint:** `GET /orders/trades`

**Purpose:** Retrieve all trades across all markets (admin only)

**Query Parameters:**
```typescript
{
  page?: number;           // Page number (default: 1)
  limit?: number;          // Items per page (default: 50)
  symbol?: string;         // Filter by symbol
  userId?: string;         // Filter by user ID (buyer or seller)
  startDate?: string;      // ISO date string
  endDate?: string;        // ISO date string
}
```

**Success Response (200):** Same as 2.3 but includes all symbols

---

### 2.5 Get Market Statistics
**Endpoint:** `GET /orders/stats/{symbol}`

**Purpose:** Get 24-hour market statistics for a symbol

**Path Parameters:**
```typescript
{
  symbol: string;          // Trading symbol
}
```

**Success Response (200):**
```typescript
{
  symbol: string;
  lastPrice: number;               // Last trade price
  change24h: number;               // 24h price change percentage
  volume24h: number;               // 24h trading volume
  value24h: number;                // 24h trading value
  high24h: number;                 // 24h high price
  low24h: number;                  // 24h low price
  openPrice: number;               // Opening price 24h ago
  closePrice: number;              // Current/last price
  trades24h: number;               // Number of trades in 24h
  vwap24h: number;                 // Volume-weighted average price
  lastTradeAt?: string;            // Last trade timestamp
  marketCap?: number;              // Total market value (if applicable)
  updatedAt: string;               // Statistics last updated
}
```

---

## 3. Real-time Data Endpoints (Future WebSocket)

### 3.1 WebSocket Connection (Planned)
**Endpoint:** `WS /orders/stream`

**Purpose:** Real-time order book and trade updates

**Subscription Messages:**
```typescript
// Subscribe to order book updates
{
  type: 'subscribe';
  channel: 'orderbook';
  symbol: string;
}

// Subscribe to trade updates
{
  type: 'subscribe';
  channel: 'trades';
  symbol: string;
}

// Subscribe to user order updates
{
  type: 'subscribe';
  channel: 'user_orders';
}
```

**Server Messages:**
```typescript
// Order book update
{
  type: 'orderbook_update';
  symbol: string;
  data: OrderBookData; // Same as GET /orders/orderbook/{symbol}
}

// New trade
{
  type: 'trade';
  symbol: string;
  data: TradeData; // Same as trade object in trade history
}

// User order update
{
  type: 'order_update';
  data: OrderData; // Updated order object
}
```

---

## 4. Error Handling Standards

### HTTP Status Codes
- `200` - Success
- `201` - Created (new order)
- `400` - Bad Request (invalid parameters)
- `401` - Unauthorized (no/invalid token)
- `403` - Forbidden (insufficient permissions)
- `404` - Not Found (order/market not found)
- `409` - Conflict (order state conflict)
- `422` - Unprocessable Entity (validation errors)
- `429` - Too Many Requests (rate limiting)
- `500` - Internal Server Error

### Error Response Format
```typescript
{
  message: string;                 // Human-readable error message
  code?: string;                   // Error code for programmatic handling
  errors?: string[] | object;      // Detailed validation errors
  timestamp: string;               // ISO timestamp
  path: string;                    // Request path
}
```

---

## 5. Rate Limiting

### Limits
- **Order Placement**: 10 requests per minute per user
- **Market Data**: 60 requests per minute per user
- **Order Book**: 30 requests per minute per user
- **WebSocket**: 1 connection per user

### Headers
```
X-RateLimit-Limit: 60
X-RateLimit-Remaining: 45
X-RateLimit-Reset: 1629789600
```

---

## 6. Data Validation Rules

### Order Validation
- `userId`: Must be valid MongoDB ObjectId
- `productId`: Must exist in products collection
- `symbol`: Must match pattern `[A-Z0-9-]+`
- `side`: Must be 'BUY' or 'SELL'
- `orderType`: Must be 'MARKET' or 'LIMIT'
- `price`: Required for LIMIT orders, must be > 0, max 2 decimal places
- `quantity`: Must be positive integer, respect minimum trade size

### Symbol Format
```
{PRODUCT_NAME}-{QUALITY}-{PACKAGING}
Examples:
- TURMERIC-AAA-25KG
- PEPPER-PREMIUM-50KG
- CARDAMOM-GRADE1-10KG
```

---

## 7. Performance Requirements

### Response Times
- Order placement: < 500ms
- Order book retrieval: < 200ms
- Trade history: < 300ms
- Market statistics: < 100ms

### Throughput
- Support 1000+ concurrent users
- Handle 100+ orders per second
- Process 500+ market data requests per second

---

## 8. Testing Endpoints

### Health Check
**Endpoint:** `GET /health`
**Response:**
```typescript
{
  status: 'healthy';
  timestamp: string;
  services: {
    database: 'connected' | 'disconnected';
    redis: 'connected' | 'disconnected';
    matching_engine: 'active' | 'inactive';
  };
}
```

### Mock Data Generation (Development)
**Endpoint:** `POST /orders/mock`
**Purpose:** Generate mock orders and trades for testing
**Body:**
```typescript
{
  symbol: string;
  orderCount: number;      // Number of orders to create
  tradeCount: number;      // Number of trades to simulate
  priceRange: {
    min: number;
    max: number;
  };
}
```

This API specification provides complete requirements for implementing a professional trading orderbook interface with real-time capabilities, comprehensive error handling, and scalable architecture.
