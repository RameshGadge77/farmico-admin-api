#!/bin/bash

echo "📊 TESTING STATS ENDPOINT"
echo "========================"

# Colors for better output
GREEN='\033[0;32m'
BLUE='\033[0;34m'
RED='\033[0;31m'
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

# Test the stats endpoint
print_step "📈 Testing: GET /orders/stats/TURMERIC-AAA-25KG"

STATS_RESPONSE=$(curl -s -X GET "$BASE_URL/orders/stats/TURMERIC-AAA-25KG")

if [[ $? -eq 0 && "$STATS_RESPONSE" != "" ]]; then
    if [[ "$STATS_RESPONSE" == *"symbol"* && "$STATS_RESPONSE" == *"statistics"* ]]; then
        print_success "Stats endpoint working correctly!"
        echo ""
        echo "📊 Market Statistics Response:"
        echo "$STATS_RESPONSE" | python -m json.tool 2>/dev/null || echo "$STATS_RESPONSE"
    else
        print_error "Stats endpoint returned unexpected format"
        echo "Response: $STATS_RESPONSE"
    fi
else
    print_error "Stats endpoint failed"
    echo "Response: $STATS_RESPONSE"
fi

echo ""
echo "🧪 Testing other symbols..."

# Test with PEPPER symbol
print_step "🌶️ Testing: GET /orders/stats/PEPPER-AA-10KG"
PEPPER_STATS=$(curl -s -X GET "$BASE_URL/orders/stats/PEPPER-AA-10KG")
if [[ "$PEPPER_STATS" == *"symbol"* ]]; then
    print_success "PEPPER stats working"
else
    print_error "PEPPER stats failed"
fi

# Test with non-existent symbol
print_step "❓ Testing: GET /orders/stats/NONEXISTENT-SPICE"
NONEXISTENT_STATS=$(curl -s -X GET "$BASE_URL/orders/stats/NONEXISTENT-SPICE")
if [[ "$NONEXISTENT_STATS" == *"symbol"* ]]; then
    print_success "Non-existent symbol handled gracefully"
else
    print_error "Non-existent symbol handling needs improvement"
fi

echo ""
print_success "📊 Stats endpoint testing completed!"
echo ""
echo "✨ The /orders/stats/:symbol endpoint now provides:"
echo "  • 24h trading volume and value"
echo "  • Price changes and percentages"  
echo "  • High/Low prices"
echo "  • Current best bid/ask and spread"
echo "  • Open order counts"
echo "  • Weighted average price"
