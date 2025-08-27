#!/bin/bash

echo "🧪 TESTING FIXED TRADES ENDPOINT"
echo "==============================="

# Colors for better output
GREEN='\033[0;32m'
RED='\033[0;31m'
BLUE='\033[0;34m'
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

# Test the fixed trades endpoint
print_step "📊 Testing: GET /orders/trades/TURMERIC-AAA-25KG"

TRADES_RESPONSE=$(curl -s -X GET "$BASE_URL/orders/trades/TURMERIC-AAA-25KG")

if [[ $? -eq 0 ]]; then
    if [[ "$TRADES_RESPONSE" == *"trades"* && "$TRADES_RESPONSE" != *"error"* ]]; then
        print_success "Trades endpoint is working correctly!"
        echo ""
        echo "📈 Response sample:"
        echo "$TRADES_RESPONSE" | head -c 500
        echo "..."
    else
        print_error "Trades endpoint returned an error"
        echo "Response: $TRADES_RESPONSE"
    fi
else
    print_error "Failed to connect to server"
fi

echo ""

# Test with pagination
print_step "📄 Testing: GET /orders/trades/TURMERIC-AAA-25KG?page=1&limit=5"
PAGINATION_RESPONSE=$(curl -s -X GET "$BASE_URL/orders/trades/TURMERIC-AAA-25KG?page=1&limit=5")

if [[ "$PAGINATION_RESPONSE" == *"pagination"* ]]; then
    print_success "Pagination working correctly!"
else
    print_error "Pagination may have issues"
fi

# Test with price filters
print_step "💰 Testing: GET /orders/trades/TURMERIC-AAA-25KG?minPrice=90&maxPrice=150"
PRICE_FILTER_RESPONSE=$(curl -s -X GET "$BASE_URL/orders/trades/TURMERIC-AAA-25KG?minPrice=90&maxPrice=150")

if [[ "$PRICE_FILTER_RESPONSE" == *"trades"* && "$PRICE_FILTER_RESPONSE" != *"error"* ]]; then
    print_success "Price filtering working correctly!"
else
    print_error "Price filtering may have issues"
fi

# Test with invalid price filters (should be handled gracefully)
print_step "🚫 Testing: GET /orders/trades/TURMERIC-AAA-25KG?minPrice=invalid&maxPrice=abc"
INVALID_PRICE_RESPONSE=$(curl -s -X GET "$BASE_URL/orders/trades/TURMERIC-AAA-25KG?minPrice=invalid&maxPrice=abc")

if [[ "$INVALID_PRICE_RESPONSE" == *"trades"* && "$INVALID_PRICE_RESPONSE" != *"error"* ]]; then
    print_success "Invalid price parameters handled gracefully!"
else
    print_error "Invalid price parameter handling needs improvement"
fi

echo ""
print_success "🎉 Trades endpoint testing completed!"
echo ""
echo "🔧 The fix should handle:"
echo "  ✅ NaN price/quantity values"
echo "  ✅ Invalid trade data filtering"
echo "  ✅ Empty trade collections"
echo "  ✅ Invalid query parameters"
echo "  ✅ Proper error responses"
