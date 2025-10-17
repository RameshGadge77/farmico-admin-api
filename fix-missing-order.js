/**
 * Quick fix script for missing sell order in Redis
 * This will manually add the sell order to Redis and trigger matching
 */

const { MongoClient } = require('mongodb');
const Redis = require('redis');

async function fixMissingOrder() {
  let mongoClient;
  let redisClient;
  
  try {
    console.log('🔧 Starting MongoDB-Redis sync fix...');
    
    // Connect to MongoDB
    mongoClient = new MongoClient('mongodb://localhost:27017/farmico-admin');
    await mongoClient.connect();
    const db = mongoClient.db();
    
    // Connect to Redis
    redisClient = Redis.createClient();
    await redisClient.connect();
    
    console.log('✅ Connected to MongoDB and Redis');
    
    // Find the missing sell order
    const sellOrder = await db.collection('orders').findOne({
      symbol: 'SPI-BO-001',
      side: 'SELL',
      status: 'OPEN'
    });
    
    if (!sellOrder) {
      console.log('❌ Sell order not found in MongoDB');
      return;
    }
    
    console.log('✅ Found sell order in MongoDB:', {
      id: sellOrder._id,
      price: sellOrder.price,
      quantity: sellOrder.quantity,
      location: sellOrder.location
    });
    
    // Add to Redis manually
    const location = sellOrder.location || 'global';
    const redisKey = `orderbook:SPI-BO-001:SELL:${location}`;
    
    // Add to sorted set (Redis orderbook structure)
    await redisClient.zadd(redisKey, sellOrder.price, JSON.stringify({
      _id: sellOrder._id.toString(),
      userId: sellOrder.userId.toString(),
      price: sellOrder.price,
      quantity: sellOrder.quantity,
      remainingQuantity: sellOrder.remainingQuantity,
      location: sellOrder.location,
      side: sellOrder.side,
      symbol: sellOrder.symbol,
      status: sellOrder.status
    }));
    
    console.log(`✅ Added sell order to Redis key: ${redisKey}`);
    
    // Verify it's in Redis
    const redisOrders = await redisClient.zrange(redisKey, 0, -1);
    console.log(`✅ Verified: ${redisOrders.length} orders in Redis for ${redisKey}`);
    
    // Check if buy order exists
    const buyKey = `orderbook:SPI-BO-001:BUY:global`;
    const buyOrders = await redisClient.zrange(buyKey, 0, -1);
    console.log(`✅ Buy orders in Redis: ${buyOrders.length}`);
    
    if (buyOrders.length > 0 && redisOrders.length > 0) {
      console.log('🎯 Both buy and sell orders now exist in Redis!');
      console.log('✅ Orders should now be able to match');
      
      // Show what should match
      const buyOrder = JSON.parse(buyOrders[0]);
      const sellOrderInRedis = JSON.parse(redisOrders[0]);
      
      console.log('📊 Matching Analysis:');
      console.log(`   Buy: ${buyOrder.quantity} @ $${buyOrder.price}`);
      console.log(`   Sell: ${sellOrderInRedis.quantity} @ $${sellOrderInRedis.price} (${sellOrderInRedis.location})`);
      console.log(`   Should match: ${buyOrder.price >= sellOrderInRedis.price ? '✅ YES' : '❌ NO'}`);
    }
    
  } catch (error) {
    console.error('❌ Error:', error);
  } finally {
    if (mongoClient) await mongoClient.close();
    if (redisClient) await redisClient.quit();
  }
}

// Run the fix
fixMissingOrder();