const io = require('socket.io-client');

// Get token from command line or use default
const token =
  process.argv[2] ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiI2ODk1ODRhMDgyNWVhNTM2YWU1MTVlMWIiLCJuYW1lIjoiYmxva21pbmVycyIsImVtYWlsIjoiYmxva21pbmVyc0BnbWFpbC5jb20iLCJyb2xlIjoic3VwZXJhZG1pbiIsImlhdCI6MTc1Njk4MDIxMCwiZXhwIjoxNzU2OTgzODEwfQ.x_edMi6jSeGhZG6PyDI9kC_Z-urpfBuUC6YfVFbA';

console.log('🚀 Testing Orderbook WebSocket Connection...');

const socket = io('http://localhost:5000/orderbook', {
  auth: { token },
});

socket.on('connect', () => {
  console.log('✅ Connected to WebSocket server');

  // Subscribe to orderbook updates for TEA-BO-001
  console.log('📊 Subscribing to TEA-BO-001 orderbook...');
  socket.emit('subscribe_orderbook', { symbol: 'TEA-BO-001' });

  // Subscribe to trade updates
  console.log('💹 Subscribing to TEA-BO-001 trades...');
  socket.emit('subscribe_trades', { symbol: 'TEA-BO-001' });

  // Get market stats
  console.log('📈 Requesting market stats...');
  socket.emit('get_market_stats', { symbol: 'TEA-BO-001' });
});

socket.on('disconnect', () => {
  console.log('❌ Disconnected from WebSocket server');
});

socket.on('connected', (data) => {
  console.log('🎉 Welcome message:', data);
});

socket.on('error', (error) => {
  console.error('💥 Error:', error);
});

socket.on('subscribed', (data) => {
  console.log('✅ Subscribed:', data);
});

socket.on('subscribed_trades', (data) => {
  console.log('✅ Subscribed to trades:', data);
});

socket.on('orderbook_update', (data) => {
  console.log('\n📊 ORDERBOOK UPDATE for', data.symbol);
  console.log('🟢 Bids:', data.orderbook.bids.slice(0, 3));
  console.log('🔴 Asks:', data.orderbook.asks.slice(0, 3));
  if (data.orderbook.spread) {
    console.log('📏 Spread:', data.orderbook.spread);
  }
});

socket.on('trade_update', (data) => {
  console.log('\n💹 NEW TRADE:', {
    symbol: data.symbol,
    price: data.trade.price,
    quantity: data.trade.quantity,
    timestamp: new Date(data.trade.timestamp).toLocaleTimeString(),
  });
});

socket.on('market_stats', (data) => {
  console.log('\n📈 MARKET STATS for', data.symbol);
  console.log('Last Price:', data.stats.lastPrice);
  console.log('24h Change:', data.stats.changePercent24h + '%');
  console.log('24h Volume:', data.stats.volume24h);
  console.log('24h High/Low:', data.stats.high24h + '/' + data.stats.low24h);
});

socket.on('market_stats_update', (data) => {
  console.log('\n📊 MARKET STATS UPDATE for', data.symbol);
  console.log('Last Price:', data.stats.lastPrice);
  console.log('24h Change:', data.stats.changePercent24h + '%');
});

socket.on('recent_trades', (data) => {
  console.log('\n📜 RECENT TRADES (' + data.trades.length + ' trades)');
  data.trades.slice(0, 5).forEach((trade) => {
    console.log(
      `  ${trade.quantity} @ $${trade.price} (${new Date(trade.timestamp).toLocaleTimeString()})`,
    );
  });
});

// Handle graceful shutdown
process.on('SIGINT', () => {
  console.log('\n👋 Closing connection...');
  socket.disconnect();
  process.exit(0);
});

console.log('🔌 Connecting to ws://localhost:5000/orderbook...');
console.log('📝 Press Ctrl+C to exit');
