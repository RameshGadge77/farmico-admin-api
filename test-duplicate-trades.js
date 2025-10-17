/**
 * Test script to check for duplicate trade issues
 * This will help debug why 15 copies are being stored in the DB
 */

const mongoose = require('mongoose');

// Trade schema for testing
const TradeSchema = new mongoose.Schema({
  buyOrderId: { type: mongoose.Schema.Types.ObjectId, required: true },
  sellOrderId: { type: mongoose.Schema.Types.ObjectId, required: true },
  productId: { type: mongoose.Schema.Types.ObjectId, required: true },
  symbol: { type: String, required: true },
  price: { type: Number, required: true },
  quantity: { type: Number, required: true },
}, { timestamps: true });

// Add compound index to prevent duplicate trades
TradeSchema.index(
  {
    buyOrderId: 1,
    sellOrderId: 1,
    price: 1,
    quantity: 1,
    createdAt: 1,
  },
  { unique: true },
);

async function testDuplicateTrades() {
  try {
    // Connect to MongoDB (adjust connection string as needed)
    await mongoose.connect('mongodb://localhost:27017/farmico-admin', {
      useNewUrlParser: true,
      useUnifiedTopology: true,
    });
    
    console.log('✅ Connected to MongoDB');
    
    const Trade = mongoose.model('Trade', TradeSchema);
    
    // Look for recent duplicate trades
    console.log('\n🔍 Checking for duplicate trades...');
    
    const duplicates = await Trade.aggregate([
      {
        $group: {
          _id: {
            buyOrderId: '$buyOrderId',
            sellOrderId: '$sellOrderId',
            price: '$price',
            quantity: '$quantity'
          },
          count: { $sum: 1 },
          trades: { $push: { _id: '$_id', createdAt: '$createdAt' } }
        }
      },
      {
        $match: { count: { $gt: 1 } }
      },
      {
        $sort: { count: -1 }
      }
    ]);
    
    if (duplicates.length > 0) {
      console.log(`❌ Found ${duplicates.length} groups of duplicate trades:`);
      duplicates.forEach((group, index) => {
        console.log(`\n📊 Duplicate Group ${index + 1}:`);
        console.log(`   Count: ${group.count} copies`);
        console.log(`   Buy Order: ${group._id.buyOrderId}`);
        console.log(`   Sell Order: ${group._id.sellOrderId}`);
        console.log(`   Price: $${group._id.price}`);
        console.log(`   Quantity: ${group._id.quantity}`);
        console.log(`   Trade IDs:`);
        group.trades.forEach((trade, tradeIndex) => {
          console.log(`     ${tradeIndex + 1}. ${trade._id} (${trade.createdAt})`);
        });
      });
    } else {
      console.log('✅ No duplicate trades found');
    }
    
    // Check for trades with same timestamp (potential race condition)
    console.log('\n🕒 Checking for trades with identical timestamps...');
    
    const sameTimestamp = await Trade.aggregate([
      {
        $group: {
          _id: '$createdAt',
          count: { $sum: 1 },
          trades: { $push: { 
            _id: '$_id', 
            buyOrderId: '$buyOrderId',
            sellOrderId: '$sellOrderId',
            symbol: '$symbol',
            price: '$price',
            quantity: '$quantity'
          }}
        }
      },
      {
        $match: { count: { $gt: 5 } } // Look for more than 5 trades at same time
      },
      {
        $sort: { count: -1 }
      }
    ]);
    
    if (sameTimestamp.length > 0) {
      console.log(`⚠️ Found ${sameTimestamp.length} timestamps with multiple trades:`);
      sameTimestamp.forEach((group, index) => {
        console.log(`\n⏰ Timestamp Group ${index + 1}:`);
        console.log(`   Time: ${group._id}`);
        console.log(`   Count: ${group.count} trades at same millisecond`);
        group.trades.slice(0, 10).forEach((trade, tradeIndex) => {
          console.log(`     ${tradeIndex + 1}. ${trade._id} - ${trade.symbol} ${trade.quantity}@${trade.price}`);
        });
        if (group.count > 10) {
          console.log(`     ... and ${group.count - 10} more`);
        }
      });
    } else {
      console.log('✅ No suspicious timestamp clustering found');
    }
    
    // Get recent trades for analysis
    console.log('\n📈 Recent trades (last 10):');
    const recentTrades = await Trade.find()
      .sort({ createdAt: -1 })
      .limit(10)
      .select('_id buyOrderId sellOrderId symbol price quantity createdAt');
      
    recentTrades.forEach((trade, index) => {
      console.log(`${index + 1}. ${trade._id} - ${trade.symbol} ${trade.quantity}@${trade.price} (${trade.createdAt})`);
    });
    
    // Get total trade count
    const totalTrades = await Trade.countDocuments();
    console.log(`\n📊 Total trades in database: ${totalTrades}`);
    
    // Check for order pairs that have been traded multiple times
    console.log('\n🔄 Checking for order pairs with multiple trades...');
    
    const multipleOrderPairs = await Trade.aggregate([
      {
        $group: {
          _id: {
            buyOrderId: '$buyOrderId',
            sellOrderId: '$sellOrderId'
          },
          count: { $sum: 1 },
          totalQuantity: { $sum: '$quantity' },
          trades: { $push: { 
            _id: '$_id', 
            price: '$price',
            quantity: '$quantity',
            createdAt: '$createdAt'
          }}
        }
      },
      {
        $match: { count: { $gt: 1 } }
      },
      {
        $sort: { count: -1 }
      }
    ]);
    
    if (multipleOrderPairs.length > 0) {
      console.log(`🔄 Found ${multipleOrderPairs.length} order pairs with multiple trades:`);
      multipleOrderPairs.forEach((pair, index) => {
        console.log(`\n📝 Order Pair ${index + 1}:`);
        console.log(`   Buy Order: ${pair._id.buyOrderId}`);
        console.log(`   Sell Order: ${pair._id.sellOrderId}`);
        console.log(`   Trade Count: ${pair.count}`);
        console.log(`   Total Quantity: ${pair.totalQuantity}`);
        console.log(`   Individual Trades:`);
        pair.trades.forEach((trade, tradeIndex) => {
          console.log(`     ${tradeIndex + 1}. ${trade._id} - ${trade.quantity}@${trade.price} (${trade.createdAt})`);
        });
      });
    } else {
      console.log('✅ No order pairs have been traded multiple times');
    }
    
  } catch (error) {
    console.error('❌ Error:', error.message);
  } finally {
    await mongoose.disconnect();
    console.log('\n👋 Disconnected from MongoDB');
  }
}

// Run the test
console.log('🧪 Starting duplicate trade analysis...');
testDuplicateTrades();