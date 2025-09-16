# 🔄 API Migration Quick Reference

## REST API → WebSocket Event Mapping

| Old REST Endpoint | New WebSocket Events | Description |
|-------------------|---------------------|-------------|
| `GET /orders/orderbook/:symbol` | `subscribe_orderbook` → `orderbook_update` | Real-time orderbook updates |
| `GET /orders/trades/:symbol` | `subscribe_trades` → `trade_update` | Live trade notifications |
| `GET /orders/market-stats/:productId` | `get_market_stats` → `market_stats` | Market statistics on demand |
| `GET /orders/stats/:symbol` | Auto: `market_stats_update` | Automatic stats updates |

## Quick Setup

### 1. Install Dependencies
```bash
npm install socket.io-client
```

### 2. Basic Connection
```typescript
import { io } from 'socket.io-client';

const socket = io('http://localhost:5000/orderbook', {
  auth: { token: 'your-jwt-token' }
});
```

### 3. Subscribe to Events
```typescript
// Orderbook
socket.emit('subscribe_orderbook', { symbol: 'TEA-BO-001' });
socket.on('orderbook_update', (data) => {
  console.log('Orderbook:', data.orderbook);
});

// Trades
socket.emit('subscribe_trades', { symbol: 'TEA-BO-001' });
socket.on('trade_update', (data) => {
  console.log('New Trade:', data.trade);
});

// Market Stats
socket.emit('get_market_stats', { symbol: 'TEA-BO-001' });
socket.on('market_stats', (data) => {
  console.log('Stats:', data.stats);
});
```

## Event Reference

### Outgoing Events (Client → Server)
```typescript
// Subscribe to orderbook updates
socket.emit('subscribe_orderbook', { symbol: string });

// Subscribe to trade updates  
socket.emit('subscribe_trades', { symbol: string });

// Get market statistics
socket.emit('get_market_stats', { symbol?: string });

// Unsubscribe from orderbook
socket.emit('unsubscribe_orderbook', { symbol: string });
```

### Incoming Events (Server → Client)
```typescript
// Connection events
socket.on('connected', (data) => { /* auth success */ });
socket.on('error', (error) => { /* handle errors */ });

// Subscription confirmations
socket.on('subscribed', (data) => { /* orderbook subscribed */ });
socket.on('subscribed_trades', (data) => { /* trades subscribed */ });

// Data updates
socket.on('orderbook_update', (data) => { /* real-time orderbook */ });
socket.on('trade_update', (data) => { /* new trade */ });
socket.on('recent_trades', (data) => { /* trade history */ });
socket.on('market_stats', (data) => { /* market statistics */ });
socket.on('market_stats_update', (data) => { /* auto stats update */ });
```

## Data Structures

### Orderbook
```typescript
interface OrderbookData {
  symbol: string;
  bids: PriceLevel[];    // Buy orders (highest price first)
  asks: PriceLevel[];    // Sell orders (lowest price first)
  spread?: {
    absolute: number;
    percentage: number;
  };
  lastUpdate: string;
}

interface PriceLevel {
  price: number;
  quantity: number;     // Remaining quantity at this price
  count: number;        // Number of orders
  cumulative: number;   // Cumulative quantity
}
```

### Trade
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

### Market Stats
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

## React Hook Example

```tsx
import { useEffect, useState } from 'react';
import { io, Socket } from 'socket.io-client';

export const useOrderbook = (symbol: string, token: string) => {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [orderbook, setOrderbook] = useState(null);
  const [trades, setTrades] = useState([]);
  const [stats, setStats] = useState(null);

  useEffect(() => {
    const newSocket = io('http://localhost:5000/orderbook', {
      auth: { token }
    });

    newSocket.on('orderbook_update', (data) => setOrderbook(data.orderbook));
    newSocket.on('trade_update', (data) => setTrades(prev => [data.trade, ...prev.slice(0, 49)]));
    newSocket.on('market_stats_update', (data) => setStats(data.stats));

    setSocket(newSocket);
    return () => newSocket.close();
  }, [token]);

  useEffect(() => {
    if (socket && symbol) {
      socket.emit('subscribe_orderbook', { symbol });
      socket.emit('subscribe_trades', { symbol });
      socket.emit('get_market_stats', { symbol });
    }
  }, [socket, symbol]);

  return { orderbook, trades, stats };
};
```

## Error Handling

```typescript
socket.on('error', (error) => {
  if (error.message === 'Authentication required') {
    // Redirect to login
    window.location.href = '/login';
  }
});

socket.on('connect_error', (error) => {
  console.error('Connection failed:', error);
  // Show connection error UI
});

socket.on('disconnect', (reason) => {
  if (reason === 'io server disconnect') {
    // Server disconnected, don't reconnect
  } else {
    // Network issue, will auto-reconnect
  }
});
```

## Performance Tips

1. **Single Connection**: Use one WebSocket connection per user session
2. **Unsubscribe**: Always unsubscribe when changing symbols/components
3. **Throttle Updates**: Limit UI updates to 10fps for smooth performance
4. **Limit History**: Keep only last 50-100 trades in memory
5. **Connection Pooling**: Reuse connections across components

## Testing

```javascript
// Browser Console Test
const socket = io('http://localhost:5000/orderbook', {
  auth: { token: 'your-jwt-token' }
});

socket.on('connect', () => console.log('Connected!'));
socket.emit('subscribe_orderbook', { symbol: 'TEA-BO-001' });
socket.on('orderbook_update', console.log);
```

## Production Checklist

- [ ] Replace HTTP with HTTPS (WS with WSS)
- [ ] Configure CORS for production domains
- [ ] Implement reconnection logic
- [ ] Add error boundaries for WebSocket failures
- [ ] Set up monitoring for connection health
- [ ] Test with high-frequency updates
- [ ] Implement graceful degradation to REST APIs as fallback
