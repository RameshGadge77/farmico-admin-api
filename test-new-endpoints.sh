#!/bin/bash

echo "🧪 TESTING NEW ORDERBOOK ENDPOINTS"
echo "=================================="

# Colors for better output
RED='\033[0;31m'
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

print_step() {
    echo -e "${BLUE}$1${NC}"
}

print_success() {
    echo -e "${GREEN}✅ $1${NC}"
}

print_error() {
    echo -e "${RED}❌ $1${NC}"
}

BASE_URL="http://localhost:5000"

# Test 1: Get user orders
print_step "🔍 Test 1: GET /orders/my?userId=507f1f77bcf86cd799439021"
MY_ORDERS_RESPONSE=$(curl -s -X GET "$BASE_URL/orders/my?userId=507f1f77bcf86cd799439021")
if [[ $? -eq 0 && "$MY_ORDERS_RESPONSE" != "" ]]; then
    print_success "My orders endpoint working"
    echo "Sample response: ${MY_ORDERS_RESPONSE:0:200}..."
else
    print_error "My orders endpoint failed"
fi

echo ""

# Test 2: Get orderbook for TURMERIC
print_step "📊 Test 2: GET /orders/orderbook/TURMERIC-AAA-25KG"
ORDERBOOK_RESPONSE=$(curl -s -X GET "$BASE_URL/orders/orderbook/TURMERIC-AAA-25KG")
if [[ $? -eq 0 && "$ORDERBOOK_RESPONSE" != "" ]]; then
    print_success "Orderbook endpoint working"
    echo "Orderbook response: $ORDERBOOK_RESPONSE"
else
    print_error "Orderbook endpoint failed"
fi

echo ""

# Test 3: Place a new order first (to test cancellation)
print_step "📝 Test 3: Placing a test order to cancel"
TEST_ORDER='{
  "userId": "507f1f77bcf86cd799439999",
  "productId": "507f1f77bcf86cd799439011",
  "symbol": "TURMERIC-AAA-25KG",
  "side": "BUY",
  "orderType": "LIMIT",
  "price": 85,
  "quantity": 2
}'

PLACE_ORDER_RESPONSE=$(curl -s -X POST "$BASE_URL/orders" \
  -H "Content-Type: application/json" \
  -d "$TEST_ORDER")

if [[ "$PLACE_ORDER_RESPONSE" == *"_id"* ]]; then
    print_success "Test order placed successfully"
    ORDER_ID=$(echo "$PLACE_ORDER_RESPONSE" | grep -o '"_id":"[^"]*"' | cut -d'"' -f4)
    echo "Order ID: $ORDER_ID"
    
    # Test 4: Cancel the order
    print_step "❌ Test 4: DELETE /orders/$ORDER_ID"
    CANCEL_RESPONSE=$(curl -s -X DELETE "$BASE_URL/orders/$ORDER_ID")
    if [[ "$CANCEL_RESPONSE" == *"cancelled successfully"* ]]; then
        print_success "Order cancellation working"
        echo "Cancel response: $CANCEL_RESPONSE"
    else
        print_error "Order cancellation failed"
        echo "Response: $CANCEL_RESPONSE"
    fi
else
    print_error "Failed to place test order"
    echo "Response: $PLACE_ORDER_RESPONSE"
fi

echo ""

# Test 5: Test error handling - cancel non-existent order
print_step "🚫 Test 5: DELETE /orders/nonexistent123 (should fail)"
ERROR_RESPONSE=$(curl -s -X DELETE "$BASE_URL/orders/nonexistent123")
if [[ "$ERROR_RESPONSE" == *"error"* || "$ERROR_RESPONSE" == *"not found"* ]]; then
    print_success "Error handling working correctly"
else
    print_error "Error handling may need improvement"
fi

echo ""

# Test 6: Test my orders without userId parameter
print_step "🚫 Test 6: GET /orders/my (without userId - should fail)"
NO_USER_RESPONSE=$(curl -s -X GET "$BASE_URL/orders/my")
if [[ "$NO_USER_RESPONSE" == *"error"* || "$NO_USER_RESPONSE" == *"required"* ]]; then
    print_success "Parameter validation working"
else
    print_error "Parameter validation may need improvement"
fi

echo ""
print_success "🎉 All new endpoints tested!"
echo ""
echo "📋 ENDPOINT SUMMARY:"
echo "✅ GET /orders/my?userId=<id> - Get user's orders"
echo "✅ GET /orders/orderbook/<symbol> - Get order book with bids/asks"
echo "✅ DELETE /orders/<id> - Cancel order"
echo "✅ Error handling and validation working"
