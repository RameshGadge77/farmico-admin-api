// Direct test script for orderbook API
const { spawn } = require('child_process');
const http = require('http');

// Test data for the orderbook API
const testCases = [
  {
    name: 'Basic orderbook test',
    url: 'http://localhost:5000/orders/orderbook/RICE-PR-001',
    expected: ['symbol', 'locations', 'globalBest', 'availableLocations']
  },
  {
    name: 'Location-specific orderbook test',
    url: 'http://localhost:5000/orders/orderbook/RICE-PR-001?location=Mumbai',
    expected: ['symbol', 'location', 'bids', 'asks']
  },
  {
    name: 'All locations orderbook test',
    url: 'http://localhost:5000/orders/orderbook/RICE-PR-001?includeAllLocations=true',
    expected: ['symbol', 'locations', 'globalBest', 'locationSummary']
  },
  {
    name: 'Depth parameter test',
    url: 'http://localhost:5000/orders/orderbook/RICE-PR-001?depth=5',
    expected: ['symbol', 'locations', 'globalBest']
  }
];

async function makeRequest(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let data = '';
      
      res.on('data', (chunk) => {
        data += chunk;
      });
      
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          resolve({ status: res.statusCode, data: parsed });
        } catch (error) {
          reject(new Error(`Failed to parse JSON: ${error.message}`));
        }
      });
    });
    
    req.on('error', (error) => {
      reject(error);
    });
    
    req.setTimeout(5000, () => {
      req.destroy();
      reject(new Error('Request timeout'));
    });
  });
}

async function testOrderbookAPI() {
  console.log('🧪 Testing Orderbook API Endpoints\n');
  
  let passed = 0;
  let failed = 0;
  
  for (const testCase of testCases) {
    try {
      console.log(`🔍 ${testCase.name}`);
      console.log(`   URL: ${testCase.url}`);
      
      const result = await makeRequest(testCase.url);
      
      if (result.status === 200) {
        // Check if expected fields are present
        const missingFields = testCase.expected.filter(field => 
          !(field in result.data)
        );
        
        if (missingFields.length === 0) {
          console.log('   ✅ PASSED - All expected fields present');
          console.log(`   📊 Response structure: ${Object.keys(result.data).join(', ')}`);
          
          // Show sample data structure
          if (result.data.locations) {
            const locationCount = Object.keys(result.data.locations).length;
            console.log(`   📍 Locations found: ${locationCount}`);
            console.log(`   🏢 Available locations: ${result.data.availableLocations?.join(', ') || 'N/A'}`);
          }
          
          if (result.data.globalBest) {
            console.log(`   💰 Best bid: ${result.data.globalBest.bestBid?.price || 'N/A'}`);
            console.log(`   💰 Best ask: ${result.data.globalBest.bestAsk?.price || 'N/A'}`);
          }
          
          passed++;
        } else {
          console.log(`   ❌ FAILED - Missing fields: ${missingFields.join(', ')}`);
          failed++;
        }
      } else {
        console.log(`   ❌ FAILED - HTTP ${result.status}`);
        console.log(`   Error: ${JSON.stringify(result.data, null, 2)}`);
        failed++;
      }
    } catch (error) {
      console.log(`   ❌ FAILED - ${error.message}`);
      failed++;
    }
    
    console.log('');
  }
  
  console.log('📊 Test Results:');
  console.log(`   ✅ Passed: ${passed}`);
  console.log(`   ❌ Failed: ${failed}`);
  console.log(`   📈 Success Rate: ${((passed / (passed + failed)) * 100).toFixed(1)}%`);
  
  if (failed === 0) {
    console.log('\n🎉 All tests passed! The location-enhanced orderbook API is working correctly.');
  } else {
    console.log('\n⚠️  Some tests failed. Please check the server and API implementation.');
  }
}

// Check if server is running and run tests
async function checkServerAndTest() {
  try {
    console.log('🔍 Checking if server is running...');
    await makeRequest('http://localhost:5000/orders/orderbook/TEST-SYMBOL');
    console.log('✅ Server is running on http://localhost:5000\n');
    await testOrderbookAPI();
  } catch (error) {
    console.log('❌ Server is not running or not responding');
    console.log(`   Error: ${error.message}`);
    console.log('\n💡 Please start the server first:');
    console.log('   npm run start:dev');
    console.log('   or');
    console.log('   pnpm start:dev');
  }
}

checkServerAndTest();