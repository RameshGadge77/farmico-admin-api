# 🚀 Farmico WebSocket API Integration Guide

## Table of Contents
1. [Overview](#overview)
2. [WebSocket Connection](#websocket-connection)
3. [Authentication](#authentication)
4. [Orderbook Events](#orderbook-events)
5. [Migration from REST to WebSocket](#migration-from-rest-to-websocket)
6. [Code Examples](#code-examples)
7. [Error Handling](#error-handling)
8. [Testing](#testing)

---

## Overview

The Farmico trading platform now supports real-time WebSocket connections for orderbook data, trades, and market statistics. This provides instant updates without the need for polling REST endpoints.

**Server URL:** `ws://localhost:5000/orderbook` (Development)  
**Production URL:** `wss://your-domain.com/orderbook`

---

## WebSocket Connection

### Basic Connection Setup

```javascript
import io from 'socket.io-client';

const socket = io('http://localhost:5000/orderbook', {
  auth: {
    token: 'your-jwt-token'
  },
  transports: ['websocket', 'polling'], // Fallback to polling if needed
});
```

### Connection Events

```javascript
socket.on('connect', () => {
  console.log('Connected to orderbook WebSocket');
});

socket.on('disconnect', (reason) => {
  console.log('Disconnected:', reason);
});

socket.on('connected', (data) => {
  console.log('Welcome message:', data);
  // { message: "Connected to orderbook WebSocket", userId: "...", email: "..." }
});

socket.on('error', (error) => {
  console.error('WebSocket error:', error);
});
```

---

## Authentication

WebSocket connections require JWT authentication. Include your token in the connection options:

```javascript
const token = localStorage.getItem('authToken'); // Get from your auth system

const socket = io('http://localhost:5000/orderbook', {
  auth: { token }
});
```

**Alternative authentication methods:**
```javascript
// Via headers
const socket = io('http://localhost:5000/orderbook', {
  extraHeaders: {
    Authorization: `Bearer ${token}`
  }
});

// Via query parameters
const socket = io('http://localhost:5000/orderbook', {
  query: { token }
});
```

---

## Orderbook Events

### Subscribe to Orderbook Updates

```javascript
// Subscribe to orderbook for a specific symbol
socket.emit('subscribe_orderbook', { symbol: 'TEA-BO-001' });

// Listen for subscription confirmation
socket.on('subscribed', (data) => {
  console.log('Subscribed to:', data.symbol);
});

// Listen for orderbook updates
socket.on('orderbook_update', (data) => {
  const { symbol, orderbook, timestamp } = data;
  updateOrderbookUI(orderbook);
});
```

**Orderbook Data Structure:**
```javascript
{
  symbol: "TEA-BO-001",
  bids: [
    { price: 100, quantity: 500, count: 3, cumulative: 500 },
    { price: 99, quantity: 200, count: 1, cumulative: 700 }
  ],
  asks: [
    { price: 101, quantity: 300, count: 2, cumulative: 300 },
    { price: 102, quantity: 150, count: 1, cumulative: 450 }
  ],
  spread: {
    absolute: 1,
    percentage: 0.99
  },
  lastUpdate: "2025-09-12T10:30:00.000Z"
}
```

### Subscribe to Trade Updates

```javascript
// Subscribe to trades for a symbol
socket.emit('subscribe_trades', { symbol: 'TEA-BO-001' });

socket.on('subscribed_trades', (data) => {
  console.log('Subscribed to trades for:', data.symbol);
});

// Listen for new trades
socket.on('trade_update', (data) => {
  const { symbol, trade } = data;
  addTradeToUI(trade);
});

// Get recent trades history
socket.on('recent_trades', (data) => {
  const { symbol, trades } = data;
  displayTradesHistory(trades);
});
```

**Trade Data Structure:**
```javascript
{
  _id: "64f7e8b2c9a1234567890abc",
  buyOrderId: "64f7e8a1c9a1234567890def",
  sellOrderId: "64f7e8a5c9a1234567890ghi",
  price: 100.50,
  quantity: 25,
  symbol: "TEA-BO-001",
  productId: "64f7e891c9a1234567890jkl",
  timestamp: "2025-09-12T10:30:15.123Z"
}
```

### Market Statistics

```javascript
// Get market stats for a specific symbol
socket.emit('get_market_stats', { symbol: 'TEA-BO-001' });

// Get market stats for all symbols
socket.emit('get_market_stats', {});

// Listen for market statistics
socket.on('market_stats', (data) => {
  const { symbol, stats } = data;
  updateMarketStatsUI(stats);
});

// Listen for real-time market stats updates
socket.on('market_stats_update', (data) => {
  const { symbol, stats } = data;
  updateMarketStatsUI(stats);
});

// Listen for all market statistics
socket.on('market_stats_all', (data) => {
  const { stats } = data; // Array of all symbols
  updateAllMarketStats(stats);
});
```

**Market Stats Data Structure:**
```javascript
{
  symbol: "TEA-BO-001",
  lastPrice: 100.50,
  change24h: 2.50,
  changePercent24h: 2.55,
  high24h: 105.00,
  low24h: 98.00,
  volume24h: 1250,
  openPrice: 98.00,
  high52w: 150.00,
  low52w: 75.00,
  lastUpdate: "2025-09-12T10:30:00.000Z",
  totalTrades: 45,
  trades24h: 12
}
```

### Unsubscribe from Updates

```javascript
// Unsubscribe from orderbook updates
socket.emit('unsubscribe_orderbook', { symbol: 'TEA-BO-001' });

socket.on('unsubscribed', (data) => {
  console.log('Unsubscribed from:', data.symbol);
});
```

---

## Migration from REST to WebSocket

### REST API → WebSocket Migration Table

| **REST Endpoint** | **WebSocket Event** | **Frequency** |
|-------------------|---------------------|---------------|
| `GET /orders/orderbook/:symbol` | `subscribe_orderbook` + `orderbook_update` | Real-time |
| `GET /orders/trades/:symbol` | `subscribe_trades` + `trade_update` | Real-time |
| `GET /orders/market-stats/:productId` | `get_market_stats` + `market_stats` | Real-time |
| `GET /orders/market-stats` | `get_market_stats` + `market_stats_all` | Real-time |

### Before (REST API):
```javascript
// Old polling approach - NOT RECOMMENDED
const fetchOrderbook = async () => {
  const response = await fetch('/orders/orderbook/TEA-BO-001');
  const orderbook = await response.json();
  updateOrderbookUI(orderbook);
};

// Polling every 1 second
setInterval(fetchOrderbook, 1000);
```

### After (WebSocket):
```javascript
// New real-time approach - RECOMMENDED
socket.emit('subscribe_orderbook', { symbol: 'TEA-BO-001' });
socket.on('orderbook_update', (data) => {
  updateOrderbookUI(data.orderbook);
});
```

---

## Code Examples

### React Hook for Orderbook

```javascript
import { useState, useEffect } from 'react';
import io from 'socket.io-client';

export const useOrderbook = (symbol, token) => {
  const [orderbook, setOrderbook] = useState(null);
  const [connected, setConnected] = useState(false);
  const [socket, setSocket] = useState(null);

  useEffect(() => {
    if (!token) return;

    const newSocket = io('http://localhost:5000/orderbook', {
      auth: { token }
    });

    newSocket.on('connect', () => {
      setConnected(true);
      if (symbol) {
        newSocket.emit('subscribe_orderbook', { symbol });
      }
    });

    newSocket.on('disconnect', () => {
      setConnected(false);
    });

    newSocket.on('orderbook_update', (data) => {
      if (data.symbol === symbol) {
        setOrderbook(data.orderbook);
      }
    });

    setSocket(newSocket);

    return () => {
      newSocket.disconnect();
    };
  }, [symbol, token]);

  return { orderbook, connected, socket };
};

// Usage in component
const OrderbookComponent = () => {
  const { orderbook, connected } = useOrderbook('TEA-BO-001', authToken);

  if (!connected) return <div>Connecting...</div>;

  return (
    <div>
      <h3>Orderbook for TEA-BO-001</h3>
      <div className="orderbook">
        <div className="bids">
          <h4>Bids</h4>
          {orderbook?.bids?.map((bid, i) => (
            <div key={i}>${bid.price} × {bid.quantity}</div>
          ))}
        </div>
        <div className="asks">
          <h4>Asks</h4>
          {orderbook?.asks?.map((ask, i) => (
            <div key={i}>${ask.price} × {ask.quantity}</div>
          ))}
        </div>
      </div>
    </div>
  );
};
```

### Vue.js Composition API

```javascript
import { ref, onMounted, onUnmounted } from 'vue';
import io from 'socket.io-client';

export function useWebSocketOrderbook(symbol, token) {
  const orderbook = ref(null);
  const connected = ref(false);
  let socket = null;

  const connect = () => {
    socket = io('http://localhost:5000/orderbook', {
      auth: { token: token.value }
    });

    socket.on('connect', () => {
      connected.value = true;
      socket.emit('subscribe_orderbook', { symbol: symbol.value });
    });

    socket.on('disconnect', () => {
      connected.value = false;
    });

    socket.on('orderbook_update', (data) => {
      orderbook.value = data.orderbook;
    });
  };

  const disconnect = () => {
    if (socket) {
      socket.disconnect();
      socket = null;
    }
  };

  onMounted(connect);
  onUnmounted(disconnect);

  return {
    orderbook,
    connected,
    disconnect
  };
}
```

### Angular Service

```typescript
import { Injectable } from '@angular/core';
import { Observable, BehaviorSubject } from 'rxjs';
import io, { Socket } from 'socket.io-client';

@Injectable({
  providedIn: 'root'
})
export class OrderbookService {
  private socket: Socket;
  private orderbookSubject = new BehaviorSubject(null);
  private connectedSubject = new BehaviorSubject(false);

  public orderbook$ = this.orderbookSubject.asObservable();
  public connected$ = this.connectedSubject.asObservable();

  connect(token: string) {
    this.socket = io('http://localhost:5000/orderbook', {
      auth: { token }
    });

    this.socket.on('connect', () => {
      this.connectedSubject.next(true);
    });

    this.socket.on('disconnect', () => {
      this.connectedSubject.next(false);
    });

    this.socket.on('orderbook_update', (data) => {
      this.orderbookSubject.next(data.orderbook);
    });
  }

  subscribeToOrderbook(symbol: string) {
    this.socket?.emit('subscribe_orderbook', { symbol });
  }

  disconnect() {
    this.socket?.disconnect();
  }
}
```

---

## Error Handling

### Common Errors and Solutions

```javascript
socket.on('error', (error) => {
  switch(error.message) {
    case 'Authentication required':
      // Redirect to login or refresh token
      handleAuthenticationError();
      break;
      
    case 'Invalid authentication token':
      // Token expired, get new token
      refreshAuthToken();
      break;
      
    case 'Symbol is required':
      // Provide valid symbol
      console.error('Invalid symbol provided');
      break;
      
    default:
      console.error('WebSocket error:', error);
  }
});

// Reconnection logic
socket.on('disconnect', (reason) => {
  if (reason === 'io server disconnect') {
    // Server disconnected, manual reconnection needed
    socket.connect();
  }
  // Else the socket will automatically try to reconnect
});

// Connection timeout handling
const connectionTimeout = setTimeout(() => {
  if (!socket.connected) {
    console.error('Connection timeout');
    // Handle timeout (show offline message, retry, etc.)
  }
}, 10000);

socket.on('connect', () => {
  clearTimeout(connectionTimeout);
});
```

### Retry Logic

```javascript
class WebSocketManager {
  constructor(url, options = {}) {
    this.url = url;
    this.options = options;
    this.retryCount = 0;
    this.maxRetries = 5;
    this.retryDelay = 1000;
  }

  connect() {
    this.socket = io(this.url, this.options);
    
    this.socket.on('connect', () => {
      console.log('Connected successfully');
      this.retryCount = 0;
    });

    this.socket.on('disconnect', (reason) => {
      if (reason === 'transport error' && this.retryCount < this.maxRetries) {
        this.retryCount++;
        console.log(`Retrying connection... (${this.retryCount}/${this.maxRetries})`);
        
        setTimeout(() => {
          this.connect();
        }, this.retryDelay * this.retryCount);
      }
    });
  }
}
```

---

## Testing

### WebSocket Test Client

Use the provided `websocket-test.html` file to test WebSocket functionality:

1. Open `websocket-test.html` in your browser
2. Enter your JWT token
3. Click "Connect"
4. Subscribe to orderbook/trades for a symbol
5. Observe real-time updates

### Unit Testing with Jest

```javascript
import io from 'socket.io-client';

describe('WebSocket Orderbook', () => {
  let socket;
  
  beforeAll((done) => {
    socket = io('http://localhost:5000/orderbook', {
      auth: { token: 'test-token' }
    });
    
    socket.on('connect', done);
  });
  
  afterAll(() => {
    socket.disconnect();
  });
  
  test('should subscribe to orderbook', (done) => {
    socket.emit('subscribe_orderbook', { symbol: 'TEST-SYMBOL' });
    
    socket.on('subscribed', (data) => {
      expect(data.symbol).toBe('TEST-SYMBOL');
      done();
    });
  });
  
  test('should receive orderbook updates', (done) => {
    socket.on('orderbook_update', (data) => {
      expect(data).toHaveProperty('symbol');
      expect(data).toHaveProperty('orderbook');
      expect(data.orderbook).toHaveProperty('bids');
      expect(data.orderbook).toHaveProperty('asks');
      done();
    });
  });
});
```

---

## Best Practices

### 1. Connection Management
- Always handle connection/disconnection events
- Implement reconnection logic for better user experience
- Clean up subscriptions when components unmount

### 2. Data Management
- Use appropriate state management (Redux, Vuex, etc.) for complex apps
- Debounce rapid updates to prevent UI flickering
- Cache data locally for offline scenarios

### 3. Performance
- Only subscribe to symbols you're actively displaying
- Unsubscribe when navigating away from trading pages
- Limit the number of simultaneous WebSocket connections

### 4. Security
- Always validate JWT tokens on the client side
- Use secure WebSocket connections (WSS) in production
- Handle authentication errors gracefully

---

## Support & Troubleshooting

### Common Issues:

**Q: Connection keeps dropping**  
A: Check your JWT token validity and network stability. Implement proper reconnection logic.

**Q: Not receiving updates**  
A: Ensure you've subscribed to the correct symbol and the server has data for that symbol.

**Q: Authentication errors**  
A: Verify your JWT token is valid and includes the required claims (sub, email, role).

**Q: High memory usage**  
A: Make sure to unsubscribe from unused symbols and properly clean up socket connections.

For additional support, contact the backend development team or check the server logs for detailed error messages.

---

*This documentation covers the core WebSocket functionality. Additional features and endpoints will be added as the platform evolves.*