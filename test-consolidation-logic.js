/**
 * Test script for storage unit consolidation logic
 * This tests the new consolidation feature before deploying
 */

// Mock storage allocations that would come from sellerInventoryService.confirmSale()
const mockStorageAllocations = [
  // Same storage unit - should be consolidated
  {
    storageUnitId: 'storage_mumbai_001',
    quantity: 400,
    listingId: 'listing_001',
    sellerId: 'seller_A',
    userId: 'seller_A'
  },
  {
    storageUnitId: 'storage_mumbai_001', 
    quantity: 600,
    listingId: 'listing_002',
    sellerId: 'seller_B',
    userId: 'seller_B'
  },
  // Different storage unit - separate atomic order
  {
    storageUnitId: 'storage_delhi_001',
    quantity: 300,
    listingId: 'listing_003',
    sellerId: 'seller_C',
    userId: 'seller_C'
  },
  // Another from same Delhi storage - should consolidate with above
  {
    storageUnitId: 'storage_delhi_001',
    quantity: 200,
    listingId: 'listing_004', 
    sellerId: 'seller_D',
    userId: 'seller_D'
  },
  // Single allocation - no consolidation needed
  {
    storageUnitId: 'storage_pune_001',
    quantity: 150,
    listingId: 'listing_005',
    sellerId: 'seller_E',
    userId: 'seller_E'
  }
];

/**
 * Consolidate storage allocations by storage unit
 * This is the same logic implemented in the matching service
 */
function consolidateByStorageUnit(storageAllocations) {
  const storageMap = new Map();
  
  console.log('🔧 Consolidating storage allocations:', {
    originalCount: storageAllocations.length,
    allocations: storageAllocations.map(a => ({
      storageUnitId: a.storageUnitId,
      quantity: a.quantity,
      listingId: a.listingId
    }))
  });
  
  // Group allocations by storage unit
  storageAllocations.forEach(allocation => {
    const storageUnitId = allocation.storageUnitId;
    
    if (!storageMap.has(storageUnitId)) {
      storageMap.set(storageUnitId, {
        storageUnitId,
        totalQuantity: 0,
        originalAllocations: []
      });
    }
    
    const consolidated = storageMap.get(storageUnitId);
    consolidated.totalQuantity += allocation.quantity;
    consolidated.originalAllocations.push({
      listingId: allocation.listingId,
      quantity: allocation.quantity,
      sellerId: allocation.sellerId || allocation.userId
    });
  });
  
  const result = Array.from(storageMap.values());
  
  console.log('✅ Storage consolidation complete:', {
    originalAllocations: storageAllocations.length,
    consolidatedGroups: result.length,
    consolidatedData: result.map(r => ({
      storageUnitId: r.storageUnitId,
      totalQuantity: r.totalQuantity,
      fromListings: r.originalAllocations.length
    }))
  });
  
  return result;
}

function testConsolidationLogic() {
  console.log('🧪 Testing Storage Unit Consolidation Logic\n');
  
  console.log('📊 Input Data:');
  console.log(`   Total allocations: ${mockStorageAllocations.length}`);
  mockStorageAllocations.forEach((alloc, index) => {
    console.log(`   ${index + 1}. ${alloc.storageUnitId}: ${alloc.quantity} units from ${alloc.listingId} (seller: ${alloc.sellerId})`);
  });
  
  console.log('\n🔄 Running Consolidation...\n');
  
  const consolidated = consolidateByStorageUnit(mockStorageAllocations);
  
  console.log('\n📈 Results Analysis:');
  
  // Expected results
  const expectedConsolidations = {
    'storage_mumbai_001': { count: 2, totalQty: 1000 },
    'storage_delhi_001': { count: 2, totalQty: 500 },
    'storage_pune_001': { count: 1, totalQty: 150 }
  };
  
  let testsPassed = 0;
  let testsTotal = 0;
  
  // Test 1: Correct number of consolidated groups
  testsTotal++;
  const expectedGroups = Object.keys(expectedConsolidations).length;
  if (consolidated.length === expectedGroups) {
    console.log(`✅ Test 1 PASSED: Expected ${expectedGroups} groups, got ${consolidated.length}`);
    testsPassed++;
  } else {
    console.log(`❌ Test 1 FAILED: Expected ${expectedGroups} groups, got ${consolidated.length}`);
  }
  
  // Test each consolidation group
  consolidated.forEach((group, index) => {
    const expected = expectedConsolidations[group.storageUnitId];
    if (expected) {
      testsTotal++;
      const quantityMatch = group.totalQuantity === expected.totalQty;
      const countMatch = group.originalAllocations.length === expected.count;
      
      if (quantityMatch && countMatch) {
        console.log(`✅ Test ${testsTotal} PASSED: ${group.storageUnitId} - ${group.totalQuantity} units from ${group.originalAllocations.length} listings`);
        testsPassed++;
      } else {
        console.log(`❌ Test ${testsTotal} FAILED: ${group.storageUnitId} - Expected ${expected.totalQty} units from ${expected.count} listings, got ${group.totalQuantity} units from ${group.originalAllocations.length} listings`);
      }
    }
  });
  
  console.log(`\n📊 Test Summary: ${testsPassed}/${testsTotal} tests passed`);
  
  if (testsPassed === testsTotal) {
    console.log('🎉 ALL TESTS PASSED! Consolidation logic is working correctly.');
  } else {
    console.log('❌ Some tests failed. Please review the consolidation logic.');
  }
  
  console.log('\n📦 Detailed Consolidation Results:');
  consolidated.forEach((group, index) => {
    console.log(`\n   Consolidated Group ${index + 1}:`);
    console.log(`   📍 Storage Unit: ${group.storageUnitId}`);
    console.log(`   📊 Total Quantity: ${group.totalQuantity} units`);
    console.log(`   📝 Original Listings: ${group.originalAllocations.length}`);
    console.log(`   🗂️  Breakdown:`);
    group.originalAllocations.forEach((orig, origIndex) => {
      console.log(`      ${origIndex + 1}. ${orig.listingId}: ${orig.quantity} units (seller: ${orig.sellerId})`);
    });
  });
  
  // Show what the atomic orders would look like
  console.log('\n🎯 Expected Atomic Order Creation:');
  console.log(`   BEFORE consolidation: ${mockStorageAllocations.length} atomic orders`);
  console.log(`   AFTER consolidation: ${consolidated.length} atomic orders`);
  console.log(`   📉 Reduction: ${mockStorageAllocations.length - consolidated.length} fewer atomic orders (${Math.round(((mockStorageAllocations.length - consolidated.length) / mockStorageAllocations.length) * 100)}% reduction)`);
  
  // Example atomic order data structure
  console.log('\n📄 Sample Consolidated Atomic Order Data:');
  if (consolidated.length > 0) {
    const sampleGroup = consolidated[0];
    const sampleAtomicOrder = {
      tradeId: 'trade_12345',
      storageUnitId: sampleGroup.storageUnitId,
      quantity: sampleGroup.totalQuantity,
      consolidatedFrom: sampleGroup.originalAllocations,
      notes: `Consolidated order: ${sampleGroup.totalQuantity} units from ${sampleGroup.originalAllocations.length} listings in storage ${sampleGroup.storageUnitId}`
    };
    console.log(JSON.stringify(sampleAtomicOrder, null, 2));
  }
}

// Run the test
testConsolidationLogic();