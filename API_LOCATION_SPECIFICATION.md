# 🔌 API Specification: Location-Based Trading System

## 📋 API Overview

This document provides the exact API specifications for integrating the location-based trading system into your frontend application.

---

## 🔧 Updated Endpoints

### **1. Create Order**
**Endpoint:** `POST /orderbook/orders`

#### Request Body Schema:
```typescript
interface CreateOrderDto {
  productId: string;
  productListingId?: string;
  symbol?: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  price: number;
  type: 'MARKET' | 'LIMIT';
  location?: string; // 🆕 NEW FIELD - Optional location preference
}
```

#### Request Examples:
```json
// Buy order with location preference
{
  "productId": "60f1b2b3c4a5d6e7f8g9h0i1",
  "side": "BUY",
  "quantity": 100,
  "price": 25.50,
  "type": "LIMIT",
  "location": "New York Warehouse"
}

// Buy order without location (best price search)
{
  "productId": "60f1b2b3c4a5d6e7f8g9h0i1", 
  "side": "BUY",
  "quantity": 100,
  "price": 25.50,
  "type": "LIMIT"
}

// Sell order (location recommended but optional)
{
  "productId": "60f1b2b3c4a5d6e7f8g9h0i1",
  "productListingId": "60f1b2b3c4a5d6e7f8g9h0i2",
  "side": "SELL", 
  "quantity": 50,
  "price": 24.75,
  "type": "LIMIT",
  "location": "Chicago Warehouse"
}
```

#### Response Schema:
```typescript
interface CreateOrderResponse {
  success: boolean;
  message: string;
  order: {
    _id: string;
    productId: string;
    symbol: string;
    side: 'BUY' | 'SELL';
    quantity: number;
    price: number;
    type: string;
    location?: string; // 🆕 Location if specified
    status: 'PENDING' | 'PARTIALLY_FILLED' | 'FILLED' | 'CANCELLED';
    filledQuantity: number;
    remainingQuantity: number;
    createdAt: string;
    updatedAt: string;
  };
}
```

---

### **2. Get Orderbook**
**Endpoint:** `GET /orderbook/{symbol}`

#### Response Schema:
```typescript
interface OrderbookResponse {
  symbol: string;
  buyOrders: Array<{
    _id: string;
    price: number;
    quantity: number;
    remainingQuantity: number;
    location?: string; // 🆕 Location information
    userId: string;
    createdAt: string;
  }>;
  sellOrders: Array<{
    _id: string;
    price: number;
    quantity: number;
    remainingQuantity: number;
    location?: string; // 🆕 Location information
    userId: string;
    createdAt: string;
  }>;
  locationData?: { // 🆕 Location availability summary
    availableLocations: string[];
    buyLocationCount: Record<string, number>;
    sellLocationCount: Record<string, number>;
  };
}
```

#### Response Example:
```json
{
  "symbol": "WHEAT_GRADE_A",
  "buyOrders": [
    {
      "_id": "60f1b2b3c4a5d6e7f8g9h0i3",
      "price": 25.50,
      "quantity": 100,
      "remainingQuantity": 100,
      "location": "New York Warehouse",
      "userId": "60f1b2b3c4a5d6e7f8g9h0i4",
      "createdAt": "2025-10-07T15:30:00Z"
    },
    {
      "_id": "60f1b2b3c4a5d6e7f8g9h0i5",
      "price": 25.25,
      "quantity": 50,
      "remainingQuantity": 50,
      "location": null,
      "userId": "60f1b2b3c4a5d6e7f8g9h0i6", 
      "createdAt": "2025-10-07T15:35:00Z"
    }
  ],
  "sellOrders": [
    {
      "_id": "60f1b2b3c4a5d6e7f8g9h0i7",
      "price": 24.75,
      "quantity": 75,
      "remainingQuantity": 75,
      "location": "Chicago Warehouse",
      "userId": "60f1b2b3c4a5d6e7f8g9h0i8",
      "createdAt": "2025-10-07T15:25:00Z"
    }
  ],
  "locationData": {
    "availableLocations": ["New York Warehouse", "Chicago Warehouse"],
    "buyLocationCount": {
      "New York Warehouse": 1,
      "No Location": 1
    },
    "sellLocationCount": {
      "Chicago Warehouse": 1
    }
  }
}
```

---

### **3. Get Trade History**
**Endpoint:** `GET /orderbook/trades/{symbol}?page=1&limit=50`

#### Response Schema:
```typescript
interface TradeHistoryResponse {
  trades: Array<{
    _id: string;
    symbol: string;
    quantity: number; 
    price: number;
    buyOrderId: string;
    sellOrderId: string;
    buyUserId: string;
    sellUserId: string;
    buyLocation?: string; // 🆕 Buyer's location preference
    sellLocation?: string; // 🆕 Seller's warehouse location
    tradeType: 'SAME_LOCATION' | 'CROSS_LOCATION' | 'BEST_PRICE'; // 🆕 Trade classification
    createdAt: string;
  }>;
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}
```

#### Response Example:
```json
{
  "trades": [
    {
      "_id": "60f1b2b3c4a5d6e7f8g9h0i9",
      "symbol": "WHEAT_GRADE_A",
      "quantity": 50,
      "price": 24.75,
      "buyOrderId": "60f1b2b3c4a5d6e7f8g9h0i3",
      "sellOrderId": "60f1b2b3c4a5d6e7f8g9h0i7",
      "buyUserId": "60f1b2b3c4a5d6e7f8g9h0i4",
      "sellUserId": "60f1b2b3c4a5d6e7f8g9h0i8",
      "buyLocation": "New York Warehouse",
      "sellLocation": "Chicago Warehouse", 
      "tradeType": "CROSS_LOCATION",
      "createdAt": "2025-10-07T15:40:00Z"
    },
    {
      "_id": "60f1b2b3c4a5d6e7f8g9h0ia",
      "symbol": "WHEAT_GRADE_A",
      "quantity": 25,
      "price": 25.00,
      "buyOrderId": "60f1b2b3c4a5d6e7f8g9h0i5",
      "sellOrderId": "60f1b2b3c4a5d6e7f8g9h0ib",
      "buyUserId": "60f1b2b3c4a5d6e7f8g9h0i6",
      "sellUserId": "60f1b2b3c4a5d6e7f8g9h0ic",
      "buyLocation": null,
      "sellLocation": "Los Angeles Warehouse",
      "tradeType": "BEST_PRICE",
      "createdAt": "2025-10-07T15:45:00Z"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 50,
    "total": 2,
    "pages": 1
  }
}
```

---

## 🔄 WebSocket Events

### **1. Orderbook Updates**
**Event:** `orderbookUpdate`

#### Payload Schema:
```typescript
interface OrderbookUpdateEvent {
  symbol: string;
  buyOrders: OrderSummary[];
  sellOrders: OrderSummary[];
  locationData: {
    availableLocations: string[];
    buyLocationCount: Record<string, number>;
    sellLocationCount: Record<string, number>;
  };
  timestamp: string;
}

interface OrderSummary {
  _id: string;
  price: number;
  quantity: number;
  remainingQuantity: number;
  location?: string;
  userId: string;
}
```

#### Frontend Handling:
```javascript
socket.on('orderbookUpdate', (data) => {
  console.log('📊 Orderbook updated with location data:', data);
  
  // Update your orderbook state
  setOrderbook(prev => ({
    ...prev,
    [data.symbol]: {
      buys: data.buyOrders,
      sells: data.sellOrders,
      locations: data.locationData
    }
  }));
});
```

### **2. Trade Executed**
**Event:** `tradeExecuted`

#### Payload Schema:
```typescript
interface TradeExecutedEvent {
  _id: string;
  symbol: string;
  quantity: number;
  price: number;
  buyOrderId: string;
  sellOrderId: string;
  buyLocation?: string;
  sellLocation?: string;
  tradeType: 'SAME_LOCATION' | 'CROSS_LOCATION' | 'BEST_PRICE';
  timestamp: string;
}
```

#### Frontend Handling:
```javascript
socket.on('tradeExecuted', (trade) => {
  console.log('✅ Trade executed:', trade);
  
  // Show location-specific notification
  const notificationConfig = {
    'SAME_LOCATION': {
      icon: '🎯',
      title: 'Same-Location Trade',
      color: 'green'
    },
    'CROSS_LOCATION': {
      icon: '🌍', 
      title: 'Cross-Location Trade',
      color: 'blue'
    },
    'BEST_PRICE': {
      icon: '💰',
      title: 'Best Price Match',
      color: 'purple'
    }
  };
  
  const config = notificationConfig[trade.tradeType];
  showNotification({
    icon: config.icon,
    title: config.title,
    message: `${trade.quantity} units at $${trade.price}`,
    color: config.color
  });
});
```

---

## 🎯 Location Management

### **Get Available Locations**
**Endpoint:** `GET /orderbook/locations/{symbol}`

#### Response Schema:
```typescript
interface LocationsResponse {
  symbol: string;
  availableLocations: string[];
  locationStats: Array<{
    location: string;
    buyOrderCount: number;
    sellOrderCount: number;
    totalVolume: number;
    avgPrice: number;
  }>;
}
```

### **Location-Based Filtering**
**Endpoint:** `GET /orderbook/trades/{symbol}?location=Chicago%20Warehouse&tradeType=SAME_LOCATION`

#### Query Parameters:
- `location`: Filter by specific warehouse location
- `tradeType`: Filter by trade type (`SAME_LOCATION`, `CROSS_LOCATION`, `BEST_PRICE`)
- `dateFrom`: Start date for filtering
- `dateTo`: End date for filtering

---

## 🛠️ Error Handling

### **Location-Related Errors**

#### Invalid Location:
```json
{
  "success": false,
  "error": "INVALID_LOCATION",
  "message": "The specified location 'Invalid Warehouse' is not available for this product",
  "availableLocations": ["New York Warehouse", "Chicago Warehouse", "Los Angeles Warehouse"]
}
```

#### No Inventory at Location:
```json
{
  "success": false,
  "error": "NO_INVENTORY_AT_LOCATION", 
  "message": "No inventory available at 'New York Warehouse' for this product",
  "suggestedLocations": ["Chicago Warehouse", "Los Angeles Warehouse"]
}
```

---

## 📊 Response Status Codes

| Code | Description | When It Occurs |
|------|-------------|----------------|
| `200` | Success | Order created/retrieved successfully |
| `400` | Bad Request | Invalid location or missing required fields |
| `404` | Not Found | Symbol or location not found |
| `409` | Conflict | Order conflicts with existing location constraints |
| `500` | Server Error | Internal matching engine error |

---

## 🧪 Testing with cURL

### **Create Location-Specific Buy Order:**
```bash
curl -X POST http://localhost:3000/orderbook/orders \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "productId": "60f1b2b3c4a5d6e7f8g9h0i1",
    "side": "BUY",
    "quantity": 100,
    "price": 25.50,
    "type": "LIMIT",
    "location": "New York Warehouse"
  }'
```

### **Create Global Buy Order (Best Price):**
```bash
curl -X POST http://localhost:3000/orderbook/orders \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "productId": "60f1b2b3c4a5d6e7f8g9h0i1",
    "side": "BUY", 
    "quantity": 100,
    "price": 25.50,
    "type": "LIMIT"
  }'
```

### **Get Location-Filtered Trades:**
```bash
curl "http://localhost:3000/orderbook/trades/WHEAT_GRADE_A?location=Chicago%20Warehouse&tradeType=SAME_LOCATION" \
  -H "Authorization: Bearer YOUR_TOKEN"
```

---

## 🔍 Development Tools

### **TypeScript Types File:**
```typescript
// types/location-trading.ts
export interface LocationOrder {
  _id: string;
  productId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  price: number;
  location?: string;
  status: OrderStatus;
  filledQuantity: number;
  remainingQuantity: number;
  createdAt: string;
  updatedAt: string;
}

export interface LocationTrade {
  _id: string;
  symbol: string;
  quantity: number;
  price: number;
  buyLocation?: string;
  sellLocation?: string;
  tradeType: 'SAME_LOCATION' | 'CROSS_LOCATION' | 'BEST_PRICE';
  createdAt: string;
}

export interface LocationStats {
  location: string;
  buyOrderCount: number;
  sellOrderCount: number;
  totalVolume: number;
  avgPrice: number;
  sameLocationTrades: number;
  crossLocationTrades: number;
}
```

### **API Service Example:**
```typescript
// services/location-trading.service.ts
class LocationTradingService {
  async createOrder(orderData: CreateOrderDto): Promise<CreateOrderResponse> {
    return await api.post('/orderbook/orders', orderData);
  }
  
  async getOrderbook(symbol: string): Promise<OrderbookResponse> {
    return await api.get(`/orderbook/${symbol}`);
  }
  
  async getLocationStats(symbol: string): Promise<LocationsResponse> {
    return await api.get(`/orderbook/locations/${symbol}`);
  }
  
  async getTradeHistory(
    symbol: string, 
    filters?: {
      location?: string;
      tradeType?: string;
      page?: number;
      limit?: number;
    }
  ): Promise<TradeHistoryResponse> {
    const params = new URLSearchParams(filters as any);
    return await api.get(`/orderbook/trades/${symbol}?${params}`);
  }
}
```

---

## 🚀 Ready for Integration!

This API specification provides everything your frontend team needs to implement the location-based trading system. The backend is fully functional and ready to handle all these endpoints and WebSocket events.

**Key Integration Points:**
1. ✅ **Order Creation**: Add location field to forms
2. ✅ **Orderbook Display**: Show location badges and priorities  
3. ✅ **Trade History**: Display location flow and trade types
4. ✅ **Real-time Updates**: Handle location-aware WebSocket events
5. ✅ **Analytics**: Build location-based dashboards

The system intelligently handles:
- 🎯 **Location-specific matching** for buyers with preferences
- 💰 **Global best-price matching** for buyers without location
- 🌍 **Cross-location trades** when beneficial
- 📊 **Comprehensive location analytics** and reporting