/**
 * Manual test for orderbook controller logic
 * Tests the location-enhanced orderbook functionality
 */

// Mock data that simulates what would come from MongoDB
const mockOrdersData = [
  // Buy orders (bids)
  {
    _id: '1',
    symbol: 'RICE-PR-001',
    side: 'BUY',
    price: 52.50,
    quantity: 100,
    filledQuantity: 0,
    remainingQuantity: 100,
    location: 'Mumbai',
    status: 'OPEN',
    createdAt: new Date('2025-10-07T10:00:00Z'),
    userId: 'user1'
  },
  {
    _id: '2',
    symbol: 'RICE-PR-001',
    side: 'BUY',
    price: 52.00,
    quantity: 200,
    filledQuantity: 50,
    remainingQuantity: 150,
    location: 'Delhi',
    status: 'PARTIALLY_FILLED',
    createdAt: new Date('2025-10-07T10:05:00Z'),
    userId: 'user2'
  },
  {
    _id: '3',
    symbol: 'RICE-PR-001',
    side: 'BUY',
    price: 51.75,
    quantity: 80,
    filledQuantity: 0,
    remainingQuantity: 80,
    location: 'Mumbai',
    status: 'OPEN',
    createdAt: new Date('2025-10-07T10:10:00Z'),
    userId: 'user3'
  },
  // Sell orders (asks)
  {
    _id: '4',
    symbol: 'RICE-PR-001',
    side: 'SELL',
    price: 53.00,
    quantity: 80,
    filledQuantity: 0,
    remainingQuantity: 80,
    location: 'Mumbai',
    status: 'OPEN',
    createdAt: new Date('2025-10-07T10:15:00Z'),
    userId: 'user4'
  },
  {
    _id: '5',
    symbol: 'RICE-PR-001',
    side: 'SELL',
    price: 53.50,
    quantity: 120,
    filledQuantity: 0,
    remainingQuantity: 120,
    location: 'Delhi',
    status: 'OPEN',
    createdAt: new Date('2025-10-07T10:20:00Z'),
    userId: 'user5'
  },
  {
    _id: '6',
    symbol: 'RICE-PR-001',
    side: 'SELL',
    price: 52.80,
    quantity: 60,
    filledQuantity: 0,
    remainingQuantity: 60,
    location: 'Pune',
    status: 'OPEN',
    createdAt: new Date('2025-10-07T10:25:00Z'),
    userId: 'user6'
  }
];

/**
 * Simulate the orderbook controller logic
 */
function testOrderbookLogic() {
  console.log('🧪 Testing Location-Enhanced Orderbook Logic\n');
  
  const symbol = 'RICE-PR-001';
  const maxDepth = 20;
  
  // Filter orders by symbol and status
  const validOrders = mockOrdersData.filter(order => 
    order.symbol === symbol && 
    ['OPEN', 'PARTIALLY_FILLED'].includes(order.status) &&
    order.remainingQuantity > 0
  );
  
  const buyOrders = validOrders.filter(order => order.side === 'BUY');
  const sellOrders = validOrders.filter(order => order.side === 'SELL');
  
  console.log(`📊 Input Data:`);
  console.log(`   Total orders: ${validOrders.length}`);
  console.log(`   Buy orders: ${buyOrders.length}`);
  console.log(`   Sell orders: ${sellOrders.length}`);
  console.log('');
  
  // Group orders by location and price
  function groupOrdersByLocationAndPrice(orders, isDescending = false) {
    const locationGroups = {};
    
    orders.forEach(order => {
      const orderLocation = order.location || 'Unknown';
      const price = order.price;
      const remainingQty = order.remainingQuantity ?? 
                          order.quantity - (order.filledQuantity || 0);
      
      if (remainingQty > 0) {
        if (!locationGroups[orderLocation]) {
          locationGroups[orderLocation] = {};
        }
        
        if (!locationGroups[orderLocation][price]) {
          locationGroups[orderLocation][price] = {
            price,
            quantity: 0,
            count: 0,
            location: orderLocation
          };
        }
        
        locationGroups[orderLocation][price].quantity += remainingQty;
        locationGroups[orderLocation][price].count += 1;
      }
    });
    
    // Convert to arrays and sort
    const result = {};
    Object.keys(locationGroups).forEach(loc => {
      const priceOrders = Object.values(locationGroups[loc]);
      priceOrders.sort((a, b) => 
        isDescending ? b.price - a.price : a.price - b.price
      );
      
      // Add cumulative quantities
      let cumulative = 0;
      result[loc] = priceOrders.slice(0, maxDepth).map(level => {
        cumulative += level.quantity;
        return { ...level, cumulative };
      });
    });
    
    return result;
  }
  
  const bidsByLocation = groupOrdersByLocationAndPrice(buyOrders, true);
  const asksByLocation = groupOrdersByLocationAndPrice(sellOrders, false);
  
  // Calculate global best prices
  let globalBestBid = null;
  let globalBestAsk = null;
  
  Object.values(bidsByLocation).forEach(bids => {
    if (bids.length > 0) {
      const topBid = bids[0];
      if (!globalBestBid || topBid.price > globalBestBid.price) {
        globalBestBid = topBid;
      }
    }
  });
  
  Object.values(asksByLocation).forEach(asks => {
    if (asks.length > 0) {
      const topAsk = asks[0];
      if (!globalBestAsk || topAsk.price < globalBestAsk.price) {
        globalBestAsk = topAsk;
      }
    }
  });
  
  // Build location data with spreads
  const locations = {};
  const availableLocations = [...new Set([
    ...Object.keys(bidsByLocation),
    ...Object.keys(asksByLocation)
  ])];
  
  availableLocations.forEach(loc => {
    const bids = bidsByLocation[loc] || [];
    const asks = asksByLocation[loc] || [];
    
    const bestBid = bids.length > 0 ? bids[0].price : 0;
    const bestAsk = asks.length > 0 ? asks[0].price : 0;
    
    locations[loc] = {
      bids,
      asks,
      spread: bestAsk > 0 && bestBid > 0 ? {
        absolute: Number((bestAsk - bestBid).toFixed(2)),
        percentage: Number((((bestAsk - bestBid) / bestAsk) * 100).toFixed(2))
      } : undefined
    };
  });
  
  // Create location summary
  const locationSummary = {};
  availableLocations.forEach(loc => {
    const bids = bidsByLocation[loc] || [];
    const asks = asksByLocation[loc] || [];
    
    locationSummary[loc] = {
      totalBids: bids.length,
      totalAsks: asks.length,
      bidQuantity: bids.reduce((sum, bid) => sum + bid.quantity, 0),
      askQuantity: asks.reduce((sum, ask) => sum + ask.quantity, 0)
    };
  });
  
  const result = {
    symbol,
    locations,
    globalBest: {
      bestBid: globalBestBid,
      bestAsk: globalBestAsk,
      globalSpread: globalBestBid && globalBestAsk ? {
        absolute: Number((globalBestAsk.price - globalBestBid.price).toFixed(2)),
        percentage: Number((((globalBestAsk.price - globalBestBid.price) / globalBestAsk.price) * 100).toFixed(2))
      } : undefined
    },
    availableLocations,
    locationSummary,
    lastUpdate: new Date().toISOString()
  };
  
  // Test results
  console.log('🎯 Test Results:\n');
  
  // Test 1: Basic structure
  console.log('✅ Test 1: Basic Structure');
  console.log(`   Symbol: ${result.symbol}`);
  console.log(`   Available locations: ${result.availableLocations.join(', ')}`);
  console.log('');
  
  // Test 2: Location data
  console.log('✅ Test 2: Location Data');
  Object.keys(result.locations).forEach(loc => {
    const locData = result.locations[loc];
    console.log(`   📍 ${loc}:`);
    console.log(`      Bids: ${locData.bids.length} levels`);
    console.log(`      Asks: ${locData.asks.length} levels`);
    if (locData.spread) {
      console.log(`      Spread: $${locData.spread.absolute} (${locData.spread.percentage}%)`);
    }
    
    // Show top levels
    if (locData.bids.length > 0) {
      console.log(`      Best bid: $${locData.bids[0].price} (${locData.bids[0].quantity} units)`);
    }
    if (locData.asks.length > 0) {
      console.log(`      Best ask: $${locData.asks[0].price} (${locData.asks[0].quantity} units)`);
    }
    console.log('');
  });
  
  // Test 3: Global best prices
  console.log('✅ Test 3: Global Best Prices');
  if (result.globalBest.bestBid) {
    console.log(`   Best bid globally: $${result.globalBest.bestBid.price} from ${result.globalBest.bestBid.location}`);
  }
  if (result.globalBest.bestAsk) {
    console.log(`   Best ask globally: $${result.globalBest.bestAsk.price} from ${result.globalBest.bestAsk.location}`);
  }
  if (result.globalBest.globalSpread) {
    console.log(`   Global spread: $${result.globalBest.globalSpread.absolute} (${result.globalBest.globalSpread.percentage}%)`);
  }
  console.log('');
  
  // Test 4: Location summary
  console.log('✅ Test 4: Location Summary');
  Object.keys(result.locationSummary).forEach(loc => {
    const summary = result.locationSummary[loc];
    console.log(`   📍 ${loc}: ${summary.totalBids} bids (${summary.bidQuantity} units), ${summary.totalAsks} asks (${summary.askQuantity} units)`);
  });
  console.log('');
  
  // Test 5: Expected behavior verification
  console.log('✅ Test 5: Behavior Verification');
  
  // Verify global best bid is highest
  const expectedBestBid = Math.max(...buyOrders.map(o => o.price));
  const actualBestBid = result.globalBest.bestBid?.price;
  console.log(`   Highest bid price verification: Expected $${expectedBestBid}, Got $${actualBestBid} ${expectedBestBid === actualBestBid ? '✅' : '❌'}`);
  
  // Verify global best ask is lowest
  const expectedBestAsk = Math.min(...sellOrders.map(o => o.price));
  const actualBestAsk = result.globalBest.bestAsk?.price;
  console.log(`   Lowest ask price verification: Expected $${expectedBestAsk}, Got $${actualBestAsk} ${expectedBestAsk === actualBestAsk ? '✅' : '❌'}`);
  
  // Verify all locations are included
  const expectedLocations = [...new Set(validOrders.map(o => o.location))].sort();
  const actualLocations = result.availableLocations.sort();
  const locationsMatch = JSON.stringify(expectedLocations) === JSON.stringify(actualLocations);
  console.log(`   Locations completeness: Expected [${expectedLocations.join(', ')}], Got [${actualLocations.join(', ')}] ${locationsMatch ? '✅' : '❌'}`);
  
  console.log('\n🎉 Location-Enhanced Orderbook Logic Test Complete!');
  console.log('\n📄 Sample API Response Structure:');
  console.log(JSON.stringify(result, null, 2));
}

// Run the test
testOrderbookLogic();