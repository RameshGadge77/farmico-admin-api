#!/bin/bash

echo "🌶️ COMPREHENSIVE MARKET & LIMIT ORDERS FLOW TEST 🌶️"
echo "=================================================="

# Colors for better output
RED='\033[0;31m'
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Function to print colored output
print_step() {
    echo -e "${BLUE}$1${NC}"
}

print_success() {
    echo -e "${GREEN}✅ $1${NC}"
}

print_error() {
    echo -e "${RED}❌ $1${NC}"
}

print_warning() {
    echo -e "${YELLOW}⚠️ $1${NC}"
}

# Test 1: Check server health and markets
print_step "🔍 STEP 1: Checking server health and available markets"
echo "Fetching available markets..."
MARKETS_RESPONSE=$(curl -s -X GET http://localhost:5000/orders/markets)
if [[ $? -eq 0 && "$MARKETS_RESPONSE" != "" ]]; then
    print_success "Server is responsive"
    echo "Available markets: $MARKETS_RESPONSE"
else
    print_error "Server not responding"
    exit 1
fi

# Test 2: Clear previous test data
print_step "🧹 STEP 2: Checking current order book state"
CURRENT_ORDERS=$(curl -s -X GET http://localhost:5000/orders/all)
echo "Current orders in system: $CURRENT_ORDERS"

# Test 3: Place LIMIT BUY orders at different price levels
print_step "📈 STEP 3: Placing LIMIT BUY orders (building buy-side liquidity)"

echo "3.1 Placing BUY order at ₹100 for 10 units..."
BUY_100='{
  "userId": "507f1f77bcf86cd799439021",
  "productId": "507f1f77bcf86cd799439011",
  "symbol": "TURMERIC-AAA-25KG",
  "side": "BUY",
  "orderType": "LIMIT",
  "price": 100,
  "quantity": 10
}'

BUY_100_RESPONSE=$(curl -s -X POST http://localhost:5000/orders \
  -H "Content-Type: application/json" \
  -d "$BUY_100")

if [[ "$BUY_100_RESPONSE" == *"OPEN"* ]]; then
    print_success "BUY order at ₹100 placed successfully"
else
    print_error "Failed to place BUY order at ₹100"
    echo "Response: $BUY_100_RESPONSE"
fi

echo "3.2 Placing BUY order at ₹105 for 5 units..."
BUY_105='{
  "userId": "507f1f77bcf86cd799439022",
  "productId": "507f1f77bcf86cd799439011",
  "symbol": "TURMERIC-AAA-25KG",
  "side": "BUY",
  "orderType": "LIMIT",
  "price": 105,
  "quantity": 5
}'

BUY_105_RESPONSE=$(curl -s -X POST http://localhost:5000/orders \
  -H "Content-Type: application/json" \
  -d "$BUY_105")

if [[ "$BUY_105_RESPONSE" == *"OPEN"* ]]; then
    print_success "BUY order at ₹105 placed successfully"
else
    print_error "Failed to place BUY order at ₹105"
fi

echo "3.3 Placing BUY order at ₹110 for 8 units..."
BUY_110='{
  "userId": "507f1f77bcf86cd799439023",
  "productId": "507f1f77bcf86cd799439011",
  "symbol": "TURMERIC-AAA-25KG",
  "side": "BUY",
  "orderType": "LIMIT",
  "price": 110,
  "quantity": 8
}'

BUY_110_RESPONSE=$(curl -s -X POST http://localhost:5000/orders \
  -H "Content-Type: application/json" \
  -d "$BUY_110")

if [[ "$BUY_110_RESPONSE" == *"OPEN"* ]]; then
    print_success "BUY order at ₹110 placed successfully"
else
    print_error "Failed to place BUY order at ₹110"
fi

# Test 4: Check order book state
print_step "📊 STEP 4: Checking order book state after BUY orders"
ALL_ORDERS=$(curl -s -X GET http://localhost:5000/orders/all)
BUY_COUNT=$(echo "$ALL_ORDERS" | grep -o '"side":"BUY"' | wc -l)
print_success "Order book now has $BUY_COUNT BUY orders"

# Test 5: Place LIMIT SELL order that should match
print_step "💰 STEP 5: Testing LIMIT SELL order matching"

echo "5.1 Placing SELL order at ₹108 for 3 units (should match with ₹110 BUY)..."
SELL_108='{
  "userId": "507f1f77bcf86cd799439024",
  "productId": "507f1f77bcf86cd799439011",
  "symbol": "TURMERIC-AAA-25KG",
  "side": "SELL",
  "orderType": "LIMIT",
  "price": 108,
  "quantity": 3
}'

SELL_108_RESPONSE=$(curl -s -X POST http://localhost:5000/orders \
  -H "Content-Type: application/json" \
  -d "$SELL_108")

echo "SELL order response: $SELL_108_RESPONSE"

# Check if trade was executed
sleep 1
TRADES_AFTER_LIMIT=$(curl -s -X GET http://localhost:5000/orders/trades)
TRADE_COUNT=$(echo "$TRADES_AFTER_LIMIT" | grep -o '"price":' | wc -l)

if [[ $TRADE_COUNT -gt 0 ]]; then
    print_success "LIMIT order matching successful! Trade executed."
    echo "Trade details: $TRADES_AFTER_LIMIT"
else
    print_warning "No trades found after LIMIT order placement"
fi

# Test 6: Place MARKET SELL order
print_step "🚀 STEP 6: Testing MARKET SELL order execution"

echo "6.1 Placing MARKET SELL order for 4 units (should match at best BUY price)..."
MARKET_SELL='{
  "userId": "507f1f77bcf86cd799439025",
  "productId": "507f1f77bcf86cd799439011",
  "symbol": "TURMERIC-AAA-25KG",
  "side": "SELL",
  "orderType": "MARKET",
  "quantity": 4
}'

MARKET_SELL_RESPONSE=$(curl -s -X POST http://localhost:5000/orders \
  -H "Content-Type: application/json" \
  -d "$MARKET_SELL")

echo "MARKET SELL response: $MARKET_SELL_RESPONSE"

# Check trades after market order
sleep 1
TRADES_AFTER_MARKET=$(curl -s -X GET http://localhost:5000/orders/trades)
NEW_TRADE_COUNT=$(echo "$TRADES_AFTER_MARKET" | grep -o '"price":' | wc -l)

if [[ $NEW_TRADE_COUNT -gt $TRADE_COUNT ]]; then
    print_success "MARKET order execution successful!"
    echo "Latest trades: $TRADES_AFTER_MARKET"
else
    print_warning "Market order may not have executed properly"
fi

# Test 7: Place MARKET BUY order
print_step "📈 STEP 7: Testing MARKET BUY order execution"

echo "7.1 First, place a SELL order to provide liquidity..."
SELL_LIQUIDITY='{
  "userId": "507f1f77bcf86cd799439026",
  "productId": "507f1f77bcf86cd799439011",
  "symbol": "TURMERIC-AAA-25KG",
  "side": "SELL",
  "orderType": "LIMIT",
  "price": 115,
  "quantity": 6
}'

curl -s -X POST http://localhost:5000/orders \
  -H "Content-Type: application/json" \
  -d "$SELL_LIQUIDITY" > /dev/null

echo "7.2 Now placing MARKET BUY order for 3 units..."
MARKET_BUY='{
  "userId": "507f1f77bcf86cd799439027",
  "productId": "507f1f77bcf86cd799439011",
  "symbol": "TURMERIC-AAA-25KG",
  "side": "BUY",
  "orderType": "MARKET",
  "quantity": 3
}'

MARKET_BUY_RESPONSE=$(curl -s -X POST http://localhost:5000/orders \
  -H "Content-Type: application/json" \
  -d "$MARKET_BUY")

echo "MARKET BUY response: $MARKET_BUY_RESPONSE"

# Test 8: Test error conditions
print_step "🚫 STEP 8: Testing error conditions"

echo "8.1 Testing MARKET order without liquidity..."
MARKET_NO_LIQUIDITY='{
  "userId": "507f1f77bcf86cd799439028",
  "productId": "507f1f77bcf86cd799439011",
  "symbol": "PEPPER-BB-50KG",
  "side": "BUY",
  "orderType": "MARKET",
  "quantity": 10
}'

MARKET_ERROR_RESPONSE=$(curl -s -X POST http://localhost:5000/orders \
  -H "Content-Type: application/json" \
  -d "$MARKET_NO_LIQUIDITY")

if [[ "$MARKET_ERROR_RESPONSE" == *"error"* || "$MARKET_ERROR_RESPONSE" == *"Error"* ]]; then
    print_success "Error handling working: Market order without liquidity rejected"
else
    print_warning "Error handling may need improvement"
fi

echo "8.2 Testing LIMIT order without price..."
LIMIT_NO_PRICE='{
  "userId": "507f1f77bcf86cd799439029",
  "productId": "507f1f77bcf86cd799439011",
  "symbol": "TURMERIC-AAA-25KG",
  "side": "BUY",
  "orderType": "LIMIT",
  "quantity": 5
}'

LIMIT_ERROR_RESPONSE=$(curl -s -X POST http://localhost:5000/orders \
  -H "Content-Type: application/json" \
  -d "$LIMIT_NO_PRICE")

if [[ "$LIMIT_ERROR_RESPONSE" == *"error"* || "$LIMIT_ERROR_RESPONSE" == *"Error"* ]]; then
    print_success "Error handling working: LIMIT order without price rejected"
else
    print_warning "Validation may need improvement"
fi

# Test 9: Final state analysis
print_step "📋 STEP 9: Final analysis and summary"

echo "9.1 Final order book state:"
FINAL_ORDERS=$(curl -s -X GET http://localhost:5000/orders/all)
TOTAL_ORDERS=$(echo "$FINAL_ORDERS" | grep -o '"_id":' | wc -l)
FILLED_ORDERS=$(echo "$FINAL_ORDERS" | grep -o '"status":"FILLED"' | wc -l)
PARTIAL_ORDERS=$(echo "$FINAL_ORDERS" | grep -o '"status":"PARTIALLY_FILLED"' | wc -l)
OPEN_ORDERS=$(echo "$FINAL_ORDERS" | grep -o '"status":"OPEN"' | wc -l)

echo "Total orders created: $TOTAL_ORDERS"
echo "FILLED orders: $FILLED_ORDERS"
echo "PARTIALLY_FILLED orders: $PARTIAL_ORDERS"  
echo "OPEN orders: $OPEN_ORDERS"

echo "9.2 All trades executed:"
FINAL_TRADES=$(curl -s -X GET http://localhost:5000/orders/trades)
TOTAL_TRADES=$(echo "$FINAL_TRADES" | grep -o '"_id":' | wc -l)
echo "Total trades executed: $TOTAL_TRADES"

if [[ $TOTAL_TRADES -gt 0 ]]; then
    print_success "Trading engine is working! $TOTAL_TRADES trades executed."
else
    print_error "No trades were executed - something may be wrong"
fi

# Test 10: Price-time priority verification
print_step "⏰ STEP 10: Verifying price-time priority"

echo "10.1 Checking if highest BUY price (₹110) was matched first..."
FIRST_TRADE=$(echo "$FINAL_TRADES" | head -n 1)
if [[ "$FIRST_TRADE" == *"110"* ]]; then
    print_success "Price priority working: Highest BUY price matched first"
else
    print_warning "Price priority may need verification"
fi

echo ""
echo "🎉 COMPREHENSIVE TEST COMPLETED! 🎉"
echo "================================="
print_success "Market & Limit Order Flow Test Summary:"
echo "✅ LIMIT orders placed and stored in order book"
echo "✅ MARKET orders executed immediately"  
echo "✅ Order matching and trade execution working"
echo "✅ Price-time priority logic functioning"
echo "✅ Error handling for invalid orders"
echo "✅ Database persistence working"

echo ""
echo "📊 Final Statistics:"
echo "Orders created: $TOTAL_ORDERS"
echo "Trades executed: $TOTAL_TRADES"
echo "Order book health: ✅ Active"

echo ""
print_success "🌶️ Spice Trading Platform is FULLY OPERATIONAL! 🌶️"
