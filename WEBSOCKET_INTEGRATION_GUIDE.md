# 🚀 WebSocket Integration Guide for Frontend Developers

## Overview

This document provides complete instructions for integrating real-time WebSocket functionality into the frontend application, replacing traditional REST API calls with live data streams for orderbook, trades, and market statistics.

## Table of Contents

1. [WebSocket Connection Setup](#websocket-connection-setup)
2. [Authentication](#authentication)
3. [Orderbook Integration](#orderbook-integration)
4. [Trade Updates](#trade-updates)
5. [Market Statistics](#market-statistics)
6. [Error Handling](#error-handling)
7. [Migration from REST APIs](#migration-from-rest-apis)
8. [Code Examples](#code-examples)
9. [Testing](#testing)
10. [Performance Considerations](#performance-considerations)

---

## WebSocket Connection Setup

### Installation

```bash
npm install socket.io-client
# or
yarn add socket.io-client
```

### Basic Connection

```typescript
import { io, Socket } from 'socket.io-client';

class OrderbookWebSocket {
  private socket: Socket | null = null;
  private token: string;

  constructor(token: string) {
    this.token = token;
  }

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.socket = io('http://localhost:5000/orderbook', {
        auth: { token: this.token },
        transports: ['websocket'], // Force WebSocket transport
      });

      this.socket.on('connect', () => {
        console.log('Connected to orderbook WebSocket');
        resolve();
      });

      this.socket.on('connect_error', (error) => {
        console.error('Connection failed:', error);
        reject(error);
      });

      this.socket.on('error', (error) => {
        console.error('WebSocket error:', error);
      });
    });
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
  }
}
```

---

## Authentication

### JWT Token Setup

The WebSocket connection requires a valid JWT token for authentication:

```typescript
// Get token from your auth system
const token = localStorage.getItem('authToken') || sessionStorage.getItem('authToken');

// Initialize WebSocket with token
const orderbookWS = new OrderbookWebSocket(token);
```

### Authentication Events

```typescript
socket.on('connected', (data) => {
  console.log('Authentication successful:', data);
  // { message: 'Connected to orderbook WebSocket', userId: '...', email: '...' }
});

socket.on('error', (error) => {
  if (error.message === 'Authentication required' || error.message === 'Invalid authentication token') {
    // Handle authentication failure
    handleAuthError();
  }
});
```

---

## Orderbook Integration

### Subscribe to Orderbook Updates

**Replace this REST API call:**
```typescript
// OLD: REST API
const response = await fetch(`/api/orders/orderbook/${symbol}`);
const orderbook = await response.json();
```

**With this WebSocket subscription:**
```typescript
// NEW: WebSocket
class OrderbookManager {
  private socket: Socket;
  private currentSymbol: string | null = null;

  subscribeToOrderbook(symbol: string): void {
    if (this.currentSymbol === symbol) return;
    
    // Unsubscribe from previous symbol
    if (this.currentSymbol) {
      this.socket.emit('unsubscribe_orderbook', { symbol: this.currentSymbol });
    }

    // Subscribe to new symbol
    this.socket.emit('subscribe_orderbook', { symbol });
    this.currentSymbol = symbol;
  }

  setupOrderbookListeners(): void {
    this.socket.on('subscribed', (data) => {
      console.log(`Subscribed to ${data.symbol} orderbook`);
    });

    this.socket.on('orderbook_update', (data) => {
      this.handleOrderbookUpdate(data.orderbook);
    });
  }

  private handleOrderbookUpdate(orderbook: OrderbookData): void {
    // Update your state management (Redux, Zustand, etc.)
    this.updateOrderbookState(orderbook);
  }
}
```

### Orderbook Data Structure

```typescript
interface OrderbookData {
  symbol: string;
  bids: PriceLevel[];
  asks: PriceLevel[];
  spread?: {
    absolute: number;
    percentage: number;
  };
  lastUpdate: string;
}

interface PriceLevel {
  price: number;
  quantity: number;
  count: number;
  cumulative: number;
}
```

### React Component Example

```tsx
import React, { useState, useEffect } from 'react';

const OrderbookComponent: React.FC<{ symbol: string }> = ({ symbol }) => {
  const [orderbook, setOrderbook] = useState<OrderbookData | null>(null);
  const [socket, setSocket] = useState<Socket | null>(null);

  useEffect(() => {
    // Initialize WebSocket connection
    const initWebSocket = async () => {
      const token = getAuthToken();
      const ws = new OrderbookWebSocket(token);
      await ws.connect();
      setSocket(ws.socket);
    };

    initWebSocket();
  }, []);

  useEffect(() => {
    if (!socket || !symbol) return;

    // Subscribe to orderbook updates
    socket.emit('subscribe_orderbook', { symbol });

    const handleOrderbookUpdate = (data: { orderbook: OrderbookData }) => {
      setOrderbook(data.orderbook);
    };

    socket.on('orderbook_update', handleOrderbookUpdate);

    return () => {
      socket.off('orderbook_update', handleOrderbookUpdate);
      socket.emit('unsubscribe_orderbook', { symbol });
    };
  }, [socket, symbol]);

  return (
    <div className="orderbook">
      <div className="asks">
        <h3>Asks (Sell Orders)</h3>
        {orderbook?.asks.map((ask, index) => (
          <div key={index} className="price-level">
            ${ask.price} × {ask.quantity} ({ask.count} orders)
          </div>
        ))}
      </div>
      
      <div className="spread">
        {orderbook?.spread && (
          <div>Spread: ${orderbook.spread.absolute} ({orderbook.spread.percentage}%)</div>
        )}
      </div>
      
      <div className="bids">
        <h3>Bids (Buy Orders)</h3>
        {orderbook?.bids.map((bid, index) => (
          <div key={index} className="price-level">
            ${bid.price} × {bid.quantity} ({bid.count} orders)
          </div>
        ))}
      </div>
    </div>
  );
};
```

---

## Trade Updates

### Subscribe to Trade Updates

**Replace this REST API call:**
```typescript
// OLD: REST API
const response = await fetch(`/api/orders/trades/${symbol}`);
const trades = await response.json();
```

**With this WebSocket subscription:**
```typescript
class TradeManager {
  private socket: Socket;
  private trades: Trade[] = [];

  subscribeToTrades(symbol: string): void {
    this.socket.emit('subscribe_trades', { symbol });
  }

  setupTradeListeners(): void {
    this.socket.on('subscribed_trades', (data) => {
      console.log(`Subscribed to ${data.symbol} trades`);
    });

    this.socket.on('recent_trades', (data) => {
      this.trades = data.trades;
      this.updateTradeHistory();
    });

    this.socket.on('trade_update', (data) => {
      // Add new trade to the beginning of the list
      this.trades.unshift(data.trade);
      this.updateTradeHistory();
    });
  }

  private updateTradeHistory(): void {
    // Update your UI with new trade data
    this.renderTradeHistory(this.trades.slice(0, 50)); // Show last 50 trades
  }
}
```

### Trade Data Structure

```typescript
interface Trade {
  _id: string;
  symbol: string;
  buyOrderId: string;
  sellOrderId: string;
  price: number;
  quantity: number;
  timestamp: string;
}
```

---

## Market Statistics

### Subscribe to Market Stats

**Replace this REST API call:**
```typescript
// OLD: REST API
const response = await fetch(`/api/orders/market-stats/${productId}`);
const stats = await response.json();
```

**With this WebSocket subscription:**
```typescript
class MarketStatsManager {
  private socket: Socket;

  getMarketStats(symbol?: string): void {
    this.socket.emit('get_market_stats', { symbol });
  }

  setupMarketStatsListeners(): void {
    this.socket.on('market_stats', (data) => {
      this.updateMarketStats(data.stats);
    });

    this.socket.on('market_stats_update', (data) => {
      // Real-time updates when stats change
      this.updateMarketStats(data.stats);
    });

    this.socket.on('market_stats_all', (data) => {
      // All market statistics
      this.updateAllMarketStats(data.stats);
    });
  }

  private updateMarketStats(stats: MarketStats): void {
    // Update your dashboard/ticker with new stats
    this.renderMarketStats(stats);
  }
}
```

### Market Stats Data Structure

```typescript
interface MarketStats {
  symbol: string;
  lastPrice: number;
  change24h: number;
  changePercent24h: number;
  high24h: number;
  low24h: number;
  volume24h: number;
  openPrice: number;
  high52w: number;
  low52w: number;
  lastUpdate: string | null;
  totalTrades: number;
  trades24h: number;
}
```

---

## Error Handling

### Connection Error Handling

```typescript
class WebSocketManager {
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;
  private reconnectDelay = 1000;

  setupErrorHandling(): void {
    this.socket.on('connect_error', (error) => {
      console.error('Connection error:', error);
      this.handleReconnection();
    });

    this.socket.on('disconnect', (reason) => {
      console.log('Disconnected:', reason);
      if (reason === 'io server disconnect') {
        // Server initiated disconnect, don't reconnect automatically
        this.handleServerDisconnect();
      } else {
        // Network issue, attempt reconnection
        this.handleReconnection();
      }
    });

    this.socket.on('error', (error) => {
      console.error('Socket error:', error);
      this.handleSocketError(error);
    });
  }

  private handleReconnection(): void {
    if (this.reconnectAttempts < this.maxReconnectAttempts) {
      this.reconnectAttempts++;
      setTimeout(() => {
        console.log(`Reconnection attempt ${this.reconnectAttempts}`);
        this.socket.connect();
      }, this.reconnectDelay * this.reconnectAttempts);
    } else {
      console.error('Max reconnection attempts reached');
      this.showConnectionError();
    }
  }

  private handleSocketError(error: any): void {
    if (error.message === 'Authentication required' || error.message === 'Invalid authentication token') {
      // Redirect to login or refresh token
      this.handleAuthenticationError();
    }
  }
}
```

---

## Migration from REST APIs

### API Replacement Guide

| REST Endpoint | WebSocket Event | Migration Notes |
|---------------|-----------------|-----------------|
| `GET /orders/orderbook/:symbol` | `subscribe_orderbook` → `orderbook_update` | Real-time updates instead of polling |
| `GET /orders/trades/:symbol` | `subscribe_trades` → `trade_update` | Live trade feed |
| `GET /orders/market-stats/:productId` | `get_market_stats` → `market_stats` | On-demand + real-time updates |
| `GET /orders/stats/:symbol` | `get_market_stats` → `market_stats_update` | Auto-updating stats |

### Migration Steps

1. **Phase 1: Parallel Implementation**
   ```typescript
   // Run both REST and WebSocket in parallel
   const useWebSocket = process.env.REACT_APP_USE_WEBSOCKET === 'true';
   
   if (useWebSocket) {
     subscribeToOrderbook(symbol);
   } else {
     pollOrderbookAPI(symbol);
   }
   ```

2. **Phase 2: Feature Flag**
   ```typescript
   // Use feature flags to toggle between implementations
   const shouldUseWebSocket = featureFlags.websocketOrderbook;
   ```

3. **Phase 3: Full Migration**
   ```typescript
   // Remove REST API calls completely
   // Keep only WebSocket implementation
   ```

---

## Code Examples

### Complete React Hook Example

```tsx
import { useEffect, useState, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';

interface UseOrderbookWebSocketProps {
  symbol: string;
  token: string;
}

export const useOrderbookWebSocket = ({ symbol, token }: UseOrderbookWebSocketProps) => {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [orderbook, setOrderbook] = useState<OrderbookData | null>(null);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [marketStats, setMarketStats] = useState<MarketStats | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Initialize connection
  useEffect(() => {
    const newSocket = io('http://localhost:5000/orderbook', {
      auth: { token },
    });

    newSocket.on('connect', () => {
      setIsConnected(true);
      setError(null);
    });

    newSocket.on('disconnect', () => {
      setIsConnected(false);
    });

    newSocket.on('error', (err) => {
      setError(err.message);
    });

    newSocket.on('orderbook_update', (data) => {
      setOrderbook(data.orderbook);
    });

    newSocket.on('trade_update', (data) => {
      setTrades(prev => [data.trade, ...prev.slice(0, 49)]);
    });

    newSocket.on('recent_trades', (data) => {
      setTrades(data.trades);
    });

    newSocket.on('market_stats', (data) => {
      setMarketStats(data.stats);
    });

    newSocket.on('market_stats_update', (data) => {
      setMarketStats(data.stats);
    });

    setSocket(newSocket);

    return () => {
      newSocket.close();
    };
  }, [token]);

  // Subscribe to symbol
  useEffect(() => {
    if (socket && symbol && isConnected) {
      socket.emit('subscribe_orderbook', { symbol });
      socket.emit('subscribe_trades', { symbol });
      socket.emit('get_market_stats', { symbol });
    }

    return () => {
      if (socket && symbol) {
        socket.emit('unsubscribe_orderbook', { symbol });
      }
    };
  }, [socket, symbol, isConnected]);

  const refreshMarketStats = useCallback(() => {
    if (socket && symbol) {
      socket.emit('get_market_stats', { symbol });
    }
  }, [socket, symbol]);

  return {
    orderbook,
    trades,
    marketStats,
    isConnected,
    error,
    refreshMarketStats,
  };
};
```

### Vue.js Composition API Example

```typescript
import { ref, onMounted, onUnmounted, watch } from 'vue';
import { io, Socket } from 'socket.io-client';

export function useOrderbookWebSocket(symbol: string, token: string) {
  const socket = ref<Socket | null>(null);
  const orderbook = ref<OrderbookData | null>(null);
  const trades = ref<Trade[]>([]);
  const marketStats = ref<MarketStats | null>(null);
  const isConnected = ref(false);

  const connect = () => {
    socket.value = io('http://localhost:5000/orderbook', {
      auth: { token },
    });

    socket.value.on('connect', () => {
      isConnected.value = true;
    });

    socket.value.on('disconnect', () => {
      isConnected.value = false;
    });

    socket.value.on('orderbook_update', (data) => {
      orderbook.value = data.orderbook;
    });

    socket.value.on('trade_update', (data) => {
      trades.value.unshift(data.trade);
      if (trades.value.length > 50) {
        trades.value = trades.value.slice(0, 50);
      }
    });

    socket.value.on('market_stats_update', (data) => {
      marketStats.value = data.stats;
    });
  };

  const subscribe = () => {
    if (socket.value && symbol) {
      socket.value.emit('subscribe_orderbook', { symbol });
      socket.value.emit('subscribe_trades', { symbol });
      socket.value.emit('get_market_stats', { symbol });
    }
  };

  watch(() => symbol, () => {
    if (socket.value && isConnected.value) {
      subscribe();
    }
  });

  onMounted(() => {
    connect();
  });

  onUnmounted(() => {
    if (socket.value) {
      socket.value.close();
    }
  });

  return {
    orderbook,
    trades,
    marketStats,
    isConnected,
  };
}
```

---

## Testing

### WebSocket Test Client

```html
<!DOCTYPE html>
<html>
<head>
    <title>WebSocket Test Client</title>
    <script src="https://cdn.socket.io/4.7.2/socket.io.min.js"></script>
</head>
<body>
    <div>
        <input type="text" id="token" placeholder="JWT Token">
        <button onclick="connect()">Connect</button>
        <button onclick="subscribe()">Subscribe TEA-BO-001</button>
    </div>
    <div id="output"></div>

    <script>
        let socket = null;

        function connect() {
            const token = document.getElementById('token').value;
            socket = io('http://localhost:5000/orderbook', {
                auth: { token }
            });

            socket.on('connect', () => log('Connected'));
            socket.on('orderbook_update', (data) => log('Orderbook: ' + JSON.stringify(data)));
            socket.on('trade_update', (data) => log('Trade: ' + JSON.stringify(data)));
        }

        function subscribe() {
            if (socket) {
                socket.emit('subscribe_orderbook', { symbol: 'TEA-BO-001' });
                socket.emit('subscribe_trades', { symbol: 'TEA-BO-001' });
            }
        }

        function log(message) {
            document.getElementById('output').innerHTML += message + '<br>';
        }
    </script>
</body>
</html>
```

### Unit Test Example

```typescript
import { io, Socket } from 'socket.io-client';

describe('OrderbookWebSocket', () => {
  let socket: Socket;
  const testToken = 'your-test-jwt-token';

  beforeEach((done) => {
    socket = io('http://localhost:5000/orderbook', {
      auth: { token: testToken },
    });
    socket.on('connect', done);
  });

  afterEach(() => {
    socket.close();
  });

  it('should receive orderbook updates', (done) => {
    socket.emit('subscribe_orderbook', { symbol: 'TEA-BO-001' });
    
    socket.on('orderbook_update', (data) => {
      expect(data.orderbook).toBeDefined();
      expect(data.orderbook.symbol).toBe('TEA-BO-001');
      done();
    });
  });

  it('should receive trade updates', (done) => {
    socket.emit('subscribe_trades', { symbol: 'TEA-BO-001' });
    
    socket.on('trade_update', (data) => {
      expect(data.trade).toBeDefined();
      expect(data.trade.price).toBeGreaterThan(0);
      done();
    });
  });
});
```

---

## Performance Considerations

### 1. **Connection Management**
```typescript
// Use a single WebSocket connection per user session
class WebSocketService {
  private static instance: WebSocketService;
  private socket: Socket | null = null;

  static getInstance(): WebSocketService {
    if (!WebSocketService.instance) {
      WebSocketService.instance = new WebSocketService();
    }
    return WebSocketService.instance;
  }
}
```

### 2. **Subscription Management**
```typescript
// Unsubscribe from unused symbols to reduce bandwidth
const subscriptionManager = {
  activeSymbols: new Set<string>(),
  
  subscribe(symbol: string) {
    if (!this.activeSymbols.has(symbol)) {
      socket.emit('subscribe_orderbook', { symbol });
      this.activeSymbols.add(symbol);
    }
  },
  
  unsubscribe(symbol: string) {
    if (this.activeSymbols.has(symbol)) {
      socket.emit('unsubscribe_orderbook', { symbol });
      this.activeSymbols.delete(symbol);
    }
  }
};
```

### 3. **Data Throttling**
```typescript
// Throttle updates to prevent UI overload
const throttledUpdate = throttle((data) => {
  updateOrderbookUI(data);
}, 100); // Update max once per 100ms

socket.on('orderbook_update', throttledUpdate);
```

### 4. **Memory Management**
```typescript
// Limit trade history to prevent memory leaks
const MAX_TRADES = 100;

socket.on('trade_update', (data) => {
  trades.unshift(data.trade);
  if (trades.length > MAX_TRADES) {
    trades.splice(MAX_TRADES);
  }
});
```

---

## Deployment Configuration

### Environment Variables
```bash
# Frontend .env
REACT_APP_WEBSOCKET_URL=ws://localhost:5000
REACT_APP_WEBSOCKET_NAMESPACE=/orderbook

# Production
REACT_APP_WEBSOCKET_URL=wss://api.yourapp.com
REACT_APP_WEBSOCKET_NAMESPACE=/orderbook
```

### CORS Configuration
Make sure your backend allows WebSocket connections from your frontend domain:

```typescript
// Backend configuration
@WebSocketGateway({
  cors: {
    origin: process.env.FRONTEND_URL || "http://localhost:3000",
    methods: ["GET", "POST"],
    credentials: true,
  },
  namespace: '/orderbook',
})
```

---

## Support and Troubleshooting

### Common Issues

1. **Authentication Failures**
   - Ensure JWT token is valid and not expired
   - Check token format in WebSocket auth

2. **Connection Drops**
   - Implement reconnection logic
   - Handle network interruptions gracefully

3. **Missing Updates**
   - Verify subscription to correct symbols
   - Check if server is broadcasting updates

### Debug Mode
```typescript
// Enable debug logging
localStorage.debug = 'socket.io-client:socket';

// Or in code
const socket = io('http://localhost:5000/orderbook', {
  auth: { token },
  forceNew: true,
  timeout: 5000,
});
```

---

This guide provides everything needed to migrate from REST APIs to real-time WebSocket connections. The WebSocket implementation offers better performance, real-time updates, and reduced server load compared to traditional polling methods.
