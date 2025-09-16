# 🔄 API Migration Quick Reference

## REST to WebSocket Migration Map

| Old REST Endpoint | New WebSocket Event | When to Migrate |
|-------------------|---------------------|-----------------|
| `GET /orders/orderbook/:symbol` | `subscribe_orderbook` | ✅ **NOW** - Real-time updates essential |
| `GET /orders/trades/:symbol` | `subscribe_trades` | ✅ **NOW** - Live trade feed critical |
| `GET /orders/market-stats/:productId` | `get_market_stats` | ✅ **NOW** - Live price tickers needed |
| `GET /orders/stats/:symbol` | `get_market_stats` | ✅ **NOW** - Market data should be real-time |
| `POST /orders` | Keep REST | ❌ **Keep REST** - Order placement stays HTTP |
| `PUT /orders/:id` | Keep REST | ❌ **Keep REST** - Order updates stay HTTP |
| `DELETE /orders/:id` | Keep REST | ❌ **Keep REST** - Order cancellation stays HTTP |

## Performance Comparison

### Before (REST Polling)
```javascript
// ❌ OLD WAY - Heavy server load
const pollOrderbook = setInterval(async () => {
  const response = await fetch('/orders/orderbook/TEA-BO-001');
  const data = await response.json();
  updateUI(data);
}, 1000); // Every second = 60 requests/minute per user
```
**Cost:** 60 requests/minute × 100 users = 6,000 requests/minute

### After (WebSocket)
```javascript
// ✅ NEW WAY - Efficient real-time
socket.emit('subscribe_orderbook', { symbol: 'TEA-BO-001' });
socket.on('orderbook_update', (data) => {
  updateUI(data.orderbook); // Only when data changes
});
```
**Cost:** 1 connection per user, updates only when needed

## Migration Checklist

### Phase 1: High Priority (Do First)
- [ ] Replace orderbook polling with WebSocket `subscribe_orderbook`
- [ ] Replace trade history polling with WebSocket `subscribe_trades`
- [ ] Replace market stats polling with WebSocket `get_market_stats`
- [ ] Add error handling and reconnection logic
- [ ] Test with multiple symbols

### Phase 2: Implementation (Keep REST for these)
- [ ] Keep `POST /orders` for placing orders
- [ ] Keep `PUT /orders/:id` for modifying orders
- [ ] Keep `DELETE /orders/:id` for cancelling orders
- [ ] Keep `GET /orders/all` for order history (pagination needed)
- [ ] Keep user authentication endpoints

### Phase 3: Optimization
- [ ] Add connection pooling for multiple symbols
- [ ] Implement local caching for offline scenarios
- [ ] Add WebSocket heartbeat monitoring
- [ ] Add metrics/analytics for WebSocket usage

## Code Migration Examples

### 1. Orderbook Component Migration

**BEFORE:**
```javascript
// ❌ Old polling approach
useEffect(() => {
  const fetchOrderbook = async () => {
    try {
      const response = await axios.get(`/orders/orderbook/${symbol}`);
      setOrderbook(response.data);
    } catch (error) {
      console.error('Failed to fetch orderbook:', error);
    }
  };

  fetchOrderbook();
  const interval = setInterval(fetchOrderbook, 2000);
  
  return () => clearInterval(interval);
}, [symbol]);
```

**AFTER:**
```javascript
// ✅ New WebSocket approach
useEffect(() => {
  if (!socket || !symbol) return;
  
  socket.emit('subscribe_orderbook', { symbol });
  
  socket.on('orderbook_update', (data) => {
    if (data.symbol === symbol) {
      setOrderbook(data.orderbook);
    }
  });
  
  return () => {
    socket.emit('unsubscribe_orderbook', { symbol });
    socket.off('orderbook_update');
  };
}, [socket, symbol]);
```

### 2. Market Stats Migration

**BEFORE:**
```javascript
// ❌ Old polling approach  
const fetchMarketStats = useCallback(async () => {
  try {
    const response = await fetch(`/orders/market-stats/${productId}`);
    const stats = await response.json();
    setMarketStats(stats);
  } catch (error) {
    console.error('Failed to fetch market stats:', error);
  }
}, [productId]);

useEffect(() => {
  fetchMarketStats();
  const interval = setInterval(fetchMarketStats, 5000);
  return () => clearInterval(interval);
}, [fetchMarketStats]);
```

**AFTER:**
```javascript
// ✅ New WebSocket approach
useEffect(() => {
  if (!socket || !productId) return;
  
  // Get initial data
  socket.emit('get_market_stats', { symbol: productId });
  
  // Listen for updates
  socket.on('market_stats', (data) => {
    setMarketStats(data.stats);
  });
  
  socket.on('market_stats_update', (data) => {
    setMarketStats(data.stats);
  });
  
  return () => {
    socket.off('market_stats');
    socket.off('market_stats_update');
  };
}, [socket, productId]);
```

### 3. Trade Feed Migration

**BEFORE:**
```javascript
// ❌ Old polling approach
useEffect(() => {
  const fetchTrades = async () => {
    try {
      const response = await fetch(`/orders/trades/${symbol}?limit=50`);
      const data = await response.json();
      setTrades(data.trades);
    } catch (error) {
      console.error('Failed to fetch trades:', error);
    }
  };

  fetchTrades();
  const interval = setInterval(fetchTrades, 3000);
  return () => clearInterval(interval);
}, [symbol]);
```

**AFTER:**
```javascript
// ✅ New WebSocket approach
useEffect(() => {
  if (!socket || !symbol) return;
  
  // Subscribe to trade updates
  socket.emit('subscribe_trades', { symbol });
  
  // Get recent trades history
  socket.on('recent_trades', (data) => {
    setTrades(data.trades);
  });
  
  // Listen for new trades
  socket.on('trade_update', (data) => {
    setTrades(prevTrades => [data.trade, ...prevTrades.slice(0, 49)]);
  });
  
  return () => {
    socket.off('recent_trades');
    socket.off('trade_update');
  };
}, [socket, symbol]);
```

## Testing Strategy

### 1. Parallel Implementation
```javascript
// Run both REST and WebSocket in parallel for testing
const useOrderbook = (symbol, testMode = false) => {
  const [restData, setRestData] = useState(null);
  const [wsData, setWsData] = useState(null);
  
  // WebSocket implementation
  useEffect(() => {
    socket.emit('subscribe_orderbook', { symbol });
    socket.on('orderbook_update', (data) => {
      setWsData(data.orderbook);
    });
  }, [symbol]);
  
  // REST polling (for comparison)
  useEffect(() => {
    if (!testMode) return;
    
    const fetchData = async () => {
      const response = await fetch(`/orders/orderbook/${symbol}`);
      const data = await response.json();
      setRestData(data);
    };
    
    const interval = setInterval(fetchData, 2000);
    return () => clearInterval(interval);
  }, [symbol, testMode]);
  
  // Compare data in console for verification
  useEffect(() => {
    if (testMode && restData && wsData) {
      console.log('REST vs WebSocket comparison:', {
        rest: restData,
        websocket: wsData,
        match: JSON.stringify(restData) === JSON.stringify(wsData)
      });
    }
  }, [restData, wsData, testMode]);
  
  return wsData || restData;
};
```

### 2. Gradual Rollout
```javascript
// Feature flag for gradual migration
const useFeatureFlag = (flagName) => {
  return localStorage.getItem(`feature_${flagName}`) === 'true';
};

const OrderbookComponent = () => {
  const useWebSocket = useFeatureFlag('websocket_orderbook');
  
  if (useWebSocket) {
    return <WebSocketOrderbook symbol={symbol} />;
  } else {
    return <RestOrderbook symbol={symbol} />;
  }
};
```

## Rollback Strategy

Keep REST endpoints available during migration:

```javascript
// Fallback mechanism
const useOrderbookWithFallback = (symbol) => {
  const [data, setData] = useState(null);
  const [connectionFailed, setConnectionFailed] = useState(false);
  
  useEffect(() => {
    if (connectionFailed) {
      // Fallback to REST polling
      const fetchData = async () => {
        const response = await fetch(`/orders/orderbook/${symbol}`);
        const orderbook = await response.json();
        setData(orderbook);
      };
      
      const interval = setInterval(fetchData, 2000);
      return () => clearInterval(interval);
    } else {
      // Try WebSocket first
      socket.on('connect_error', () => {
        setConnectionFailed(true);
      });
      
      socket.emit('subscribe_orderbook', { symbol });
      socket.on('orderbook_update', (data) => {
        setData(data.orderbook);
      });
    }
  }, [symbol, connectionFailed]);
  
  return data;
};
```

## Timeline Recommendation

### Week 1-2: Infrastructure
- Set up WebSocket connections
- Implement authentication
- Add error handling and reconnection

### Week 3-4: Core Features
- Migrate orderbook updates
- Migrate trade feeds
- Add market statistics

### Week 5-6: Testing & Optimization
- Performance testing
- Load testing with multiple users
- Memory leak detection
- Fallback mechanisms

### Week 7+: Full Deployment
- Feature flag rollout
- Monitor performance metrics
- Gradual user migration
- Remove old REST polling

---

**⚠️ Important Notes:**
- Keep REST endpoints for order placement/modification/cancellation
- WebSocket is for real-time data only
- Always implement fallback to REST for critical functionality
- Test thoroughly with multiple concurrent users